'use strict';

const assert = require('node:assert/strict');
const { PassThrough } = require('node:stream');
const test = require('node:test');
const {
  sanitizeDownloadFilename,
  streamQueryResult,
  streamTableExport
} = require('../services/export-stream');

function responseStream() {
  const stream = new PassThrough();
  stream.headers = {};
  stream.trailers = {};
  stream.setHeader = (name, value) => {
    stream.headers[name.toLowerCase()] = value;
  };
  stream.addTrailers = (values) => {
    stream.trailers = values;
  };
  return stream;
}

test('table JSON export streams rows, preserves types, and stops at the row limit', async () => {
  const response = responseStream();
  let output = '';
  response.on('data', (chunk) => {
    output += chunk.toString();
  });
  const adapter = {
    dialect: 'postgres',
    quoteIdentifier: (value) => `"${value}"`,
    escapeValue: (value) => `'${value}'`,
    getTableStructure: async () => [{ Field: 'id' }, { Field: 'value' }],
    getTableCreateSQL: async () => 'CREATE TABLE "events" ("id" bigint)',
    async *iterateTableRows() {
      yield { id: 1n, value: Buffer.from('ok') };
      yield { id: 2n, value: 'second' };
      yield { id: 3n, value: 'third' };
    }
  };

  const result = await streamTableExport({
    adapter,
    db: 'analytics',
    table: 'events',
    options: { format: 'json', scope: 'data', maxRows: 2, maxBytes: 10_000, batchSize: 1 },
    res: response
  });

  assert.equal(result.rowsWritten, 2);
  assert.equal(result.truncated, true);
  assert.deepEqual(JSON.parse(output), [
    { id: '1', value: { type: 'Buffer', data: [111, 107] } },
    { id: '2', value: 'second' }
  ]);
  assert.equal(response.trailers['X-DB-Manager-Truncated'], 'true');
});

test('download filenames cannot inject headers or paths', () => {
  assert.equal(sanitizeDownloadFilename('../../users\r\nX-Evil: yes', 'CSV'), 'users_X-Evil_yes.csv');
});

test('query export consumes an async row source only through the configured limit', async () => {
  const response = responseStream();
  let output = '';
  let generated = 0;
  response.on('data', (chunk) => {
    output += chunk.toString();
  });
  async function* rows() {
    for (let id = 1; id <= 100; id++) {
      generated++;
      yield { id };
    }
  }

  const result = await streamQueryResult({
    adapter: {
      quoteIdentifier: (value) => `\`${value}\``,
      escapeValue: (value) => String(value)
    },
    result: { columns: ['id'], rows: rows(), maxRows: 2 },
    tableName: 'events',
    format: 'json',
    res: response,
    maxBytes: 10_000
  });

  assert.deepEqual(JSON.parse(output), [{ id: 1 }, { id: 2 }]);
  assert.equal(generated, 3);
  assert.equal(result.truncated, true);
});
