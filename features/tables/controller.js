'use strict';

const { decodeRowKey } = require('../../db/row-key');
const { buildValuesFromBody, browseTable } = require('./service');
const { normalizePagination } = require('../../db/validation');
const { streamTableExport } = require('../../services/export-stream');

function createTableController() {
  const structure = async (req, res) => {
    const { db, table } = req.params;
    try {
      const columns = await req.adapter.getTableStructure(db, table);
      const indexes = await req.adapter.getTableIndexes(db, table);
      const createSQL = await req.adapter.getTableCreateSQL(db, table);
      res.render('table/structure', {
        db,
        table,
        columns,
        indexes,
        createSQL,
        user: req.session.user,
        dbType: req.connConfig ? req.connConfig.db_type : null
      });
    } catch (err) {
      req.app.locals.logger.reportError('database_operation_failed', err, { requestId: req.requestId });
      res.render('table/structure', {
        db,
        table,
        columns: [],
        indexes: [],
        createSQL: '',
        user: req.session.user,
        error: err.message,
        dbType: req.connConfig ? req.connConfig.db_type : null
      });
    }
  };

  const browse = async (req, res) => {
    const { db, table } = req.params;
    const { page, perPage } = normalizePagination(req.query.page, req.query.perPage);
    const sortCol = req.query.sort || null;
    const sortDir = req.query.dir === 'DESC' ? 'DESC' : 'ASC';

    try {
      const { rows, columns, totalRows, totalPages, primaryKeys, rowKeys } = await browseTable(
        req.adapter,
        db,
        table,
        { page, perPage, sortCol, sortDir }
      );

      res.render('table/browse', {
        db,
        table,
        rows,
        columns,
        page,
        perPage,
        totalPages,
        totalRows,
        error: req.query.error || null,
        sortCol,
        sortDir,
        rowKeys,
        primaryKeys,
        user: req.session.user,
        dbType: req.connConfig ? req.connConfig.db_type : null
      });
    } catch (err) {
      req.app.locals.logger.reportError('database_operation_failed', err, { requestId: req.requestId });
      res.render('table/browse', {
        db,
        table,
        rows: [],
        columns: [],
        page: 1,
        perPage: 25,
        totalPages: 0,
        totalRows: 0,
        sortCol: null,
        sortDir: 'ASC',
        rowKeys: [],
        primaryKeys: [],
        user: req.session.user,
        error: err.message,
        dbType: req.connConfig ? req.connConfig.db_type : null
      });
    }
  };

  const showInsert = async (req, res) => {
    const { db, table } = req.params;
    try {
      const columns = await req.adapter.getTableStructure(db, table);
      res.render('table/insert', {
        db,
        table,
        columns,
        user: req.session.user,
        error: null,
        success: null,
        dbType: req.connConfig ? req.connConfig.db_type : null
      });
    } catch (err) {
      res.render('table/insert', {
        db,
        table,
        columns: [],
        user: req.session.user,
        error: err.message,
        success: null,
        dbType: req.connConfig ? req.connConfig.db_type : null
      });
    }
  };

  const insert = async (req, res) => {
    const { db, table } = req.params;
    try {
      const columns = await req.adapter.getTableStructure(db, table);
      const values = buildValuesFromBody(req.body, columns);

      const keys = Object.keys(values);
      if (keys.length === 0) {
        return res.render('table/insert', {
          db,
          table,
          columns,
          user: req.session.user,
          error: 'No data provided.',
          success: null,
          dbType: req.connConfig ? req.connConfig.db_type : null
        });
      }

      await req.adapter.insertRow(db, table, values);
      res.redirect(`/table/${db}/${table}/browse`);
    } catch (err) {
      const columns = await req.adapter.getTableStructure(db, table).catch(() => []);
      res.render('table/insert', {
        db,
        table,
        columns,
        user: req.session.user,
        error: err.message,
        success: null,
        dbType: req.connConfig ? req.connConfig.db_type : null
      });
    }
  };

  const showEdit = async (req, res) => {
    const { db, table, rowKey } = req.params;
    try {
      const columns = await req.adapter.getTableStructure(db, table);
      const primaryKeys = await req.adapter.getPrimaryKeys(db, table);
      if (primaryKeys.length === 0) {
        return res.redirect(
          `/table/${db}/${table}/browse?error=` + encodeURIComponent('No primary key found.')
        );
      }

      const identity = decodeRowKey(rowKey, primaryKeys);
      const row = await req.adapter.getRowByKey(db, table, identity);
      if (!row) {
        return res.redirect(`/table/${db}/${table}/browse`);
      }
      res.render('table/edit', {
        db,
        table,
        columns,
        row,
        rowKey,
        user: req.session.user,
        error: null,
        dbType: req.connConfig ? req.connConfig.db_type : null
      });
    } catch (err) {
      res.redirect(`/table/${db}/${table}/browse?error=` + encodeURIComponent(err.message));
    }
  };

  const edit = async (req, res) => {
    const { db, table, rowKey } = req.params;
    try {
      const columns = await req.adapter.getTableStructure(db, table);
      const primaryKeys = await req.adapter.getPrimaryKeys(db, table);
      if (primaryKeys.length === 0) throw new Error('No primary key found.');
      const identity = decodeRowKey(rowKey, primaryKeys);

      const values = buildValuesFromBody(req.body, columns);

      if (Object.keys(values).length > 0) {
        await req.adapter.updateRow(db, table, identity, values);
      }

      res.redirect(`/table/${db}/${table}/browse`);
    } catch (err) {
      res.redirect(`/table/${db}/${table}/browse?error=` + encodeURIComponent(err.message));
    }
  };

  const remove = async (req, res) => {
    const { db, table, rowKey } = req.params;
    try {
      const primaryKeys = await req.adapter.getPrimaryKeys(db, table);
      if (primaryKeys.length === 0) {
        return res.redirect(
          `/table/${db}/${table}/browse?error=` + encodeURIComponent('No primary key found.')
        );
      }

      await req.adapter.deleteRow(db, table, decodeRowKey(rowKey, primaryKeys));
      res.redirect(`/table/${db}/${table}/browse`);
    } catch (err) {
      res.redirect(`/table/${db}/${table}/browse?error=` + encodeURIComponent(err.message));
    }
  };

  const removeMultiple = async (req, res) => {
    const { db, table } = req.params;
    const { ids } = req.body;
    try {
      const primaryKeys = await req.adapter.getPrimaryKeys(db, table);
      if (primaryKeys.length === 0 || !ids || ids.length === 0) {
        return res.redirect(`/table/${db}/${table}/browse`);
      }

      const encodedKeys = Array.isArray(ids) ? ids : [ids];
      await req.adapter.deleteMulti(
        db,
        table,
        encodedKeys.map((value) => decodeRowKey(value, primaryKeys))
      );
      res.redirect(`/table/${db}/${table}/browse`);
    } catch (err) {
      res.redirect(`/table/${db}/${table}/browse?error=` + encodeURIComponent(err.message));
    }
  };

  const truncate = async (req, res) => {
    const { db, table } = req.params;
    try {
      await req.adapter.truncate(db, table);
      res.redirect(`/table/${db}/${table}/browse`);
    } catch (err) {
      res.redirect(`/table/${db}/${table}/browse?error=` + encodeURIComponent(err.message));
    }
  };

  const showAddColumn = async (req, res) => {
    const { db, table } = req.params;
    try {
      const columns = await req.adapter.getTableStructure(db, table);
      res.render('table/add-column', {
        db,
        table,
        columns,
        user: req.session.user,
        error: null,
        dbType: req.connConfig ? req.connConfig.db_type : null
      });
    } catch (err) {
      res.redirect(`/table/${db}/${table}/structure?error=` + encodeURIComponent(err.message));
    }
  };

  const addColumn = async (req, res) => {
    const { db, table } = req.params;
    const {
      col_name,
      col_type,
      col_length,
      col_null,
      col_default,
      col_default_null,
      col_extra,
      col_position,
      col_after
    } = req.body;
    try {
      await req.adapter.addColumn(db, table, {
        name: col_name,
        type: col_type,
        length: col_length,
        nullable: col_null,
        default: col_default,
        defaultNull: col_default_null,
        extra: col_extra,
        position: col_position,
        after: col_after
      });
      res.redirect(`/table/${db}/${table}/structure`);
    } catch (err) {
      const columns = await req.adapter.getTableStructure(db, table).catch(() => []);
      res.render('table/add-column', {
        db,
        table,
        columns,
        user: req.session.user,
        error: err.message,
        dbType: req.connConfig ? req.connConfig.db_type : null
      });
    }
  };

  const dropColumn = async (req, res) => {
    const { db, table, col } = req.params;
    try {
      await req.adapter.dropColumn(db, table, col);
      res.redirect(`/table/${db}/${table}/structure`);
    } catch (err) {
      res.redirect(`/table/${db}/${table}/structure?error=` + encodeURIComponent(err.message));
    }
  };

  const showModifyColumn = async (req, res) => {
    const { db, table, col } = req.params;
    try {
      const columns = await req.adapter.getTableStructure(db, table);
      const column = columns.find((c) => c.Field === col);
      if (!column) return res.redirect(`/table/${db}/${table}/structure`);
      res.render('table/modify-column', {
        db,
        table,
        columns,
        column,
        user: req.session.user,
        error: null,
        dbType: req.connConfig ? req.connConfig.db_type : null
      });
    } catch (err) {
      res.redirect(`/table/${db}/${table}/structure?error=` + encodeURIComponent(err.message));
    }
  };

  const modifyColumn = async (req, res) => {
    const { db, table, col } = req.params;
    const {
      col_name,
      col_type,
      col_length,
      col_null,
      col_default,
      col_default_null,
      col_extra,
      col_position,
      col_after
    } = req.body;
    try {
      await req.adapter.modifyColumn(db, table, col, {
        name: col_name,
        type: col_type,
        length: col_length,
        nullable: col_null,
        default: col_default,
        defaultNull: col_default_null,
        extra: col_extra,
        position: col_position,
        after: col_after
      });
      res.redirect(`/table/${db}/${table}/structure`);
    } catch (err) {
      const columns = await req.adapter.getTableStructure(db, table).catch(() => []);
      const column = columns.find((c) => c.Field === col) || {
        Field: col,
        Type: '',
        Null: 'YES',
        Default: null,
        Key: '',
        Extra: ''
      };
      res.render('table/modify-column', {
        db,
        table,
        columns,
        column,
        user: req.session.user,
        error: err.message,
        dbType: req.connConfig ? req.connConfig.db_type : null
      });
    }
  };

  const rename = async (req, res) => {
    const { db, table } = req.params;
    const { new_name } = req.body;
    if (!new_name || !new_name.trim()) {
      return res.redirect(`/table/${db}/${table}/structure`);
    }
    try {
      await req.adapter.renameTable(db, table, new_name.trim());
      res.redirect(`/table/${db}/${new_name.trim()}/structure`);
    } catch (err) {
      res.redirect(`/table/${db}/${table}/structure?error=` + encodeURIComponent(err.message));
    }
  };

  const drop = async (req, res) => {
    const { db, table } = req.params;
    try {
      await req.adapter.dropTable(db, table);
      res.redirect(`/database/${db}`);
    } catch (err) {
      res.redirect(`/table/${db}/${table}/structure?error=` + encodeURIComponent(err.message));
    }
  };

  const changeEngine = async (req, res) => {
    const { db, table } = req.params;
    const { engine } = req.body;
    try {
      await req.adapter.changeEngine(db, table, engine);
      res.redirect(`/table/${db}/${table}/structure`);
    } catch (err) {
      res.redirect(`/table/${db}/${table}/structure?error=` + encodeURIComponent(err.message));
    }
  };

  const changeCollation = async (req, res) => {
    const { db, table } = req.params;
    const { collation } = req.body;
    try {
      await req.adapter.changeCollation(db, table, collation);
      res.redirect(`/table/${db}/${table}/structure`);
    } catch (err) {
      res.redirect(`/table/${db}/${table}/structure?error=` + encodeURIComponent(err.message));
    }
  };

  const showExport = async (req, res) => {
    const { db, table } = req.params;
    res.render('table/export', {
      db,
      table,
      user: req.session.user,
      error: null,
      dbType: req.connConfig ? req.connConfig.db_type : null
    });
  };

  const exportTable = async (req, res) => {
    const { db, table } = req.params;
    const { format, scope } = req.body;
    try {
      const limits = req.app.locals.operationLimits || {};
      const controller = new AbortController();
      res.once('close', () => {
        if (!res.writableEnded) controller.abort();
      });
      return await streamTableExport({
        adapter: req.adapter,
        db,
        table,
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
      if (res.headersSent) {
        res.destroy(err);
        return;
      }
      res.redirect(`/table/${db}/${table}/export?error=` + encodeURIComponent(err.message));
    }
  };

  return {
    structure,
    browse,
    showInsert,
    insert,
    showEdit,
    edit,
    remove,
    removeMultiple,
    truncate,
    showAddColumn,
    addColumn,
    dropColumn,
    showModifyColumn,
    modifyColumn,
    rename,
    drop,
    changeEngine,
    changeCollation,
    showExport,
    exportTable
  };
}

module.exports = { createTableController };
