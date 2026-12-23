'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const http = require('node:http');
const { once } = require('node:events');
const express = require('express');
const request = require('supertest');
const { createApp } = require('../app');
const { loadConfig, validateConfig } = require('../config');
const { createHealth } = require('../infrastructure/health');
const { createLogger } = require('../infrastructure/logger');
const { createShutdown } = require('../infrastructure/lifecycle');
const { createOperationalMiddleware } = require('../middleware/operational');
const { createAdapterRegistry } = require('../db/adapter-registry');
const PostgresAdapter = require('../db/postgres-adapter');

function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

function captureLogger() {
  const events = [];
  const sink = { log: (line) => events.push(JSON.parse(line)) };
  return { logger: createLogger(sink), events };
}

test('hosting port fallback and resource limits reject malformed configuration', () => {
  assert.equal(loadConfig({ PORT: '4321' }).port, 4321);
  assert.equal(loadConfig({ PORT: '4321', APP_PORT: '1234' }).port, 1234);
  assert.throws(() => loadConfig({ MAX_ACTIVE_REQUESTS: '3garbage' }), /MAX_ACTIVE_REQUESTS/);
  assert.throws(() => validateConfig(loadConfig({ MAX_CACHED_ADAPTERS: '2' })), /MAX_USER_ADAPTERS/);
  assert.throws(() => validateConfig(loadConfig({ APP_PORT: '65536' })), /65535/);
});

test('public probes bypass sessions and return only health status; readiness reflects drain and failure', async () => {
  let available = true;
  let checks = 0;
  const health = createHealth({
    check: async () => {
      checks++;
      if (!available) throw new Error('secret credentials');
    }
  });
  const { logger, events } = captureLogger();
  const app = createApp({ config: loadConfig({}), store: {}, db: {}, emailVerification: {}, health, logger });
  for (const path of ['/health', '/health/live', '/health/ready?token=private-token']) {
    const response = await request(app).get(path);
    assert.equal(response.status, 200);
    assert.deepEqual(response.body, { status: 'ok' });
    assert.equal(response.headers['set-cookie'], undefined);
    assert.equal(response.headers['cache-control'], 'no-store');
    assert.ok(response.headers['x-request-id']);
  }
  available = false;
  assert.equal((await request(app).get('/health/live')).status, 200);
  assert.deepEqual((await request(app).get('/health/ready')).body, { status: 'unavailable' });
  assert.equal((await request(app).get('/health/ready')).status, 503);
  const prior = checks;
  health.beginDrain();
  assert.equal((await request(app).get('/health/ready')).status, 503);
  assert.equal((await request(app).get('/login')).status, 503);
  assert.equal(checks, prior);
  assert.ok(!JSON.stringify(events).includes('private-token'));
  assert.ok(!JSON.stringify(events).includes('secret credentials'));
});

test('readiness timeout coalesces stalled probes and recovers', async () => {
  const pending = deferred();
  let checks = 0;
  const health = createHealth({
    timeoutMs: 10,
    check: () => {
      checks++;
      return pending.promise;
    }
  });
  assert.deepEqual(await Promise.all([health.ready(), health.ready()]), [false, false]);
  assert.equal(await health.ready(), false);
  assert.equal(checks, 1);
  pending.resolve();
  await pending.promise;
  await new Promise(setImmediate);
  assert.equal(await health.ready(), true);
  assert.equal(checks, 2);
});

test('request limits reject excess requests and release capacity after completion', async () => {
  const { logger } = captureLogger();
  const health = createHealth({ check: async () => {} });
  const operations = createOperationalMiddleware({ health, logger, maxRequests: 1 });
  const app = express();
  app.use(operations.admit);
  const entered = deferred();
  const finish = deferred();
  app.get('/hold', async (_req, res) => {
    entered.resolve();
    await finish.promise;
    res.sendStatus(200);
  });
  app.get('/fast', (_req, res) => res.sendStatus(200));
  const ongoing = request(app)
    .get('/hold')
    .then((res) => res);
  await entered.promise;
  assert.equal(operations.stats().activeRequests, 1);
  assert.equal((await request(app).get('/fast')).status, 503);
  finish.resolve();
  assert.equal((await ongoing).status, 200);
  assert.equal((await request(app).get('/fast')).status, 200);
  assert.equal(operations.stats().activeRequests, 0);
});

