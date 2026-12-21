'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');

const db = require('../db');

test('rejects database connection tests that do not request TLS', async () => {
  db.configure({ databaseTlsRequired: true });
  await assert.rejects(
    db.testConnection({ host: '8.8.8.8', port: 3306, db_type: 'mysql', ssl: false }),
    (err) => err.code === 'DATABASE_TLS_REQUIRED'
  );
});
