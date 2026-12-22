'use strict';

const { StringDecoder } = require('node:string_decoder');

class CsvParseError extends Error {
  constructor(message, code = 'INVALID_CSV_IMPORT') {
    super(message);
    this.name = 'CsvParseError';
    this.code = code;
  }
}

function normalizeDelimiter(value) {
  const delimiter = value === '\\t' ? '\t' : value;
  if (![',', ';', '\t', '|'].includes(delimiter)) {
    throw new CsvParseError('Unsupported CSV delimiter.');
  }
  return delimiter;
}

async function* parseCsvStream(readable, options = {}) {
  const delimiter = normalizeDelimiter(options.delimiter || ',');
  const maxRows = Math.max(1, Number(options.maxRows) || 100_000);
  const maxFieldBytes = Math.max(1, Number(options.maxFieldBytes) || 1024 * 1024);
  const decoder = new StringDecoder('utf8');

  let row = [];
  let field = '';
  let inQuotes = false;
  let pendingQuote = false;
  let skipLf = false;
  let rowCount = 0;

  const append = (value) => {
    field += value;
    if (Buffer.byteLength(field, 'utf8') > maxFieldBytes) {
      throw new CsvParseError(
        `A CSV field exceeded the ${maxFieldBytes}-byte import limit.`,
        'CSV_FIELD_TOO_LARGE'
      );
    }
  };

  const finishField = () => {
    row.push(field);
    field = '';
  };

  const finishRow = () => {
    finishField();
    const completed = row;
    row = [];
    if (completed.length === 1 && completed[0] === '') return null;
    rowCount++;
    if (rowCount > maxRows) {
      throw new CsvParseError(`The CSV import exceeded the ${maxRows}-row limit.`, 'CSV_ROW_LIMIT');
    }
    return completed;
  };

  const processText = function* (text) {
    for (let index = 0; index < text.length; index++) {
      if (options.signal?.aborted) throw new CsvParseError('Import cancelled.', 'OPERATION_CANCELLED');
      const char = text[index];

      if (pendingQuote) {
        pendingQuote = false;
        if (char === '"') {
          append('"');
          continue;
        }
        inQuotes = false;
      }

      if (inQuotes) {
        if (char === '"') pendingQuote = true;
        else append(char);
        continue;
      }

      if (skipLf) {
        skipLf = false;
        if (char === '\n') continue;
      }

      if (char === '"' && field.length === 0) {
        inQuotes = true;
      } else if (char === delimiter) {
        finishField();
      } else if (char === '\r' || char === '\n') {
        if (char === '\r') skipLf = true;
        const completed = finishRow();
        if (completed) yield completed;
      } else {
        append(char);
      }
    }
  };

  for await (const chunk of readable) {
    yield* processText(decoder.write(chunk));
  }
  yield* processText(decoder.end());

  if (pendingQuote) {
    pendingQuote = false;
    inQuotes = false;
  }
  if (inQuotes) throw new CsvParseError('The CSV file ended inside a quoted field.');
  if (field.length > 0 || row.length > 0) {
    const completed = finishRow();
    if (completed) yield completed;
  }
}

function encodeCsvValue(value) {
  if (value === null || value === undefined) return '';
  const text = Buffer.isBuffer(value)
    ? value.toString('base64')
    : typeof value === 'object'
      ? JSON.stringify(value)
      : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

module.exports = { CsvParseError, encodeCsvValue, normalizeDelimiter, parseCsvStream };
