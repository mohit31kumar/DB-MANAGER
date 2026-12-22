'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');

const db = require('../db');
const { createDatabaseConnectionPolicy } = require('../security/database-connection-policy');
const { mysqlTransport } = require('../security/mysql-transport');
const { postgresTlsOptions } = require('../security/postgres-tls');
const { actionableDatabaseTlsError } = require('../security/database-tls-errors');
const net = require('node:net');

test('rejects database connection tests that do not request TLS', async () => {
  db.configure({ databaseTlsRequired: true });
  await assert.rejects(
    db.testConnection({ host: '8.8.8.8', port: 3306, db_type: 'mysql', ssl: false }),
    (err) => err.code === 'DATABASE_TLS_REQUIRED'
  );
});

test('MySQL TLS uses the original hostname but connects to the validated address', (t) => {
  const socket = {};
  const connect = t.mock.method(net, 'connect', () => socket);
  const transport = mysqlTransport({ host: '8.8.8.8', servername: 'db.example.com', port: 3306, ssl: true });
  assert.equal(transport.host, 'db.example.com');
  assert.deepEqual(transport.ssl, { rejectUnauthorized: true, verifyIdentity: true });
  assert.equal(transport.stream(), socket);
  assert.deepEqual(connect.mock.calls[0].arguments, [{ host: '8.8.8.8', port: 3306 }]);
});

test('PostgreSQL TLS options preserve hostname verification for tests and saved connections', () => {
  assert.equal(postgresTlsOptions({ host: '127.0.0.1', ssl: false }), false);
  assert.deepEqual(postgresTlsOptions({ host: '127.0.0.1', servername: 'db.example.com', ssl: true }), {
    rejectUnauthorized: true,
    servername: 'db.example.com'
  });
});

test('database TLS errors explain missing TLS support without suggesting a downgrade', () => {
  const error = actionableDatabaseTlsError(
    Object.assign(new Error('Server does not support SSL'), { code: 'HANDSHAKE_NO_SSL_SUPPORT' })
  );
  assert.match(error.message, /server does not support TLS/i);
  assert.match(error.message, /ALLOW_PRIVATE_DB_HOSTS=true/);
});

test('database TLS errors identify an unavailable issuing CA', () => {
  const error = actionableDatabaseTlsError(
    Object.assign(new Error('unable to get local issuer certificate'), {
      code: 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY'
    })
  );
  assert.match(error.message, /CA is missing from Node.js trust/i);
  assert.match(error.message, /NODE_EXTRA_CA_CERTS/);
});

test('only explicitly enabled development private hosts may use plaintext', async () => {
  const options = { allowPrivateDbHosts: true, databaseTlsRequired: false };
  const dev = createDatabaseConnectionPolicy({ ...options, nodeEnv: 'development' });
  assert.equal(dev.tlsOptional, true);
  assert.equal((await dev.validateConnectionTarget({ host: '127.0.0.1', ssl: false })).ssl, false);
  await assert.rejects(dev.validateConnectionTarget({ host: '8.8.8.8', ssl: false }), {
    code: 'DATABASE_TLS_REQUIRED'
  });
  assert.equal((await dev.validateConnectionTarget({ host: '8.8.8.8', ssl: true })).ssl, true);
  const tlsDev = createDatabaseConnectionPolicy({ nodeEnv: 'development', allowPrivateDbHosts: true });
  await assert.rejects(tlsDev.validateConnectionTarget({ host: '127.0.0.1' }), {
    code: 'DATABASE_TLS_REQUIRED'
  });
  for (const nodeEnv of ['production', 'test', 'staging', undefined]) {
    const policy = createDatabaseConnectionPolicy({ ...options, nodeEnv });
    assert.equal(policy.tlsOptional, false);
    await assert.rejects(policy.validateConnectionTarget({ host: '127.0.0.1', ssl: true }), {
      code: 'BLOCKED_DATABASE_HOST'
    });
    await assert.rejects(policy.validateConnectionTarget({ host: '8.8.8.8' }), {
      code: 'DATABASE_TLS_REQUIRED'
    });
  }
});
