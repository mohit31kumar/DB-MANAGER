'use strict';

const store = require('../store');
const { createDatabaseConnectionPolicy } = require('../security/database-connection-policy');
const { mysqlTransport } = require('../security/mysql-transport');
const { postgresTlsOptions } = require('../security/postgres-tls');
const { actionableDatabaseTlsError } = require('../security/database-tls-errors');
const MySqlAdapter = require('./mysql-adapter');
const PostgresAdapter = require('./postgres-adapter');

const { createAdapterRegistry } = require('./adapter-registry');
let runtime = {};
let registry = createRegistry();
let policy = createDatabaseConnectionPolicy();

function configure(options = {}) {
  policy = createDatabaseConnectionPolicy(options);
  runtime = options.runtime || {};
  if (registry.stats().cachedAdapters === 0) registry = createRegistry();
}

function validateConnectionTarget(config) {
  return policy.validateConnectionTarget(config);
}

function adapterFor(conn) {
  return conn && conn.db_type === 'postgres' ? PostgresAdapter : MySqlAdapter;
}

function createRegistry() {
  return createAdapterRegistry({
    create: createAdapter,
    maxAdapters: runtime.maxAdapters,
    maxUserAdapters: runtime.maxUserAdapters,
    idleMs: runtime.adapterIdleMs
  });
}

async function createAdapter(userId, connId) {
  const conn = await store.getConnectionById(userId, connId, true);
  if (!conn) return null;
  const target = await validateConnectionTarget(conn);
  const Adapter = adapterFor(conn);
  return new Adapter({
    ...conn,
    ssl: target.ssl,
    host: target.connectHost,
    servername: target.host,
    port: target.port,
    poolSize: runtime.poolSize,
    maxPgPools: runtime.maxPgPools
  });
}

async function getAdapter(userId, connId) {
  const lease = await registry.acquire(userId, connId);
  lease.release();
  return lease.adapter;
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
  try {
    await client.connect();
  } finally {
    await client.end();
  }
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
  try {
    await conn.ping();
  } finally {
    await conn.end();
  }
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
  acquireAdapter: (userId, connId) => registry.acquire(userId, connId),
  removePool: (userId, connId) => registry.remove(userId, connId),
  removeAllUserPools: (userId) => registry.removeUser(userId),
  closeAll: () => registry.closeAll(),
  sweepIdle: () => registry.sweep(),
  poolStats: () => registry.stats(),
  testConnection,
  validateConnectionTarget,
  isTlsOptional: () => policy.tlsOptional
};
