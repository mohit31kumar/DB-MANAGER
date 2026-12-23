'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { executeQuery } = require('../features/query/service');
const { createConnectionsService } = require('../features/connections/service');
const { browseTable, buildValuesFromBody } = require('../features/tables/service');
const { decodeRowKey } = require('../db/row-key');
const { normalizeEmail, parsePositiveId, isNonEmptyString } = require('../shared/validation.mts');

test('shared validation rejects malformed types and connection IDs', () => {
  assert.equal(normalizeEmail('  USER@example.com '), 'user@example.com');
  assert.equal(normalizeEmail(['user@example.com']), '');
  assert.equal(isNonEmptyString({}), false);
  assert.equal(parsePositiveId('17'), 17);
  for (const value of ['17abc', '0', '-1', '9007199254740992', [], undefined]) {
    assert.equal(parsePositiveId(value), null);
  }
});

test('query service keeps row caps and timeout options', async () => {
  const adapter = {
    dialect: 'postgres',
    async runQuery(database, sql, params, options) {
      assert.equal(database, 'test');
      assert.match(sql, /LIMIT 3/i);
      assert.deepEqual(params, []);
      assert.equal(options.timeoutMs, 123);
      return { columns: ['id'], rows: [{ id: 1 }, { id: 2 }, { id: 3 }], affectedRows: 3 };
    }
  };
  const result = await executeQuery({
    adapter,
    database: 'test',
    sqlQuery: 'SELECT id FROM items',
    limits: { queryMaxRows: 2, queryTimeoutMs: 123 }
  });
  assert.equal(result.rows.length, 2);
  assert.equal(result.truncated, true);
});

test('query service restores foreign key checks even on execution failure', async () => {
  const events = [];
  const client = {
    async query(sql) {
      events.push(sql);
    }
  };
  const adapter = {
    dialect: 'mysql',
    async withConnection(_database, work) {
      return work(client);
    },
    async runQueryOnConnection(executor) {
      assert.equal(executor, client);
      throw new Error('failed query');
    }
  };
  await assert.rejects(
    executeQuery({ adapter, sqlQuery: 'DELETE FROM items', disableFK: true }),
    /failed query/
  );
  assert.deepEqual(events, ['SET FOREIGN_KEY_CHECKS = 0', 'SET FOREIGN_KEY_CHECKS = 1']);
});

test('connection service validates targets before user-scoped writes and pool invalidation', async () => {
  const events = [];
  const service = createConnectionsService({
    db: {
      async validateConnectionTarget(input) {
        events.push('validate');
        if (input.host === 'blocked') throw new Error('blocked');
        return { host: input.host, port: 3306, ssl: true };
      },
      async removePool(userId, id) {
        events.push(['pool', userId, id]);
      }
    },
    store: {
      async updateConnection(userId, id, input) {
        events.push(['update', userId, id, input.ssl]);
      }
    }
  });
  const input = { name: 'test', host: 'public.example', user: 'alice' };
  await service.save(7, input, 9);
  assert.deepEqual(events, ['validate', ['update', 7, 9, true], ['pool', 7, 9]]);
  await assert.rejects(service.save(7, { ...input, host: 'blocked' }, 9), /blocked/);
  assert.equal(events.length, 4);
});

test('table service creates composite row identities and accepts only known fields', async () => {
  const adapter = {
    async getTableData() {
      return { rows: [{ tenant: 1, id: 2 }], columns: ['tenant', 'id'], totalRows: 5 };
    },
    async getPrimaryKeys() {
      return ['tenant', 'id'];
    }
  };
  const result = await browseTable(adapter, 'test', 'items', { page: 1, perPage: 2 });
  assert.equal(result.totalPages, 3);
  assert.deepEqual(decodeRowKey(result.rowKeys[0], result.primaryKeys), { tenant: 1, id: 2 });
  const values = buildValuesFromBody({ col_name: 'Alice', col_code_null: 'on', col_unknown: 'ignored' }, [
    { Field: 'name' },
    { Field: 'code' }
  ]);
  assert.deepEqual({ ...values }, { name: 'Alice', code: null });
});
