'use strict';

const assert = require('node:assert/strict');
const { Readable } = require('node:stream');
const test = require('node:test');
const { CsvParseError, encodeCsvValue, parseCsvStream } = require('../services/csv-stream');

async function collect(chunks, options = {}) {
  const rows = [];
  for await (const row of parseCsvStream(Readable.from(chunks), options)) rows.push(row);
  return rows;
}

test('CSV parser handles escaped quotes, delimiters, CRLF, and multiline fields across chunks', async () => {
  const rows = await collect([
    'id,name,notes\r\n1,"Ada, ',
    'Lovelace","line one\nline ',
    'two"\r\n2,"A ""quoted"" name",done\r\n'
  ]);

  assert.deepEqual(rows, [
    ['id', 'name', 'notes'],
    ['1', 'Ada, Lovelace', 'line one\nline two'],
    ['2', 'A "quoted" name', 'done']
  ]);
  assert.equal(encodeCsvValue('a,"b"'), '"a,""b"""');
});

test('CSV parser validates delimiters, quoted fields, row limits, and field limits', async () => {
  await assert.rejects(() => collect(['a,b\n'], { delimiter: ':' }), CsvParseError);
  await assert.rejects(() => collect(['a,"unfinished']), CsvParseError);
  await assert.rejects(
    () => collect(['a\n1\n2\n'], { maxRows: 2 }),
    (error) => error.code === 'CSV_ROW_LIMIT'
  );
  await assert.rejects(
    () => collect(['header\nvalue-too-long\n'], { maxFieldBytes: 5 }),
    (error) => error.code === 'CSV_FIELD_TOO_LARGE'
  );
});
