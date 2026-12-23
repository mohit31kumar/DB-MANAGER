'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const multer = require('multer');
const { runCsvImport, runSqlImport } = require('../../services/import-runner');

function createImportController({ config }) {
  const uploadDirectory = path.join(os.tmpdir(), 'db-manager-uploads');
  const uploadLimitBytes = config.uploadLimitBytes || 50 * 1024 * 1024;

  const upload = multer({
    storage: multer.diskStorage({
      destination(_req, _file, callback) {
        fs.mkdir(uploadDirectory, { recursive: true }, (error) => callback(error, uploadDirectory));
      },
      filename(_req, file, callback) {
        callback(null, `${crypto.randomUUID()}${path.extname(file.originalname).toLowerCase()}`);
      }
    }),
    limits: { fileSize: uploadLimitBytes, files: 1 },
    fileFilter(_req, file, callback) {
      const extension = path.extname(file.originalname).toLowerCase();
      const accepted = extension === '.sql' || extension === '.csv';
      callback(accepted ? null : new Error('Only .sql and .csv files are allowed.'), accepted);
    }
  });
  const operationProgress = new Map();

  function progressKey(userId, operationId) {
    return `${userId}:${operationId}`;
  }

  function createProgressTracker(req, kind) {
    const operationId = req.get('x-operation-id');
    if (!operationId || !/^[a-f0-9-]{36}$/i.test(operationId)) return () => {};
    const key = progressKey(req.session.user.id, operationId);
    const update = (values) => {
      operationProgress.set(key, { kind, updatedAt: Date.now(), ...values });
    };
    update({ stage: 'processing', processed: 0, succeeded: 0, failed: 0 });
    const timer = setTimeout(() => operationProgress.delete(key), 5 * 60 * 1000);
    timer.unref?.();
    return update;
  }

  function importLimits(req) {
    const configured = req.app.locals.operationLimits || {};
    return {
      maxRows: configured.importMaxRows || 100_000,
      maxStatements: configured.importMaxStatements || 10_000,
      statementMaxBytes: configured.importStatementMaxBytes || 2 * 1024 * 1024,
      statementTimeoutMs: configured.importStatementTimeoutMs || 30_000,
      fieldMaxBytes: configured.csvFieldMaxBytes || 1024 * 1024
    };
  }

  function operationController(req, res) {
    const controller = new AbortController();
    req.once('aborted', () => controller.abort());
    res.once('close', () => {
      if (!res.writableEnded) controller.abort();
    });
    return controller;
  }

  async function removeUpload(file) {
    if (file?.path) await fs.promises.unlink(file.path).catch(() => {});
  }

  async function renderImport(req, res, values = {}, status = 200) {
    const databases = await req.adapter.getDatabases().catch(() => []);
    return res.status(status).render('import', {
      user: req.session.user,
      databases,
      error: values.error || null,
      success: values.success || null,
      dbType: req.connConfig ? req.connConfig.db_type : null
    });
  }

  const show = async (req, res) => {
    try {
      return await renderImport(req, res);
    } catch (error) {
      return res.status(500).render('import', {
        user: req.session.user,
        databases: [],
        error: error.message,
        success: null,
        dbType: req.connConfig ? req.connConfig.db_type : null
      });
    }
  };

  const progress = (req, res) => {
    if (!/^[a-f0-9-]{36}$/i.test(req.params.operationId)) {
      return res.status(400).json({ error: 'Invalid operation identifier.' });
    }
    const progress = operationProgress.get(progressKey(req.session.user.id, req.params.operationId));
    return res.json(progress || { stage: 'waiting', processed: 0, succeeded: 0, failed: 0 });
  };

  const importSql = async (req, res) => {
    let reportProgress = () => {};
    try {
      if (!req.file) return await renderImport(req, res, { error: 'No SQL file uploaded.' }, 400);
      const controller = operationController(req, res);
      reportProgress = createProgressTracker(req, 'sql');
      const result = await runSqlImport({
        adapter: req.adapter,
        database: req.body.database || null,
        filePath: req.file.path,
        policy: req.body.policy,
        disableForeignKeys:
          req.body.disableFK === '1' && req.connConfig && req.connConfig.db_type === 'mysql',
        limits: importLimits(req),
        signal: controller.signal,
        onProgress: reportProgress
      });
      reportProgress({ stage: 'complete', ...result });
      const summary = `${result.succeeded} of ${result.processed} SQL statement(s) executed.`;
      if (result.failed > 0) {
        const details = result.errors
          .slice(0, 3)
          .map((item) => `Statement ${item.statement}: ${item.error}`)
          .join(' ');
        return await renderImport(req, res, { error: `${summary} ${details}` }, 400);
      }
      return await renderImport(req, res, { success: summary });
    } catch (error) {
      reportProgress({ stage: 'failed', error: error.message });
      if (res.destroyed) return;
      return await renderImport(req, res, { error: error.message }, 400);
    } finally {
      await removeUpload(req.file);
    }
  };

  const importCsv = async (req, res) => {
    let reportProgress = () => {};
    try {
      if (!req.file) return await renderImport(req, res, { error: 'No CSV file uploaded.' }, 400);
      const database = req.body.database;
      const table = req.body.table;
      if (!database || !table) {
        return await renderImport(req, res, { error: 'Database and table are required.' }, 400);
      }
      const controller = operationController(req, res);
      reportProgress = createProgressTracker(req, 'csv');
      const result = await runCsvImport({
        adapter: req.adapter,
        database,
        table,
        filePath: req.file.path,
        delimiter: req.body.delimiter || ',',
        policy: req.body.policy,
        disableForeignKeys:
          req.body.disableFK === '1' && req.connConfig && req.connConfig.db_type === 'mysql',
        limits: importLimits(req),
        signal: controller.signal,
        onProgress: reportProgress
      });
      reportProgress({ stage: 'complete', ...result });
      const summary = `${result.succeeded} of ${result.processed} CSV record(s) inserted into ${table}.`;
      if (result.failed > 0) {
        const details = result.errors
          .slice(0, 3)
          .map((item) => `Record ${item.record}: ${item.error}`)
          .join(' ');
        return await renderImport(req, res, { error: `${summary} ${details}` }, 400);
      }
      return await renderImport(req, res, { success: summary });
    } catch (error) {
      reportProgress({ stage: 'failed', error: error.message });
      if (res.destroyed) return;
      return await renderImport(req, res, { error: error.message }, 400);
    } finally {
      await removeUpload(req.file);
    }
  };

  const uploadError = async (error, req, res, _next) => {
    await removeUpload(req.file);
    const message =
      error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE'
        ? `Upload exceeds the ${uploadLimitBytes}-byte limit.`
        : error.message;
    return renderImport(req, res, { error: message }, 400);
  };

  return { show, progress, importSql, importCsv, uploadError, upload };
}

module.exports = { createImportController };
