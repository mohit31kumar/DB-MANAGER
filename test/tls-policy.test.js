'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');

const db = require('../db');
const { createDatabaseConnectionPolicy } = require('../security/database-connection-policy');
const { mysqlTransport } = require('../security/mysql-transport');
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
