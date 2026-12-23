'use strict';

const { constrainQueryResult, prepareBoundedQuery } = require('../../services/query-limits');

async function executeQuery({ adapter, database, sqlQuery, disableFK, limits = {} }) {
  const prepared = await prepareBoundedQuery(sqlQuery, {
    dialect: adapter.dialect,
    maxRows: limits.queryMaxRows || 500
  });
  const startTime = Date.now();
  let rawResult;
  if (disableFK && adapter.dialect === 'mysql') {
    rawResult = await adapter.withConnection(database || null, async (client) => {
      await client.query('SET FOREIGN_KEY_CHECKS = 0');
      try {
        return await adapter.runQueryOnConnection(client, prepared.sql, [], {
          timeoutMs: limits.queryTimeoutMs || 30_000
        });
      } finally {
        await client.query('SET FOREIGN_KEY_CHECKS = 1').catch(() => {});
      }
    });
  } else {
    rawResult = await adapter.runQuery(database || null, prepared.sql, [], {
      timeoutMs: limits.queryTimeoutMs || 30_000
    });
  }
  const result = constrainQueryResult(rawResult, prepared);
  const elapsed = Date.now() - startTime;

  return {
    columns: result.columns,
    rows: result.rows,
    affectedRows: result.affectedRows,
    elapsed,
    truncated: result.truncated,
    message:
      result.message ||
      `Query OK. ${result.affectedRows} row(s) affected.${result.truncated ? ' Result limited by server policy.' : ''}`
  };
}

module.exports = { executeQuery };
