'use strict';

const { streamDatabaseExport } = require('../../services/export-stream');

function createDatabaseController() {
  const show = async (req, res) => {
    const dbName = req.params.name;
    try {
      const tables = await req.adapter.getTables(dbName);
      res.render('database', {
        dbName,
        tables,
        user: req.session.user,
        dbType: req.connConfig ? req.connConfig.db_type : null
      });
    } catch (err) {
      req.app.locals.logger.reportError('database_operation_failed', err, { requestId: req.requestId });
      res.render('database', {
        dbName,
        tables: [],
        user: req.session.user,
        error: err.message,
        dbType: req.connConfig ? req.connConfig.db_type : null
      });
    }
  };

  const create = async (req, res) => {
    const { name, collation } = req.body;
    if (!name || !name.trim()) return res.redirect('/');
    try {
      await req.adapter.createDatabase(name.trim(), collation || undefined);
      res.redirect('/database/' + encodeURIComponent(name.trim()));
    } catch (err) {
      req.app.locals.logger.reportError('database_operation_failed', err, { requestId: req.requestId });
      res.redirect('/?error=' + encodeURIComponent(err.message));
    }
  };

  const drop = async (req, res) => {
    const dbName = req.params.name;
    try {
      await req.adapter.dropDatabase(dbName);
      res.redirect('/');
    } catch (err) {
      req.app.locals.logger.reportError('database_operation_failed', err, { requestId: req.requestId });
      res.redirect('/?error=' + encodeURIComponent(err.message));
    }
  };

  const exportDatabase = async (req, res) => {
    const dbName = req.params.name;
    const { format, scope } = req.body;
    try {
      const limits = req.app.locals.operationLimits || {};
      const controller = new AbortController();
      res.once('close', () => {
        if (!res.writableEnded) controller.abort();
      });
      return await streamDatabaseExport({
        adapter: req.adapter,
        db: dbName,
        options: {
          format,
          scope,
          maxRows: limits.exportMaxRows,
          maxBytes: limits.exportMaxBytes,
          batchSize: limits.exportBatchRows
        },
        res,
        signal: controller.signal
      });
    } catch (err) {
      req.app.locals.logger.reportError('database_operation_failed', err, { requestId: req.requestId });
      if (res.headersSent) {
        res.destroy(err);
        return;
      }
      res.redirect(`/database/${dbName}?error=` + encodeURIComponent(err.message));
    }
  };

  return { show, create, drop, exportDatabase };
}

module.exports = { createDatabaseController };
