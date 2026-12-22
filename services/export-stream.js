'use strict';

const { once } = require('node:events');
const { encodeCsvValue } = require('./csv-stream');
const { sanitizeDownloadFilename, setDownloadHeaders } = require('./downloads');

class ExportLimitError extends Error {
  constructor(message, code = 'EXPORT_LIMIT') {
    super(message);
    this.name = 'ExportLimitError';
    this.code = code;
  }
}

class ResponseWriter {
  constructor(res, options = {}) {
    this.res = res;
    this.maxBytes = Math.max(1, Number(options.maxBytes) || 100 * 1024 * 1024);
    this.bytes = 0;
    this.signal = options.signal;
  }

  async write(value, options = {}) {
    if (this.signal?.aborted || this.res.destroyed)
      throw new ExportLimitError('Export cancelled.', 'OPERATION_CANCELLED');
    const text = String(value);
    const bytes = Buffer.byteLength(text, 'utf8');
    if (!options.force && this.bytes + bytes > this.maxBytes) return false;
    this.bytes += bytes;
    if (!this.res.write(text)) await once(this.res, 'drain');
    return true;
  }
}

function exportLimits(options = {}) {
  return {
    maxRows: Math.max(1, Number(options.maxRows) || 100_000),
    maxBytes: Math.max(1, Number(options.maxBytes) || 100 * 1024 * 1024),
    batchSize: Math.max(1, Number(options.batchSize) || 500)
  };
}

function normalizeOptions(options, allowedFormats) {
  const format = String(options.format || '').toLowerCase();
  const scope = ['all', 'schema', 'data'].includes(options.scope) ? options.scope : 'all';
  if (!allowedFormats.includes(format))
    throw new ExportLimitError('Unsupported export format.', 'INVALID_EXPORT_FORMAT');
  return { format, scope, schemaOnly: scope === 'schema', dataOnly: scope === 'data' };
}

function jsonValue(value) {
  if (typeof value === 'bigint') return String(value);
  if (Buffer.isBuffer(value)) return { type: 'Buffer', base64: value.toString('base64') };
  if (value instanceof Date) return value.toISOString();
  return value;
}

function stringifyJson(value) {
  return JSON.stringify(value, (_key, item) => jsonValue(item));
}

function terminateStatement(value) {
  return `${String(value).trim().replace(/;+$/, '')};`;
}

async function writeRequired(writer, value, message = 'Export metadata exceeds the configured size limit.') {
  if (!(await writer.write(value))) throw new ExportLimitError(message, 'EXPORT_BYTE_LIMIT');
}

async function finishExport(res, writer, truncated, format) {
  if (truncated && format === 'sql') {
    await writer.write('\n-- Export truncated by configured row or byte limit.\n', { force: true });
  }
  if (typeof res.addTrailers === 'function') {
    res.addTrailers({ 'X-DB-Manager-Truncated': truncated ? 'true' : 'false' });
  }
  res.end();
}

