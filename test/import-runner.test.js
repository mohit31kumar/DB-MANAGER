'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { runCsvImport, runSqlImport } = require('../services/import-runner');

async function withTempFile(t, extension, content) {
  const directory = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'dbm-test-'));
  const filePath = path.join(directory, `input.${extension}`);
  await fs.promises.writeFile(filePath, content);
  t.after(() => fs.promises.rm(directory, { recursive: true, force: true }));
  return filePath;
}

function fakeAdapter() {
  const events = [];
  const client = { query: async (sql) => events.push(typeof sql === 'string' ? sql : sql.text) };
  return {
    events,
    dialect: 'mysql',
    async withTransaction(database, work) {
      events.push(`BEGIN:${database}`);
      try {
        const result = await work(client);
        events.push('COMMIT');
        return result;
      } catch (error) {
        events.push('ROLLBACK');
        throw error;
      }
    },
    async withConnection(database, work) {
      events.push(`CONNECT:${database}`);
      return work(client);
    },
    async executeStatement(_client, sql) {
      events.push(sql);
      if (sql.includes('FAIL')) throw new Error('simulated failure');
    },
    async insertRow(_database, _table, values) {
      events.push(`INSERT:${values.id}:${values.note}`);
      if (values.id === 'bad') throw new Error('invalid id');
    }
  };
}

test('atomic SQL import uses one connection, restores settings, and rolls back on failure', async (t) => {
  const filePath = await withTempFile(t, 'sql', 'SELECT 1; SELECT FAIL; SELECT 3;');
  const adapter = fakeAdapter();

  await assert.rejects(
    () =>
      runSqlImport({
        adapter,
        database: 'app',
        filePath,
        policy: 'atomic',
        disableForeignKeys: true,
        limits: { maxStatements: 10, statementMaxBytes: 1024, statementTimeoutMs: 1000 }
      }),
    /statement 2 failed/i
  );
  assert.deepEqual(adapter.events.slice(-3), ['SELECT FAIL', 'SET FOREIGN_KEY_CHECKS = 1', 'ROLLBACK']);
});

test('continue policy reports SQL and CSV failures without buffering the files', async (t) => {
  const sqlPath = await withTempFile(t, 'sql', 'SELECT 1; SELECT FAIL; SELECT 3;');
  const csvPath = await withTempFile(t, 'csv', 'id,note\n1,"hello\nworld"\nbad,nope\n2,done\n');
  const adapter = fakeAdapter();

  const sql = await runSqlImport({
    adapter,
    database: 'app',
    filePath: sqlPath,
    policy: 'continue',
    limits: { maxStatements: 10, statementMaxBytes: 1024, statementTimeoutMs: 1000 }
  });
  const csv = await runCsvImport({
    adapter,
    database: 'app',
    table: 'notes',
    filePath: csvPath,
    policy: 'continue',
    limits: { maxRows: 10, fieldMaxBytes: 1024, statementTimeoutMs: 1000 }
  });

  assert.deepEqual({ succeeded: sql.succeeded, failed: sql.failed }, { succeeded: 2, failed: 1 });
  assert.deepEqual({ succeeded: csv.succeeded, failed: csv.failed }, { succeeded: 2, failed: 1 });
  assert.ok(adapter.events.includes('INSERT:1:hello\nworld'));
});
