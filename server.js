'use strict';

require('dotenv').config({ quiet: true });

const { once } = require('node:events');
const { createApp } = require('./app');
const { loadConfig, validateConfig } = require('./config');
const store = require('./store');
const db = require('./db');
const { createEmailService } = require('./services/email');
const { createVerificationService } = require('./services/email-verification');
const { MySqlSessionStore } = require('./services/mysql-session-store');
const { createCredentialCrypto } = require('./security/credential-crypto');
const { actionableDatabaseTlsError } = require('./security/database-tls-errors');
const { createHealth } = require('./infrastructure/health');
const { createShutdown } = require('./infrastructure/lifecycle');
const { logger } = require('./infrastructure/logger');

async function start({ config = loadConfig(), appStore = store, database = db, log = logger } = {}) {
  validateConfig(config);
  const credentialCrypto = createCredentialCrypto({
    keyRing: config.credentials.keyRing,
    currentVersion: config.credentials.currentVersion
  });
  const health = createHealth({
    check: () => appStore.testInternalConnection(),
    timeoutMs: config.runtime.readinessTimeoutMs
  });
  let metricsTimer;
  async function closeResources() {
    clearInterval(metricsTimer);
    const results = await Promise.allSettled([database.closeAll(), appStore.close()]);
    if (results.some((result) => result.status === 'rejected')) throw new Error('Database cleanup failed');
  }

  try {
    await appStore.initialize({ credentialCrypto });
    database.configure({ nodeEnv: config.nodeEnv, ...config.security, runtime: config.runtime });
    const sessionStore = new MySqlSessionStore({
      pool: appStore.getPool(),
      defaultTtlMs: config.session.ttlHours * 60 * 60 * 1000
    });
    const emailService = createEmailService(config);
    const emailVerification = createVerificationService({ store: appStore, emailService, config });
    const app = createApp({
      config,
      store: appStore,
      db: database,
      emailVerification,
      sessionStore,
      health,
      logger: log
    });
    const server = app.listen(config.port, '0.0.0.0');
    await once(server, 'listening');
    server.headersTimeout = 15000;
    server.requestTimeout = 120000;
    log.info('server_started', { port: config.port, environment: config.nodeEnv });

    let sweeping = false;
    metricsTimer = setInterval(
      async () => {
        if (sweeping || !health.isAccepting()) return;
        sweeping = true;
        try {
          log.info('runtime_metrics', {
            ...database.poolStats(),
            ...app.locals.runtimeStats(),
            rssBytes: process.memoryUsage().rss,
            heapUsedBytes: process.memoryUsage().heapUsed
          });
          await database.sweepIdle();
        } catch (err) {
          log.reportError('pool_maintenance_failed', err);
        } finally {
          sweeping = false;
        }
      },
      Math.min(config.runtime.metricsIntervalMs, config.runtime.adapterIdleMs)
    );
    metricsTimer.unref();
    const stop = createShutdown({
      server,
      health,
      closeResources,
      logger: log,
      timeoutMs: config.runtime.shutdownTimeoutMs
    });
    return { server, health, stop };
  } catch (err) {
    await closeResources().catch((cleanupError) => log.reportError('startup_cleanup_failed', cleanupError));
    throw err;
  }
}

function main() {
  let config;
  try {
    config = loadConfig();
    validateConfig(config);
  } catch (err) {
    // Config validation errors contain setting names, never their values.
    logger.error('invalid_configuration', { message: err.message });
    process.exitCode = 1;
    return;
  }
  let stopping = false;
  const startup = start({ config });
  for (const signal of ['SIGTERM', 'SIGINT']) {
    process.on(signal, async () => {
      if (stopping) return;
      stopping = true;
      const deadline = setTimeout(() => process.exit(1), config.runtime.shutdownTimeoutMs);
      try {
        const runtime = await startup;
        if (!(await runtime.stop(signal))) process.exit(1);
        process.exitCode = 0;
      } catch {
        process.exit(1);
      } finally {
        clearTimeout(deadline);
      }
    });
  }
  startup.catch((err) => {
    const actionable = actionableDatabaseTlsError(err);
    logger.reportError('startup_failed', err, actionable !== err ? { hint: actionable.message } : {});
    process.exit(1);
  });
}

if (require.main === module) main();

module.exports = { start };
