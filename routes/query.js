const express = require('express');
const router = express.Router();
const { format } = require('sql-formatter');
const { streamQueryResult } = require('../services/export-stream');
const { constrainQueryResult, prepareBoundedQuery } = require('../services/query-limits');

router.use((req, res, next) => {
  if (!req.adapter) return res.redirect('/');
  next();
});

router.get('/', async (req, res) => {
  try {
    const databases = await req.adapter.getDatabases();
    res.render('query', {
      user: req.session.user,
      databases,
      query: '',
      results: null,
      error: null,
      dbType: req.connConfig ? req.connConfig.db_type : null
    });
  } catch (err) {
    res.render('query', {
      user: req.session.user,
      databases: [],
      query: '',
      results: null,
      error: err.message,
      dbType: req.connConfig ? req.connConfig.db_type : null
    });
  }
});

router.post('/execute', async (req, res) => {
  const { query: sqlQuery, database } = req.body;
  if (!sqlQuery || !sqlQuery.trim()) {
    return res.json({ error: 'Query cannot be empty.', results: null });
  }

  try {
    const limits = req.app.locals.operationLimits || {};
    const prepared = await prepareBoundedQuery(sqlQuery, {
      dialect: req.adapter.dialect,
      maxRows: limits.queryMaxRows || 500
    });
    const startTime = Date.now();
    let rawResult;
    if (req.body.disableFK && req.adapter.dialect === 'mysql') {
      rawResult = await req.adapter.withConnection(database || null, async (client) => {
        await client.query('SET FOREIGN_KEY_CHECKS = 0');
        try {
          return await req.adapter.runQueryOnConnection(client, prepared.sql, [], {
            timeoutMs: limits.queryTimeoutMs || 30_000
          });
        } finally {
          await client.query('SET FOREIGN_KEY_CHECKS = 1').catch(() => {});
        }
      });
    } else {
      rawResult = await req.adapter.runQuery(database || null, prepared.sql, [], {
        timeoutMs: limits.queryTimeoutMs || 30_000
      });
    }
    const result = constrainQueryResult(rawResult, prepared);
    const elapsed = Date.now() - startTime;

    res.json({
      results: {
        columns: result.columns,
        rows: result.rows,
        affectedRows: result.affectedRows,
        elapsed,
        truncated: result.truncated,
        message:
          result.message ||
          `Query OK. ${result.affectedRows} row(s) affected.${result.truncated ? ' Result limited by server policy.' : ''}`
      },
      error: null
    });
  } catch (err) {
    res.json({ error: err.message, results: null });
  }
});

router.post('/format', (req, res) => {
  const { query: sqlQuery } = req.body;
  try {
    const language = req.connConfig && req.connConfig.db_type === 'postgres' ? 'postgresql' : 'mysql';
    const formatted = format(sqlQuery, { language, keywordCase: 'upper' });
    res.json({ formatted });
  } catch (err) {
    res.json({ error: err.message });
  }
});

router.post('/export', async (req, res) => {
  const { query: sqlQuery, database, format: exportFormat } = req.body;
  if (!sqlQuery) return res.status(400).send('No query provided.');

  try {
    const limits = req.app.locals.operationLimits || {};
    const maxRows = limits.queryExportMaxRows || 10_000;
    const prepared = await prepareBoundedQuery(sqlQuery, {
      dialect: req.adapter.dialect,
      maxRows
    });
    if (!prepared.bounded) {
      return res.status(400).send('Only SELECT or WITH queries can be exported.');
    }
    const controller = new AbortController();
    res.once('close', () => {
      if (!res.writableEnded) controller.abort();
    });
    const iterator = req.adapter.iterateQueryRows(database || null, prepared.statement, {
      batchSize: limits.exportBatchRows || 500,
      maxRows: maxRows + 1,
      timeoutMs: limits.queryTimeoutMs || 30_000,
      signal: controller.signal
    });
    const first = await iterator.next();
    if (first.done) {
      return res.status(404).send('No data to export.');
    }

    async function* rows() {
      yield first.value;
      yield* iterator;
    }

    const matchedTable = sqlQuery.match(/\b(?:FROM|INTO|UPDATE)\s+["`]?([a-zA-Z0-9_.-]+)/i)?.[1] || 'query';
    const tableName = matchedTable.split('.').pop();
    return await streamQueryResult({
      adapter: req.adapter,
      result: {
        columns: Object.keys(first.value),
        rows: rows(),
        maxRows,
        truncated: false
      },
      tableName,
      format: exportFormat,
      res,
      maxBytes: limits.exportMaxBytes || 100 * 1024 * 1024,
      signal: controller.signal
    });
  } catch (err) {
    if (res.headersSent) {
      res.destroy(err);
      return;
    }
    res.status(500).send(err.message);
  }
});

module.exports = router;
