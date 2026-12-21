'use strict';

const store = require('../store');
const { assertPublicDatabaseTarget } = require('../security/network-policy');
const MySqlAdapter = require('./mysql-adapter');
const PostgresAdapter = require('./postgres-adapter');

const adapters = {};
let databaseTlsRequired = true;

function configure(options = {}) {
  databaseTlsRequired = options.databaseTlsRequired !== false;
}

function assertTlsEnabled(config) {
  const enabled = config.ssl === true || config.ssl === 1 || config.ssl === 'true' || config.ssl === 'on';
  if (databaseTlsRequired && !enabled) {
    const error = new Error('A verified TLS connection is required for public database hosts.');
    error.code = 'DATABASE_TLS_REQUIRED';
    throw error;
  }
  return enabled;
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

  assertTlsEnabled(conn);
  const target = await assertPublicDatabaseTarget({ host: conn.host, port: conn.port });

  const Adapter = adapterFor(conn);
  const adapter = new Adapter({
    ...conn,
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
    connectionTimeoutMillis: 10000
  };
  if (useSSL) {
    connConfig.ssl = { rejectUnauthorized: true, servername: config.servername || config.host };
  }
  const client = new Client(connConfig);
  await client.connect();
  await client.end();
}

async function tryConnectMySql(config, useSSL) {
  const mysql = require('mysql2/promise');
  const connConfig = {
    host: config.host,
    port: config.port || 3306,
    user: config.username || config.user,
    password: config.password,
    database: config.database_name || config.database || undefined,
    connectTimeout: 10000
  };
  if (useSSL) {
    connConfig.ssl = { rejectUnauthorized: true, servername: config.servername || config.host };
  }
  const conn = await mysql.createConnection(connConfig);
  await conn.ping();
  await conn.end();
}

async function testConnection(config) {
  const dbType = config.db_type || 'mysql';
  const sslMode = assertTlsEnabled(config);
  const defaultPort = dbType === 'postgres' ? 5432 : 3306;
  const target = await assertPublicDatabaseTarget({
    host: config.host,
    port: config.port || defaultPort
  });
  const safeConfig = {
    ...config,
    host: target.connectHost,
    servername: target.host,
    port: target.port
  };

  if (dbType === 'postgres') {
    await tryConnectPg(safeConfig, sslMode);
  } else {
    await tryConnectMySql(safeConfig, sslMode);
  }

  return { success: true, ssl: sslMode };
}

module.exports = { configure, getAdapter, removePool, removeAllUserPools, testConnection };
