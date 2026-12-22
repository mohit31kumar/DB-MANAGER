'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');

const DbAdapter = require('../db/adapter');
const MySqlAdapter = require('../db/mysql-adapter');
const PostgresAdapter = require('../db/postgres-adapter');
const { decodeRowKey, encodeRowKey, RowKeyError } = require('../db/row-key');
const {
  AdapterValidationError,
  mysqlColumnType,
  normalizePagination,
  postgresColumnType,
  validateCollation,
  validateMysqlEngine
} = require('../db/validation');

test('adapter contract exposes versioned cross-database capabilities', () => {
  const adapter = new DbAdapter({});
  assert.equal(adapter.contractVersion, 3);
  assert.deepEqual(adapter.capabilities, {
    databaseSelection: true,
    compositePrimaryKeys: true,
    transactions: true,
    storageEngines: false,
    tableCollations: false
  });
});

test('row keys round-trip composite and typed identities', () => {
  const source = {
    tenant_id: 7,
    binary_id: Buffer.from('a1b2', 'hex'),
    sequence: 9007199254740993n,
    created_at: new Date('2026-12-21T12:00:00.000Z')
  };
  const keys = ['tenant_id', 'binary_id', 'sequence', 'created_at'];
  const decoded = decodeRowKey(encodeRowKey(source, keys), keys);

  assert.equal(decoded.tenant_id, 7);
  assert.deepEqual(decoded.binary_id, source.binary_id);
  assert.equal(decoded.sequence, source.sequence);
  assert.deepEqual(decoded.created_at, source.created_at);
  assert.throws(() => decodeRowKey(encodeRowKey(source, keys), ['tenant_id']), RowKeyError);
  assert.throws(() => decodeRowKey('not-a-row-key', keys), RowKeyError);
});

test('DDL and pagination inputs are normalized through explicit allowlists', () => {
  assert.equal(mysqlColumnType('varchar', '255'), 'VARCHAR(255)');
  assert.equal(mysqlColumnType('enum', "'draft','published'"), "ENUM('draft','published')");
  assert.equal(postgresColumnType('longtext', ''), 'TEXT');
  assert.equal(postgresColumnType('decimal', '10,2'), 'DECIMAL(10,2)');
  assert.equal(validateMysqlEngine('archive'), 'ARCHIVE');
  assert.equal(validateCollation('utf8mb4_unicode_ci'), 'utf8mb4_unicode_ci');
  assert.deepEqual(normalizePagination('-2', '500'), { page: 1, perPage: 100 });

  assert.throws(() => mysqlColumnType('varchar); DROP TABLE users; --', ''), AdapterValidationError);
  assert.throws(() => mysqlColumnType('enum', "'ok'); DROP TABLE users; --"), AdapterValidationError);
  assert.throws(() => postgresColumnType('enum', "'a'"), AdapterValidationError);
  assert.throws(() => validateMysqlEngine('evil'), AdapterValidationError);
  assert.throws(() => validateCollation('utf8mb4_unicode_ci; DROP TABLE users'), AdapterValidationError);
});

test('MySQL query and transaction operations stay on one selected connection', async () => {
  const events = [];
  const connection = {
    async query(input) {
      const sql = typeof input === 'string' ? input : input.sql;
      events.push(sql);
      if (sql.startsWith('SELECT')) return [[{ value: 1 }], [{ name: 'value' }]];
      return [[], []];
    },
    async beginTransaction() {
      events.push('BEGIN');
    },
    async commit() {
      events.push('COMMIT');
    },
    async rollback() {
      events.push('ROLLBACK');
    },
    release() {
      events.push('RELEASE');
    }
  };
  const pool = { getConnection: async () => connection, end: async () => {} };
  const adapter = new MySqlAdapter({}, { pool });

  const result = await adapter.runQuery('reporting', 'SELECT 1 AS value');
  assert.deepEqual(result, { columns: ['value'], rows: [{ value: 1 }], affectedRows: 1 });
  await adapter.withTransaction('reporting', async (client) => client.query('UPDATE jobs SET done = 1'));

  assert.deepEqual(events, [
    'USE `reporting`',
    'SELECT 1 AS value',
    'RELEASE',
    'USE `reporting`',
    'BEGIN',
    'UPDATE jobs SET done = 1',
    'COMMIT',
    'RELEASE'
  ]);
});

test('PostgreSQL selects the requested database pool and applies valid alter statements', async () => {
  const statements = [];
  const client = {
    async query(input) {
      const sql = typeof input === 'string' ? input : input.text;
      statements.push(sql);
      if (sql.includes('current_database')) {
        return { rows: [{ database: 'analytics' }], fields: [{ name: 'database' }], rowCount: 1 };
      }
      return { rows: [], fields: [], rowCount: 0 };
    },
    release() {
      statements.push('RELEASE');
    }
  };
  const pools = new Map();
  const poolFactory = (config) => {
    const pool = {
      database: config.database,
      async query(sql) {
        statements.push(`${config.database}:${sql}`);
        return { rows: [{ database: config.database }], fields: [{ name: 'database' }], rowCount: 1 };
      },
      async connect() {
        return client;
      },
      async end() {}
    };
    pools.set(config.database, pool);
    return pool;
  };
  const adapter = new PostgresAdapter({ database: 'postgres' }, { poolFactory });

  const result = await adapter.runQuery('analytics', 'SELECT current_database() AS database');
  assert.equal(result.rows[0].database, 'analytics');
  await adapter.modifyColumn('analytics', 'events', 'label', {
    name: 'display_label',
    type: 'VARCHAR',
    length: '80',
    nullable: 'YES',
    default: '',
    defaultNull: 'on',
    extra: ''
  });

  assert.ok(pools.has('analytics'));
  assert.ok(statements.some((sql) => sql.includes('RENAME COLUMN "label" TO "display_label"')));
  assert.ok(statements.some((sql) => sql.includes('TYPE VARCHAR(80)')));
  assert.ok(statements.some((sql) => sql.includes('DROP NOT NULL')));
  assert.ok(statements.some((sql) => sql.includes('DROP DEFAULT')));
  assert.ok(statements.includes('BEGIN'));
  assert.ok(statements.includes('COMMIT'));
});
