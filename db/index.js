'use strict';

const store = require('../store');
const { assertPublicDatabaseTarget } = require('../security/network-policy');
const MySqlAdapter = require('./mysql-adapter');
const PostgresAdapter = require('./postgres-adapter');

const adapters = {};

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

  const conn = await store.getConnectionById(userId, connId);
  if (!conn) return null;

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
    connectTimeoutMillis: 10000
  };
  if (useSSL) {
    connConfig.ssl = { rejectUnauthorized: false, servername: config.servername || config.host };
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
    connConfig.ssl = { rejectUnauthorized: false, servername: config.servername || config.host };
  }
  const conn = await mysql.createConnection(connConfig);
  await conn.ping();
  await conn.end();
}

async function testConnection(config) {
  const dbType = config.db_type || 'mysql';
  const sslMode = config.ssl === true || config.ssl === 1 || config.ssl === 'true';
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
    if (sslMode) {
      try {
        await tryConnectPg(safeConfig, true);
        return { success: true, ssl: true };
      } catch {
        await tryConnectPg(safeConfig, false);
        return {
          success: true,
          ssl: false,
          note: 'Server does not support SSL. Connected without encryption.'
        };
      }
    } else {
      try {
        await tryConnectPg(safeConfig, false);
        return { success: true, ssl: false };
      } catch (err) {
        if (err.message && (err.message.includes('SSL') || err.message.includes('ssl'))) {
          await tryConnectPg(safeConfig, true);
          return { success: true, ssl: true, note: 'Server requires SSL. Connected with encryption.' };
        }
        throw err;
      }
    }
  } else {
    if (sslMode) {
      try {
        await tryConnectMySql(safeConfig, true);
        return { success: true, ssl: true };
      } catch (err) {
        if (err.code === 'HANDSHAKE_NO_SSL_SUPPORT') {
          await tryConnectMySql(safeConfig, false);
          return {
            success: true,
            ssl: false,
            note: 'Server does not support SSL. Connected without encryption.'
          };
        }
        throw err;
      }
    } else {
      try {
        await tryConnectMySql(safeConfig, false);
        return { success: true, ssl: false };
      } catch (err) {
        if (err.message && err.message.includes('insecure transport')) {
          await tryConnectMySql(safeConfig, true);
          return { success: true, ssl: true, note: 'Server requires SSL. Connected with encryption.' };
        }
        throw err;
      }
    }
  }
}

module.exports = { getAdapter, removePool, removeAllUserPools, testConnection };
