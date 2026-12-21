'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');

const MySqlAdapter = require('../db/mysql-adapter');
const PostgresAdapter = require('../db/postgres-adapter');

const enabled = process.env.DB_ADAPTER_INTEGRATION === '1';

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
