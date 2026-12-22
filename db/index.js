'use strict';

const store = require('../store');
const { createDatabaseConnectionPolicy } = require('../security/database-connection-policy');
const { mysqlTransport } = require('../security/mysql-transport');
const { postgresTlsOptions } = require('../security/postgres-tls');
const { actionableDatabaseTlsError } = require('../security/database-tls-errors');
const MySqlAdapter = require('./mysql-adapter');
const PostgresAdapter = require('./postgres-adapter');

const adapters = {};
let policy = createDatabaseConnectionPolicy();

function configure(options = {}) {
  policy = createDatabaseConnectionPolicy(options);
}

function validateConnectionTarget(config) {
  return policy.validateConnectionTarget(config);
}

function adapterFor(conn) {
  return conn && conn.db_type === 'postgres' ? PostgresAdapter : MySqlAdapter;
}

async function getAdapter(userId, connId) {
  const key = `${userId}:${connId}`;
  const existing = adapters[key];
  if (existing && !existing.closed) return existing;

  if (existing) {
    await existing.close().catch(() => {});
    delete adapters[key];
  }

  const conn = await store.getConnectionById(userId, connId, true);
  if (!conn) return null;

  const target = await validateConnectionTarget(conn);

  const Adapter = adapterFor(conn);
  const adapter = new Adapter({
    ...conn,
    ssl: target.ssl,
    host: target.connectHost,
    servername: target.host,
    port: target.port
  });
  adapters[key] = adapter;
  return adapter;
}

async function removePool(userId, connId) {
  const key = `${userId}:${connId}`;
  const adapter = adapters[key];
  if (adapter) {
    await adapter.close().catch(() => {});
    delete adapters[key];
  }
}

function removeAllUserPools(userId) {
  const prefix = `${userId}:`;
  Object.keys(adapters).forEach((key) => {
    if (key.startsWith(prefix)) {
      const adapter = adapters[key];
      adapter.close().catch(() => {});
      delete adapters[key];
    }
  });
}

async function tryConnectPg(config, useSSL) {
  const { Client } = require('pg');
  const connConfig = {
    host: config.host,
    port: config.port || 5432,
    user: config.username || config.user,
    password: config.password,
    database: config.database_name || config.database || undefined,
    connectionTimeoutMillis: 10000,
    ssl: postgresTlsOptions({ ...config, ssl: useSSL })
  };
  const client = new Client(connConfig);
  await client.connect();
  await client.end();
}

async function tryConnectMySql(config, useSSL) {
  const mysql = require('mysql2/promise');
  const connConfig = {
    ...mysqlTransport({ ...config, ssl: useSSL }),
    user: config.username || config.user,
    password: config.password,
    database: config.database_name || config.database || undefined,
    connectTimeout: 10000
  };
  const conn = await mysql.createConnection(connConfig);
  await conn.ping();
  await conn.end();
}

async function testConnection(config) {
  const dbType = config.db_type || 'mysql';
  const target = await validateConnectionTarget(config);
  const sslMode = target.ssl;
  const safeConfig = {
    ...config,
    host: target.connectHost,
    servername: target.host,
    port: target.port
  };

  try {
    if (dbType === 'postgres') {
      await tryConnectPg(safeConfig, sslMode);
    } else {
      await tryConnectMySql(safeConfig, sslMode);
    }
  } catch (err) {
    throw actionableDatabaseTlsError(err);
  }

  return { success: true, ssl: sslMode };
}

module.exports = {
  configure,
  getAdapter,
  removePool,
  removeAllUserPools,
  testConnection,
  validateConnectionTarget,
  isTlsOptional: () => policy.tlsOptional
};
