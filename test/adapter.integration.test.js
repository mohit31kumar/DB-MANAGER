'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const MySqlAdapter = require('../db/mysql-adapter');
const PostgresAdapter = require('../db/postgres-adapter');
const db = require('../db');
const store = require('../store');
const { runCsvImport, runSqlImport } = require('../services/import-runner');

const enabled = process.env.DB_ADAPTER_INTEGRATION === '1';

test(
  'development policy tests and reopens real local MySQL and PostgreSQL connections',
  { skip: !enabled },
  async (t) => {
    db.configure({ nodeEnv: 'development', allowPrivateDbHosts: true, databaseTlsRequired: false });
    const connections = [
      {
        host: '127.0.0.1',
        port: 3306,
        username: 'root',
        password: 'root',
        database_name: 'db_manager_contract',
        db_type: 'mysql',
        ssl: 0
      },
      {
        host: '127.0.0.1',
        port: 5432,
        username: 'postgres',
        password: 'postgres',
        database_name: 'db_manager_contract',
        db_type: 'postgres',
        ssl: 0
      }
    ];
    t.mock.method(store, 'getConnectionById', async (_userId, id) => connections[id - 1]);
    try {
      for (const [index, config] of connections.entries()) {
        assert.deepEqual(await db.testConnection(config), { success: true, ssl: false });
        const adapter = await db.getAdapter(1, index + 1);
        const result = await adapter.runQuery(config.database_name, 'SELECT 1 AS value');
        assert.equal(result.rows[0].value, 1);
      }
    } finally {
      await db.removePool(1, 1);
      await db.removePool(1, 2);
      db.configure();
    }
  }
);

async function temporaryFile(t, extension, content) {
  const directory = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'dbm-integration-'));
  const filePath = path.join(directory, `import.${extension}`);
  await fs.promises.writeFile(filePath, content);
  t.after(() => fs.promises.rm(directory, { recursive: true, force: true }));
  return filePath;
}

async function verifyContract(adapter, database, ddl) {
  await adapter.runQuery(database, 'DROP TABLE IF EXISTS contract_rows');
  await adapter.runQuery(database, ddl);

  try {
    assert.deepEqual(await adapter.getPrimaryKeys(database, 'contract_rows'), ['tenant_id', 'item_id']);

    const empty = await adapter.getTableData(database, 'contract_rows', { page: -1, perPage: 1000 });
    assert.deepEqual(empty.columns, ['tenant_id', 'item_id', 'note']);
    assert.equal(empty.totalRows, 0);

    await adapter.insertRow(database, 'contract_rows', { tenant_id: 1, item_id: 2, note: null });
    assert.equal(
      (await adapter.getRowByKey(database, 'contract_rows', { tenant_id: 1, item_id: 2 })).note,
      null
    );

    const streamedRows = [];
    for await (const row of adapter.iterateTableRows(database, 'contract_rows', {
      batchSize: 1,
      maxRows: 1
    })) {
      streamedRows.push(row);
    }
    assert.equal(streamedRows.length, 1);

    const queryRows = [];
    for await (const row of adapter.iterateQueryRows(
      database,
      'SELECT * FROM contract_rows ORDER BY tenant_id, item_id',
      { batchSize: 1, maxRows: 2 }
    )) {
      queryRows.push(row);
    }
    assert.equal(queryRows.length, 1);

    await adapter.updateRow(database, 'contract_rows', { tenant_id: 1, item_id: 2 }, { note: 'updated' });
    assert.equal(
      (await adapter.getRowByKey(database, 'contract_rows', { tenant_id: 1, item_id: 2 })).note,
      'updated'
    );

    await adapter.deleteRow(database, 'contract_rows', { tenant_id: 1, item_id: 2 });
    assert.equal(await adapter.getRowByKey(database, 'contract_rows', { tenant_id: 1, item_id: 2 }), null);

    await assert.rejects(
      () =>
        adapter.withTransaction(database, async (client) => {
          await adapter.insertRow(
            database,
            'contract_rows',
            { tenant_id: 9, item_id: 9, note: 'rollback' },
            client
          );
          throw new Error('force rollback');
        }),
      /force rollback/
    );
    assert.equal(await adapter.getRowByKey(database, 'contract_rows', { tenant_id: 9, item_id: 9 }), null);
  } finally {
    await adapter.runQuery(database, 'DROP TABLE IF EXISTS contract_rows');
  }
}

test('MySQL adapter satisfies the shared data contract', { skip: !enabled }, async () => {
  const database = 'db_manager_contract';
  const adapter = new MySqlAdapter({
    host: '127.0.0.1',
    port: 3306,
    user: 'root',
    password: 'root',
    database,
    ssl: false
  });
  try {
    await verifyContract(
      adapter,
      database,
      'CREATE TABLE contract_rows (tenant_id INT NOT NULL, item_id INT NOT NULL, note VARCHAR(80) NULL, PRIMARY KEY (tenant_id, item_id))'
    );
    const selected = await adapter.runQuery(database, 'SELECT DATABASE() AS database_name');
    assert.equal(selected.rows[0].database_name, database);

    await adapter.runQuery(database, 'DROP TABLE IF EXISTS alter_contract');
    await adapter.runQuery(database, 'CREATE TABLE alter_contract (id INT PRIMARY KEY)');
    await adapter.addColumn(database, 'alter_contract', {
      name: 'created_at',
      type: 'TIMESTAMP',
      length: '',
      nullable: 'NO',
      default: 'CURRENT_TIMESTAMP',
      defaultNull: '',
      extra: '',
      position: '',
      after: ''
    });
    const columns = await adapter.getTableStructure(database, 'alter_contract');
    assert.ok(columns.some((column) => column.Field === 'created_at'));
    await adapter.runQuery(database, 'DROP TABLE alter_contract');
  } finally {
    await adapter.close();
  }
});

