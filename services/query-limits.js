'use strict';

const { splitSqlText } = require('./sql-stream-parser');

class QueryLimitError extends Error {
  constructor(message, code = 'QUERY_LIMIT') {
    super(message);
    this.name = 'QueryLimitError';
    this.code = code;
  }
}

function leadingKeyword(sql) {
  const withoutComments = sql
    .replace(/^\s*(?:--|#).*$/gm, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .trim();
  return withoutComments.match(/^([A-Za-z]+)/)?.[1]?.toUpperCase() || '';
}

async function prepareBoundedQuery(sql, options = {}) {
  const dialect = options.dialect === 'postgres' ? 'postgres' : 'mysql';
  const maxRows = Math.max(1, Number(options.maxRows) || 500);
  const statements = await splitSqlText(sql, {
    dialect,
    maxStatements: 2,
    maxStatementBytes: options.maxStatementBytes || 100 * 1024
  });
  if (statements.length !== 1) {
    throw new QueryLimitError('Execute exactly one SQL statement at a time.', 'QUERY_STATEMENT_COUNT');
  }

  const statement = statements[0];
  const keyword = leadingKeyword(statement);
  if (!['SELECT', 'WITH'].includes(keyword)) {
    return { sql: statement, statement, maxRows, bounded: false };
  }

  return {
    sql: `SELECT * FROM (${statement}) AS db_manager_bounded_query LIMIT ${maxRows + 1}`,
    statement,
    maxRows,
    bounded: true
  };
}

function constrainQueryResult(result, prepared) {
  if (!prepared.bounded || !Array.isArray(result.rows)) {
    return { ...result, truncated: false };
  }
  const truncated = result.rows.length > prepared.maxRows;
  const rows = truncated ? result.rows.slice(0, prepared.maxRows) : result.rows;
  return { ...result, rows, affectedRows: rows.length, truncated };
}

module.exports = { QueryLimitError, constrainQueryResult, leadingKeyword, prepareBoundedQuery };
