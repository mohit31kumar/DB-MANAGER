'use strict';

const { parsePositiveId, isNonEmptyString } = require('../../shared/validation.mts');
const { createConnectionsService } = require('./service');
const { actionableDatabaseTlsError } = require('../../security/database-tls-errors');
function createConnectionsController({ store, db }) {
  const service = createConnectionsService({ store, db });

  function requireAuth(req, res, next) {
    if (req.session && req.session.user) return next();
    res.redirect('/login');
  }

  const setTlsOptions = (_req, res, next) => {
    res.locals.tlsOptional = db.isTlsOptional();
    next();
  };

  const list = async (req, res) => {
    const conns = await store.getUserConnections(req.session.user.id);
    const activeId = req.session.connId || null;
    res.render('connections', { conns, activeId, user: req.session.user, error: null, success: null });
  };

  const showAdd = (req, res) => {
    const welcome = req.query.welcome === '1';
    res.render('add-connection', { user: req.session.user, error: null, welcome });
  };

  const add = async (req, res) => {
    const { name, host, user: dbUser } = req.body;
    if (![name, host, dbUser].every(isNonEmptyString)) {
      return res.render('add-connection', {
        user: req.session.user,
        error: 'Name, host, and username are required.',
        welcome: false
      });
    }
    try {
      const connId = await service.save(req.session.user.id, req.body);
      if (!req.session.connId) {
        req.session.connId = connId;
      }
      res.redirect('/connections');
    } catch (err) {
      res.status(400).render('add-connection', {
        user: req.session.user,
        error: err.message,
        welcome: false
      });
    }
  };

  const showEdit = async (req, res) => {
    const connId = parsePositiveId(req.params.id);
    if (!connId) return res.redirect('/connections');
    const conn = await store.getConnectionById(req.session.user.id, connId);
    if (!conn) return res.redirect('/connections');
    res.render('edit-connection', { connId: conn.id, conn, user: req.session.user, error: null });
  };

  const edit = async (req, res) => {
    const connId = parsePositiveId(req.params.id);
    if (!connId) return res.redirect('/connections');
    const { name, host, port, user: dbUser, database, ssl, db_type } = req.body;
    const userId = req.session.user.id;
    const existing = await store.getConnectionById(userId, connId);
    if (!existing) return res.redirect('/connections');
    try {
      await service.save(userId, req.body, connId);
      res.redirect('/connections');
    } catch (err) {
      res.status(400).render('edit-connection', {
        connId,
        conn: {
          ...existing,
          name,
          host,
          port,
          username: dbUser,
          database_name: database,
          ssl: ssl === 'on',
          db_type
        },
        user: req.session.user,
        error: err.message
      });
    }
  };

  const remove = async (req, res) => {
    const connId = parsePositiveId(req.params.id);
    if (!connId) return res.redirect('/connections');
    const userId = req.session.user.id;
    await service.remove(userId, connId);
    if (req.session.connId === connId) {
      const remaining = await store.getUserConnections(userId);
      req.session.connId = remaining.length > 0 ? remaining[0].id : null;
    }
    res.redirect('/connections');
  };

  const activate = async (req, res) => {
    const connId = parsePositiveId(req.params.id);
    if (!connId) return res.redirect('/connections');
    const userId = req.session.user.id;
    const conn = await store.getConnectionById(userId, connId);
    if (!conn) return res.redirect('/connections');
    req.session.connId = connId;
    res.redirect('/');
  };

  const test = async (req, res) => {
    const { host, port, user: dbUser, password, database, ssl, db_type } = req.body;
    try {
      const result = await db.testConnection({
        host,
        port,
        username: dbUser,
        password,
        database,
        ssl,
        db_type
      });
      const msg =
        result.note || (result.ssl ? 'Connection successful (SSL enabled).' : 'Connection successful!');
      res.json({ success: true, message: msg });
    } catch (err) {
      const actionableError = actionableDatabaseTlsError(err);
      res.json({ success: false, message: actionableError.message });
    }
  };

  return { requireAuth, setTlsOptions, list, showAdd, add, showEdit, edit, remove, activate, test };
}

module.exports = { createConnectionsController };