test('PostgreSQL adapter satisfies the shared data contract', { skip: !enabled }, async () => {
  const database = 'db_manager_contract';
  const adapter = new PostgresAdapter({
    host: '127.0.0.1',
    port: 5432,
    user: 'postgres',
    password: 'postgres',
    database,
    ssl: false
  });
  try {
    await verifyContract(
      adapter,
      database,
      'CREATE TABLE contract_rows (tenant_id INTEGER NOT NULL, item_id INTEGER NOT NULL, note VARCHAR(80) NULL, PRIMARY KEY (tenant_id, item_id))'
    );
    const selected = await adapter.runQuery(database, 'SELECT current_database() AS database_name');
    assert.equal(selected.rows[0].database_name, database);

    await adapter.runQuery(database, 'DROP TABLE IF EXISTS alter_contract');
    await adapter.runQuery(
      database,
      'CREATE TABLE alter_contract (id INTEGER PRIMARY KEY, label VARCHAR(20))'
    );
    await adapter.modifyColumn(database, 'alter_contract', 'label', {
      name: 'display_label',
      type: 'VARCHAR',
      length: '80',
      nullable: 'YES',
      default: '',
      defaultNull: 'on',
      extra: ''
    });
    const columns = await adapter.getTableStructure(database, 'alter_contract');
    const label = columns.find((column) => column.Field === 'display_label');
    assert.equal(label.Type, 'VARCHAR(80)');
    assert.equal(label.Null, 'YES');
    await adapter.runQuery(database, 'DROP TABLE alter_contract');
  } finally {
    await adapter.close();
  }
});

test('MySQL SQL and CSV imports support routines and multiline records', { skip: !enabled }, async (t) => {
  const database = 'db_manager_contract';
  const adapter = new MySqlAdapter({
    host: '127.0.0.1',
    port: 3306,
    user: 'root',
    password: 'root',
    database,
    ssl: false
  });
  const sqlPath = await temporaryFile(
    t,
    'sql',
    `DROP PROCEDURE IF EXISTS phase3_note_count;
DROP TABLE IF EXISTS phase3_import;
CREATE TABLE phase3_import (id INT PRIMARY KEY, note TEXT);
INSERT INTO phase3_import VALUES (1, 'semicolon;inside');
DELIMITER $$
CREATE PROCEDURE phase3_note_count()
BEGIN
  SELECT COUNT(*) AS total FROM phase3_import;
END$$
DELIMITER ;
`
  );
  const csvPath = await temporaryFile(t, 'csv', 'id,note\n2,"hello\nworld"\n');
  try {
    const sqlResult = await runSqlImport({
      adapter,
      database,
      filePath: sqlPath,
      policy: 'atomic',
      limits: { maxStatements: 20, statementMaxBytes: 1024 * 1024, statementTimeoutMs: 10_000 }
    });
    const csvResult = await runCsvImport({
      adapter,
      database,
      table: 'phase3_import',
      filePath: csvPath,
      policy: 'atomic',
      limits: { maxRows: 10, fieldMaxBytes: 1024, statementTimeoutMs: 10_000 }
    });
    assert.equal(sqlResult.failed, 0);
    assert.equal(csvResult.succeeded, 1);
    const rows = await adapter.runQuery(database, 'SELECT note FROM phase3_import ORDER BY id');
    assert.deepEqual(
      rows.rows.map((row) => row.note),
      ['semicolon;inside', 'hello\nworld']
    );
    const routine = await adapter.runQuery(database, 'SHOW PROCEDURE STATUS WHERE Name = ?', [
      'phase3_note_count'
    ]);
    assert.equal(routine.rows.length, 1);
  } finally {
    await adapter.runQuery(database, 'DROP PROCEDURE IF EXISTS phase3_note_count').catch(() => {});
    await adapter.runQuery(database, 'DROP TABLE IF EXISTS phase3_import').catch(() => {});
    await adapter.close();
  }
});

test('PostgreSQL SQL import preserves dollar-quoted function bodies', { skip: !enabled }, async (t) => {
  const database = 'db_manager_contract';
  const adapter = new PostgresAdapter({
    host: '127.0.0.1',
    port: 5432,
    user: 'postgres',
    password: 'postgres',
    database,
    ssl: false
  });
  const sqlPath = await temporaryFile(
    t,
    'sql',
    `DROP FUNCTION IF EXISTS phase3_echo(text);
CREATE FUNCTION phase3_echo(value text) RETURNS text AS $body$
BEGIN
  RETURN value || ';preserved';
END;
$body$ LANGUAGE plpgsql;
`
  );
  try {
    const result = await runSqlImport({
      adapter,
      database,
      filePath: sqlPath,
      policy: 'atomic',
      limits: { maxStatements: 10, statementMaxBytes: 1024 * 1024, statementTimeoutMs: 10_000 }
    });
    assert.equal(result.failed, 0);
    const output = await adapter.runQuery(database, `SELECT phase3_echo('value') AS result`);
    assert.equal(output.rows[0].result, 'value;preserved');
  } finally {
    await adapter.runQuery(database, 'DROP FUNCTION IF EXISTS phase3_echo(text)').catch(() => {});
    await adapter.close();
  }
});
