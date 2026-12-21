'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');

const { MySqlSessionStore } = require('../services/mysql-session-store');

test('persists and restores serialized sessions through MySQL', async () => {
  const calls = [];
  const pool = {
    async execute(sql, params) {
      calls.push({ sql, params });
      if (sql.startsWith('SELECT data')) {
        return [[{ data: JSON.stringify({ user: { id: 7 } }) }]];
      }
      return [{ affectedRows: 1 }];
    }
  };
  const store = new MySqlSessionStore({ pool });

  await new Promise((resolve, reject) => {
    store.set('session-id', { cookie: {}, user: { id: 7 } }, (err) => (err ? reject(err) : resolve()));
  });
  const restored = await new Promise((resolve, reject) => {
    store.get('session-id', (err, value) => (err ? reject(err) : resolve(value)));
  });

  assert.deepEqual(restored, { user: { id: 7 } });
  assert.match(calls[0].sql, /INSERT INTO app_sessions/);
  assert.equal(calls[0].params[0], 'session-id');
});
