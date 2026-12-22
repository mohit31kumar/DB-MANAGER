'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');

const { loadConfig, validateConfig } = require('../config');

test('loads safe development defaults', () => {
  const config = loadConfig({});
  assert.equal(config.nodeEnv, 'development');
  assert.equal(config.port, 3000);
  assert.equal(config.registrationEnabled, true);
  assert.equal(config.security.allowPrivateDbHosts, false);
  assert.equal(config.security.databaseTlsRequired, true);
  assert.equal(config.email.deliveryMode, 'log');
  assert.equal(config.operations.queryMaxRows, 500);
  assert.equal(config.operations.exportMaxRows, 100_000);
  assert.doesNotThrow(() => validateConfig(config));
});

test('development connectivity flags are opt-in and rejected outside development', () => {
  const flags = { ALLOW_PRIVATE_DB_HOSTS: 'true', DATABASE_TLS_REQUIRED: 'false' };
  const config = loadConfig({ NODE_ENV: 'development', ...flags });
  assert.equal(config.security.allowPrivateDbHosts, true);
  assert.equal(config.security.databaseTlsRequired, false);
  assert.doesNotThrow(() => validateConfig(config));
  for (const NODE_ENV of ['production', 'staging', 'test']) {
    assert.throws(
      () => validateConfig(loadConfig({ NODE_ENV, ...flags })),
      /ALLOW_PRIVATE_DB_HOSTS[\s\S]*DATABASE_TLS_REQUIRED/
    );
  }
});

test('requires internal database TLS outside development', () => {
  const config = loadConfig({ NODE_ENV: 'production' });
  assert.throws(() => validateConfig(config), /INTERNAL_DB_SSL must be true outside development/);
});

test('requires production session and SMTP configuration', () => {
  const config = loadConfig({
    NODE_ENV: 'production',
    APP_BASE_URL: 'http://example.com',
    EMAIL_DELIVERY_MODE: 'log'
  });

  assert.throws(() => validateConfig(config), /SESSION_SECRET/);
  assert.throws(() => validateConfig(config), /https/);
});

test('accepts a valid production configuration', () => {
  const config = loadConfig({
    NODE_ENV: 'production',
    APP_BASE_URL: 'https://db.example.com',
    SESSION_SECRET: 'a'.repeat(48),
    CREDENTIAL_ENCRYPTION_KEYS: `v1:${Buffer.alloc(32, 1).toString('base64')}`,
    INTERNAL_DB_SSL: 'true',
    EMAIL_DELIVERY_MODE: 'smtp',
    SMTP_HOST: 'smtp.example.com',
    SMTP_FROM: 'DB Manager <no-reply@example.com>'
  });

  assert.doesNotThrow(() => validateConfig(config));
});