test('graceful shutdown drains a real active HTTP request before closing pools, once', async () => {
  const { logger, events } = captureLogger();
  const health = createHealth({ check: async () => {} });
  const entered = deferred(),
    finish = deferred();
  let closed = 0;
  const server = http.createServer(async (_req, res) => {
    entered.resolve();
    await finish.promise;
    res.end('complete');
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const fetchResponse = fetch(`http://127.0.0.1:${server.address().port}/`);
  await entered.promise;
  const stop = createShutdown({
    server,
    health,
    logger,
    timeoutMs: 1000,
    closeResources: async () => {
      closed++;
    }
  });
  const stopping = stop('SIGTERM');
  assert.equal(stop('SIGINT'), stopping);
  assert.equal(await health.ready(), false);
  assert.equal(closed, 0);
  finish.resolve();
  assert.equal(await (await fetchResponse).text(), 'complete');
  assert.equal(await stopping, true);
  assert.equal(closed, 1);
  assert.equal(events.at(-1).event, 'shutdown_complete');
});

test('shutdown deadline forces sockets closed rather than waiting forever', async () => {
  const { logger } = captureLogger();
  const health = createHealth({ check: async () => {} });
  let forced = 0;
  const server = {
    close() {},
    closeAllConnections() {
      forced++;
    }
  };
  const stop = createShutdown({ server, health, logger, timeoutMs: 10, closeResources: async () => {} });
  assert.equal(await stop(), false);
  assert.equal(forced, 1);
});

test('adapter registry coalesces opens, enforces per-user/global caps, and expires only idle leases', async () => {
  let time = 0,
    opens = 0,
    closes = 0;
  const registry = createAdapterRegistry({
    maxAdapters: 2,
    maxUserAdapters: 1,
    idleMs: 100,
    now: () => time,
    create: async () => {
      opens++;
      return {
        dialect: 'mysql',
        async close() {
          closes++;
        }
      };
    }
  });
  const [a, b] = await Promise.all([registry.acquire(1, 10), registry.acquire(1, 10)]);
  assert.equal(a.adapter, b.adapter);
  assert.equal(opens, 1);
  await assert.rejects(registry.acquire(1, 11), { code: 'DATABASE_CAPACITY' });
  const c = await registry.acquire(2, 10);
  assert.notEqual(c.adapter, a.adapter);
  await assert.rejects(registry.acquire(3, 10), { code: 'DATABASE_CAPACITY' });
  a.release();
  b.release();
  a.release();
  time = 101;
  await registry.sweep();
  assert.equal(closes, 1);
  assert.equal(registry.stats().activeLeases, 1);
  c.release();
  await registry.closeAll();
  assert.equal(closes, 2);
  await assert.rejects(registry.acquire(3, 10), { code: 'DATABASE_CAPACITY' });
});

test('invalidating an adapter while opening cannot resurrect a stale connection', async () => {
  const pending = deferred();
  let closes = 0;
  const registry = createAdapterRegistry({ create: () => pending.promise });
  const acquisition = registry.acquire(1, 2);
  const rejection = assert.rejects(acquisition, { code: 'DATABASE_CAPACITY' });
  const removing = registry.remove(1, 2);
  pending.resolve({
    dialect: 'mysql',
    async close() {
      closes++;
    }
  });
  await Promise.all([removing, rejection]);
  assert.equal(closes, 1);
  assert.equal(registry.stats().cachedAdapters, 0);
});

test('Postgres pool names are safe and per-adapter pool count is bounded', async () => {
  let closed = 0;
  const adapter = new PostgresAdapter(
    { database: 'postgres', maxPgPools: 2 },
    {
      poolFactory: () => ({
        async end() {
          closed++;
        }
      })
    }
  );
  assert.ok(adapter.poolFor('__proto__'));
  assert.throws(() => adapter.poolFor('another'), { code: 'DATABASE_CAPACITY' });
  await adapter.close();
  assert.equal(closed, 2);
  assert.throws(() => adapter.poolFor('postgres'), /Pool is closed/);
});

test('production SMTP requires certificate-verified STARTTLS on non-implicit-TLS connections', (t) => {
  const nodemailer = require('nodemailer');
  const { createEmailService } = require('../services/email');
  let options;
  t.mock.method(nodemailer, 'createTransport', (value) => {
    options = value;
    return {};
  });
  createEmailService(loadConfig({ NODE_ENV: 'production', SMTP_SECURE: 'false' }));
  assert.equal(options.requireTLS, true);
  assert.equal(options.secure, false);
  createEmailService(loadConfig({ NODE_ENV: 'production', SMTP_SECURE: 'true' }));
  assert.equal(options.secure, true);
  assert.equal(options.requireTLS, false);
});

test('startup initialization failure closes resources and rejects before listening', async () => {
  const { start } = require('../server');
  const { logger } = captureLogger();
  const closed = [];
  await assert.rejects(
    start({
      config: loadConfig({}),
      appStore: {
        async initialize() {
          throw new Error('initialization failed');
        },
        async close() {
          closed.push('internal');
        }
      },
      database: {
        async closeAll() {
          closed.push('external');
        }
      },
      log: logger
    }),
    /initialization failed/
  );
  assert.deepEqual(closed.sort(), ['external', 'internal']);
});

test('error logs omit raw SQL, passwords, and exception messages', () => {
  const { logger, events } = captureLogger();
  logger.reportError(
    'database_error',
    Object.assign(new Error('SELECT secret FROM passwords'), { code: 'ER_ACCESS_DENIED_ERROR' })
  );
  assert.equal(events[0].code, 'ER_ACCESS_DENIED_ERROR');
  assert.ok(!JSON.stringify(events).includes('SELECT'));
  assert.ok(!JSON.stringify(events).includes('passwords'));
});
