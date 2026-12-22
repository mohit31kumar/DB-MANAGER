'use strict';

const fs = require('node:fs');
const { parseCsvStream } = require('./csv-stream');
const { splitSqlStream } = require('./sql-stream-parser');

class ImportExecutionError extends Error {
  constructor(message, details = {}) {
    super(message);
    this.name = 'ImportExecutionError';
    this.code = details.code || 'IMPORT_EXECUTION_FAILED';
    this.statement = details.statement;
    this.record = details.record;
    this.cause = details.cause;
  }
}

function normalizePolicy(value) {
  if (!value || value === 'atomic') return 'atomic';
  if (value === 'continue') return 'continue';
  throw new ImportExecutionError('Unsupported import transaction policy.', {
    code: 'INVALID_IMPORT_POLICY'
  });
}

function publicDatabaseError(error) {
  if (error?.code === 'PROTOCOL_SEQUENCE_TIMEOUT' || error?.code === '57014') {
    return 'Statement execution timed out.';
  }
  return String(error?.message || 'Database statement failed.').slice(0, 300);
}

async function configurePostgresTimeout(adapter, client, policy, timeoutMs) {
  if (adapter.dialect !== 'postgres') return false;
  const timeout = Math.max(1, Number(timeoutMs) || 30_000);
  const local = policy === 'atomic' ? 'LOCAL ' : '';
  await client.query(`SET ${local}statement_timeout = '${timeout}ms'`);
  return policy !== 'atomic';
}

async function runPinnedImport({ adapter, database, policy, disableForeignKeys, timeoutMs, work }) {
  const runner =
    policy === 'atomic' ? adapter.withTransaction.bind(adapter) : adapter.withConnection.bind(adapter);
  return runner(database, async (client) => {
    let resetPostgresTimeout = false;
    if (disableForeignKeys && adapter.dialect === 'mysql') {
      await client.query('SET FOREIGN_KEY_CHECKS = 0');
    }
    try {
      resetPostgresTimeout = await configurePostgresTimeout(adapter, client, policy, timeoutMs);
      return await work(client);
    } finally {
      if (disableForeignKeys && adapter.dialect === 'mysql') {
        await client.query('SET FOREIGN_KEY_CHECKS = 1').catch(() => {});
      }
      if (resetPostgresTimeout) {
        await client.query('SET statement_timeout = DEFAULT').catch(() => {});
      }
    }
  });
}

async function runSqlImport(options) {
  const policy = normalizePolicy(options.policy);
  const limits = options.limits || {};
  const errors = [];
  let processed = 0;
  let succeeded = 0;

  await runPinnedImport({
    adapter: options.adapter,
    database: options.database,
    policy,
    disableForeignKeys: options.disableForeignKeys,
    timeoutMs: limits.statementTimeoutMs,
    work: async (client) => {
      const input = fs.createReadStream(options.filePath);
      for await (const statement of splitSqlStream(input, {
        dialect: options.adapter.dialect,
        maxStatementBytes: limits.statementMaxBytes,
        maxStatements: limits.maxStatements,
        signal: options.signal
      })) {
        processed++;
        try {
          await options.adapter.executeStatement(client, statement, [], {
            timeoutMs: limits.statementTimeoutMs
          });
          succeeded++;
        } catch (error) {
          const detail = {
            statement: processed,
            preview: statement.slice(0, 120),
            error: publicDatabaseError(error)
          };
          if (policy === 'atomic') {
            throw new ImportExecutionError(`SQL statement ${processed} failed: ${detail.error}`, {
              statement: processed,
              cause: error
            });
          }
          if (errors.length < 20) errors.push(detail);
        }
        if (processed === 1 || processed % 100 === 0) {
          options.onProgress?.({ kind: 'sql', processed, succeeded, failed: processed - succeeded });
        }
      }
    }
  });

  return { policy, processed, succeeded, failed: processed - succeeded, errors };
}

function validateHeaders(values) {
  const headers = values.map((value, index) => {
    const normalized = String(value)
      .replace(/^\uFEFF/, '')
      .trim();
    if (!normalized) throw new ImportExecutionError(`CSV header ${index + 1} is empty.`);
    return normalized;
  });
  if (headers.length > 500) throw new ImportExecutionError('CSV files may contain at most 500 columns.');
  if (new Set(headers).size !== headers.length) {
    throw new ImportExecutionError('CSV headers must be unique.');
  }
  return headers;
}

async function runCsvImport(options) {
  const policy = normalizePolicy(options.policy);
  const limits = options.limits || {};
  const errors = [];
  let processed = 0;
  let succeeded = 0;
  let headers = null;

  await runPinnedImport({
    adapter: options.adapter,
    database: options.database,
    policy,
    disableForeignKeys: options.disableForeignKeys,
    timeoutMs: limits.statementTimeoutMs,
    work: async (client) => {
      const input = fs.createReadStream(options.filePath);
      for await (const record of parseCsvStream(input, {
        delimiter: options.delimiter,
        maxRows: (limits.maxRows || 100_000) + 1,
        maxFieldBytes: limits.fieldMaxBytes,
        signal: options.signal
      })) {
        if (!headers) {
          headers = validateHeaders(record);
          continue;
        }
        processed++;
        try {
          if (record.length > headers.length) {
            throw new ImportExecutionError(
              `CSV record ${processed + 1} has ${record.length} values for ${headers.length} columns.`
            );
          }
          const values = {};
          headers.forEach((header, index) => {
            values[header] = index < record.length ? record[index] : null;
          });
          await options.adapter.insertRow(options.database, options.table, values, client);
          succeeded++;
        } catch (error) {
          const detail = { record: processed + 1, error: publicDatabaseError(error) };
          if (policy === 'atomic') {
            throw new ImportExecutionError(`CSV record ${detail.record} failed: ${detail.error}`, {
              record: detail.record,
              cause: error
            });
          }
          if (errors.length < 20) errors.push(detail);
        }
        if (processed === 1 || processed % 100 === 0) {
          options.onProgress?.({ kind: 'csv', processed, succeeded, failed: processed - succeeded });
        }
      }
    }
  });

  if (!headers) throw new ImportExecutionError('CSV file is empty.');
  if (processed === 0) throw new ImportExecutionError('CSV must contain at least one data record.');
  return { policy, processed, succeeded, failed: processed - succeeded, errors };
}

module.exports = { ImportExecutionError, normalizePolicy, runCsvImport, runSqlImport };
