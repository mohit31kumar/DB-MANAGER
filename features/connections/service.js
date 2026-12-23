'use strict';

const { isNonEmptyString } = require('../../shared/validation.mts');

function createConnectionsService({ store, db }) {
  async function save(userId, input, connId = null) {
    const { name, host, port, user, password, database, ssl, db_type } = input;
    if (![name, host, user].every(isNonEmptyString)) {
      throw new Error('Name, host, and username are required.');
    }
    const target = await db.validateConnectionTarget({ host, port, ssl, db_type });
    const values = {
      name,
      host: target.host,
      port: target.port,
      user,
      password,
      database: database || '',
      ssl: target.ssl,
      db_type: db_type || 'mysql'
    };
    if (connId === null) return store.addConnection(userId, values);
    await store.updateConnection(userId, connId, values);
    await db.removePool(userId, connId);
    return connId;
  }
  async function remove(userId, connId) {
    await store.deleteConnection(userId, connId);
    await db.removePool(userId, connId);
  }
  return { save, remove };
}

module.exports = { createConnectionsService };
