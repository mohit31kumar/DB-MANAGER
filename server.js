'use strict';

require('dotenv').config();

const { createApp } = require('./app');
const { loadConfig, validateConfig } = require('./config');
const store = require('./store');
const db = require('./db');
const { createEmailService } = require('./services/email');
const { createVerificationService } = require('./services/email-verification');

async function start() {
  const config = loadConfig();
  validateConfig(config);
  await store.initialize();

  const emailService = createEmailService(config);
  const emailVerification = createVerificationService({ store, emailService, config });
  const app = createApp({ config, store, db, emailVerification });

  return app.listen(config.port, () => {
    console.log(`DB Manager is live on port ${config.port}.`);
  });
}

if (require.main === module) {
  start().catch((err) => {
    console.error('Failed to start DB Manager:', err.message);
    process.exit(1);
  });
}

module.exports = { start };
