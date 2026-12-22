'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { constrainQueryResult, leadingKeyword, prepareBoundedQuery } = require('../services/query-limits');

test('read queries are wrapped with a server row cap and truncated safely', async () => {
  const prepared = await prepareBoundedQuery('WITH values AS (SELECT 1 AS id) SELECT * FROM values;', {
    dialect: 'postgres',
    maxRows: 2
  });
  assert.equal(prepared.bounded, true);
  assert.match(prepared.sql, /LIMIT 3$/);

  const result = constrainQueryResult(
    { columns: ['id'], rows: [{ id: 1 }, { id: 2 }, { id: 3 }], affectedRows: 3 },
    prepared
  );
  assert.equal(result.rows.length, 2);
  assert.equal(result.truncated, true);
});

test('mutation queries remain unchanged and multiple statements are rejected', async () => {
  const prepared = await prepareBoundedQuery('UPDATE jobs SET done = 1;', { maxRows: 2 });
  assert.equal(prepared.sql, 'UPDATE jobs SET done = 1');
  assert.equal(prepared.bounded, false);
  assert.equal(leadingKeyword('-- comment\nSELECT 1'), 'SELECT');
  await assert.rejects(() => prepareBoundedQuery('SELECT 1; SELECT 2;'), /exactly one SQL statement/i);
});
