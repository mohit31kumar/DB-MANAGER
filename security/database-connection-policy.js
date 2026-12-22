'use strict';

const { assertDatabaseTarget, isPrivateDatabaseAddress } = require('./network-policy');

function createDatabaseConnectionPolicy(options = {}) {
  const development = options.nodeEnv === 'development';
  const allowPrivate = development && options.allowPrivateDbHosts === true;
  const tlsOptional = allowPrivate && options.databaseTlsRequired === false;

  async function validateConnectionTarget(config) {
    const target = await assertDatabaseTarget({
      host: config.host,
      port: config.port || (config.db_type === 'postgres' ? 5432 : 3306),
      allowPrivate,
      lookup: options.lookup
    });
    const ssl = [true, 1, '1', 'true', 'on'].includes(config.ssl);
    if (!ssl && !(tlsOptional && target.addresses.every(isPrivateDatabaseAddress))) {
      const error = new Error(
        'Verified TLS is required unless connecting to an explicitly enabled local development database.'
      );
      error.code = 'DATABASE_TLS_REQUIRED';
      throw error;
    }
    return { ...target, ssl };
  }

  return { validateConnectionTarget, tlsOptional };
}

module.exports = { createDatabaseConnectionPolicy };
