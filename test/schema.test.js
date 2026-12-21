'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

test('bootstrap schema creates users before dependent tables', () => {
  const schema = fs.readFileSync(path.join(__dirname, '..', 'database', 'db_manager.sql'), 'utf8');
  const usersPosition = schema.indexOf('CREATE TABLE IF NOT EXISTS `users`');
  const connectionsPosition = schema.indexOf('CREATE TABLE IF NOT EXISTS `connections`');
  const tokensPosition = schema.indexOf('CREATE TABLE IF NOT EXISTS `email_verification_tokens`');

  assert.ok(usersPosition >= 0);
  assert.ok(connectionsPosition > usersPosition);
  assert.ok(tokensPosition > usersPosition);
  assert.match(schema, /`email` varchar\(320\)/);
  assert.match(schema, /`db_type` varchar\(20\)/);
  assert.match(schema, /`password_format` varchar\(32\)/);
  assert.match(schema, /CREATE TABLE IF NOT EXISTS `app_sessions`/);
  assert.match(schema, /COLLATE ascii_bin/);
  assert.match(schema, /CREATE TABLE IF NOT EXISTS `auth_lockouts`/);
  assert.match(schema, /CREATE TABLE IF NOT EXISTS `internal_schema_migrations`/);
});
