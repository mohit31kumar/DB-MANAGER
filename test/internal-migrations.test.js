'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');

const { runInternalMigrations } = require('../infrastructure/internal-migrations');

test('internal migrations run once in order while holding the database lock', async () => {
  const events = [];
  const appliedRows = [{ id: '001' }];
  const pool = {
    async query(sql) {
      if (sql.includes('GET_LOCK')) return [[{ acquired: 1 }]];
      if (sql.includes('CREATE TABLE')) {
        events.push('create-table');
        return [[], []];
      }
      if (sql.includes('SELECT id')) return [appliedRows, []];
      if (sql.includes('RELEASE_LOCK')) {
        events.push('release-lock');
        return [[{ released: 1 }]];
      }
      throw new Error(`Unexpected query: ${sql}`);
    },
    async execute(sql, params) {
      assert.match(sql, /INSERT INTO internal_schema_migrations/);
      events.push(`record:${params[0]}`);
      return [{ affectedRows: 1 }];
    }
  };

  await runInternalMigrations(pool, [
    { id: '001', up: async () => events.push('run:001') },
    { id: '002', up: async () => events.push('run:002') },
    { id: '003', up: async () => events.push('run:003') }
  ]);

  assert.deepEqual(events, [
    'create-table',
    'run:002',
    'record:002',
    'run:003',
    'record:003',
    'release-lock'
  ]);
});

test('internal migrations stop if the advisory lock cannot be acquired', async () => {
  const pool = { query: async () => [[{ acquired: 0 }]] };
  await assert.rejects(() => runInternalMigrations(pool, []), /Could not acquire/);
});