async function streamTableExport({ adapter, db, table, options, res, signal }) {
  const normalized = normalizeOptions(options, ['sql', 'csv', 'json']);
  const limits = exportLimits(options);
  const filename = sanitizeDownloadFilename(
    `${db}_${table}`,
    normalized.format === 'sql' ? 'sql' : normalized.format
  );
  const contentType =
    normalized.format === 'csv'
      ? 'text/csv; charset=utf-8'
      : normalized.format === 'json'
        ? 'application/json; charset=utf-8'
        : 'text/sql; charset=utf-8';
  setDownloadHeaders(res, filename, contentType);
  const writer = new ResponseWriter(res, { maxBytes: limits.maxBytes, signal });
  const structure = await adapter.getTableStructure(db, table);
  const columns = structure.map((column) => column.Field);
  let rowsWritten = 0;
  let truncated = false;

  if (normalized.format === 'sql') {
    await writeRequired(writer, `-- Database: ${db}\n-- Table: ${table}\n\n`);
    if (!normalized.dataOnly) {
      const createSql = await adapter.getTableCreateSQL(db, table);
      await writeRequired(writer, `DROP TABLE IF EXISTS ${adapter.quoteIdentifier(table)};\n`);
      await writeRequired(writer, `${terminateStatement(createSql)}\n`);
    }
    if (!normalized.schemaOnly) {
      for await (const row of adapter.iterateTableRows(db, table, {
        batchSize: limits.batchSize,
        maxRows: limits.maxRows + 1,
        signal
      })) {
        if (rowsWritten >= limits.maxRows) {
          truncated = true;
          break;
        }
        const values = columns.map((column) => adapter.escapeValue(row[column]));
        const sql = `INSERT INTO ${adapter.quoteIdentifier(table)} (${columns
          .map((column) => adapter.quoteIdentifier(column))
          .join(', ')}) VALUES (${values.join(', ')});\n`;
        if (!(await writer.write(sql))) {
          truncated = true;
          break;
        }
        rowsWritten++;
      }
    }
  } else if (normalized.format === 'csv') {
    if (!(await writer.write(`${columns.map(encodeCsvValue).join(',')}\n`))) {
      throw new ExportLimitError('The CSV header exceeds the configured export size limit.');
    }
    if (!normalized.schemaOnly) {
      for await (const row of adapter.iterateTableRows(db, table, {
        batchSize: limits.batchSize,
        maxRows: limits.maxRows + 1,
        signal
      })) {
        if (rowsWritten >= limits.maxRows) {
          truncated = true;
          break;
        }
        if (!(await writer.write(`${columns.map((column) => encodeCsvValue(row[column])).join(',')}\n`))) {
          truncated = true;
          break;
        }
        rowsWritten++;
      }
    }
  } else if (normalized.schemaOnly) {
    await writeRequired(writer, stringifyJson({ table, columns: structure }));
  } else {
    await writer.write('[\n', { force: true });
    let first = true;
    for await (const row of adapter.iterateTableRows(db, table, {
      batchSize: limits.batchSize,
      maxRows: limits.maxRows + 1,
      signal
    })) {
      if (rowsWritten >= limits.maxRows) {
        truncated = true;
        break;
      }
      const chunk = `${first ? '' : ',\n'}  ${stringifyJson(row)}`;
      if (!(await writer.write(chunk))) {
        truncated = true;
        break;
      }
      first = false;
      rowsWritten++;
    }
    await writer.write('\n]\n', { force: true });
  }

  await finishExport(res, writer, truncated, normalized.format);
  return { rowsWritten, bytesWritten: writer.bytes, truncated, filename };
}

async function streamDatabaseExport({ adapter, db, options, res, signal }) {
  const normalized = normalizeOptions(options, ['sql', 'json']);
  const limits = exportLimits(options);
  const filename = sanitizeDownloadFilename(db, normalized.format);
  setDownloadHeaders(
    res,
    filename,
    normalized.format === 'json' ? 'application/json; charset=utf-8' : 'text/sql; charset=utf-8'
  );
  const writer = new ResponseWriter(res, { maxBytes: limits.maxBytes, signal });
  const tables = await adapter.getTables(db);
  let rowsWritten = 0;
  let truncated = false;

  if (normalized.format === 'sql') {
    await writeRequired(writer, `-- Database: ${db}\n-- Export: ${new Date().toISOString()}\n\n`);
    if (!normalized.dataOnly && adapter.dialect === 'mysql') {
      await writeRequired(writer, `CREATE DATABASE IF NOT EXISTS ${adapter.quoteIdentifier(db)};\n`);
      await writeRequired(writer, `USE ${adapter.quoteIdentifier(db)};\n\n`);
    }
    for (const table of tables) {
      if (!normalized.dataOnly) {
        const createSql = await adapter.getTableCreateSQL(db, table);
        await writeRequired(writer, `DROP TABLE IF EXISTS ${adapter.quoteIdentifier(table)};\n`);
        await writeRequired(writer, `${terminateStatement(createSql)}\n`);
      }
      if (!normalized.schemaOnly && rowsWritten < limits.maxRows) {
        const structure = await adapter.getTableStructure(db, table);
        const columns = structure.map((column) => column.Field);
        for await (const row of adapter.iterateTableRows(db, table, {
          batchSize: limits.batchSize,
          maxRows: limits.maxRows - rowsWritten + 1,
          signal
        })) {
          if (rowsWritten >= limits.maxRows) {
            truncated = true;
            break;
          }
          const values = columns.map((column) => adapter.escapeValue(row[column]));
          const chunk = `INSERT INTO ${adapter.quoteIdentifier(table)} (${columns
            .map((column) => adapter.quoteIdentifier(column))
            .join(', ')}) VALUES (${values.join(', ')});\n`;
          if (!(await writer.write(chunk))) {
            truncated = true;
            break;
          }
          rowsWritten++;
        }
      }
      await writer.write('\n', { force: true });
      if (truncated) break;
    }
  } else {
    await writer.write('{\n', { force: true });
    let firstTable = true;
    for (const table of tables) {
      const prefix = `${firstTable ? '' : ',\n'}  ${stringifyJson(table)}: `;
      if (normalized.schemaOnly) {
        const columns = await adapter.getTableStructure(db, table);
        if (!(await writer.write(`${prefix}${stringifyJson({ columns })}`))) {
          truncated = true;
          break;
        }
      } else {
        if (!(await writer.write(`${prefix}[`))) {
          truncated = true;
          break;
        }
        let firstRow = true;
        for await (const row of adapter.iterateTableRows(db, table, {
          batchSize: limits.batchSize,
          maxRows: Math.max(1, limits.maxRows - rowsWritten + 1),
          signal
        })) {
          if (rowsWritten >= limits.maxRows) {
            truncated = true;
            break;
          }
          const chunk = `${firstRow ? '' : ','}\n    ${stringifyJson(row)}`;
          if (!(await writer.write(chunk))) {
            truncated = true;
            break;
          }
          firstRow = false;
          rowsWritten++;
        }
        await writer.write(`${firstRow ? '' : '\n  '}]`, { force: true });
      }
      firstTable = false;
      if (truncated) break;
    }
    if (truncated) {
      await writer.write(`${firstTable ? '' : ',\n'}  "_db_manager": {"truncated":true}`, { force: true });
    }
    await writer.write('\n}\n', { force: true });
  }

  await finishExport(res, writer, truncated, normalized.format);
  return { rowsWritten, bytesWritten: writer.bytes, truncated, filename };
}

