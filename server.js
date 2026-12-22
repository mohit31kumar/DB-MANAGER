'use strict';

require('dotenv').config();

const { createApp } = require('./app');
const { loadConfig, validateConfig } = require('./config');
const store = require('./store');
const db = require('./db');
const { createEmailService } = require('./services/email');
const { createVerificationService } = require('./services/email-verification');
const { MySqlSessionStore } = require('./services/mysql-session-store');
const { createCredentialCrypto } = require('./security/credential-crypto');
const { actionableDatabaseTlsError } = require('./security/database-tls-errors');

async function start() {
  const config = loadConfig();
  validateConfig(config);
  const credentialCrypto = createCredentialCrypto({
    keyRing: config.credentials.keyRing,
    currentVersion: config.credentials.currentVersion
  });
  await store.initialize({ credentialCrypto });
  db.configure({ nodeEnv: config.nodeEnv, ...config.security });

  const sessionStore = new MySqlSessionStore({
    pool: store.getPool(),
    defaultTtlMs: config.session.ttlHours * 60 * 60 * 1000
  });

  const emailService = createEmailService(config);
  const emailVerification = createVerificationService({ store, emailService, config });
  const app = createApp({ config, store, db, emailVerification, sessionStore });

  return app.listen(config.port, () => {
    console.log(`DB Manager is live on port ${config.port}.`);
  });
}

if (require.main === module) {
  start().catch((err) => {
    const actionableError = actionableDatabaseTlsError(err);
    console.error('Failed to start DB Manager:', actionableError.message);
    process.exit(1);
  });
}

module.exports = { start };