async function streamQueryResult({ adapter, result, tableName, format, res, maxBytes, signal }) {
  const normalized = normalizeOptions({ format, scope: 'data' }, ['sql', 'csv', 'json']);
  const filename = sanitizeDownloadFilename(`${tableName || 'query'}_results`, normalized.format);
  const contentType =
    normalized.format === 'json'
      ? 'application/json; charset=utf-8'
      : normalized.format === 'csv'
        ? 'text/csv; charset=utf-8'
        : 'text/sql; charset=utf-8';
  setDownloadHeaders(res, filename, contentType);
  const writer = new ResponseWriter(res, { maxBytes, signal });
  const columns = result.columns || [];
  const maxRows = Math.max(1, Number(result.maxRows) || 10_000);
  let rowsWritten = 0;
  let truncated = Boolean(result.truncated);

  if (normalized.format === 'csv') {
    await writeRequired(writer, `${columns.map(encodeCsvValue).join(',')}\n`);
  }
  if (normalized.format === 'json') await writer.write('[\n', { force: true });

  for await (const row of result.rows || []) {
    if (rowsWritten >= maxRows) {
      truncated = true;
      break;
    }
    let chunk;
    if (normalized.format === 'csv') {
      chunk = `${columns.map((column) => encodeCsvValue(row[column])).join(',')}\n`;
    } else if (normalized.format === 'json') {
      chunk = `${rowsWritten === 0 ? '' : ',\n'}  ${stringifyJson(row)}`;
    } else {
      const values = columns.map((column) => adapter.escapeValue(row[column]));
      chunk = `INSERT INTO ${adapter.quoteIdentifier(tableName || 'table_name')} (${columns
        .map((column) => adapter.quoteIdentifier(column))
        .join(', ')}) VALUES (${values.join(', ')});\n`;
    }
    if (!(await writer.write(chunk))) {
      truncated = true;
      break;
    }
    rowsWritten++;
  }
  if (normalized.format === 'json') await writer.write('\n]\n', { force: true });
  await finishExport(res, writer, truncated, normalized.format);
  return { rowsWritten, bytesWritten: writer.bytes, truncated, filename };
}

module.exports = {
  ExportLimitError,
  sanitizeDownloadFilename,
  streamDatabaseExport,
  streamQueryResult,
  streamTableExport
};
