const express = require('express');
const { assertPublicDatabaseTarget: defaultNetworkPolicy } = require('../security/network-policy');

function createConnectionsRouter({ store, db, assertPublicDatabaseTarget = defaultNetworkPolicy }) {
  const router = express.Router();
  const { removePool, testConnection } = db;

  function requireAuth(req, res, next) {
    if (req.session && req.session.user) return next();
    res.redirect('/login');
  }

  router.use(requireAuth);

  router.get('/', async (req, res) => {
    const conns = await store.getUserConnections(req.session.user.id);
    const activeId = req.session.connId || null;
    res.render('connections', { conns, activeId, user: req.session.user, error: null, success: null });
  });

  router.get('/add', (req, res) => {
    const welcome = req.query.welcome === '1';
    res.render('add-connection', { user: req.session.user, error: null, welcome });
  });

  router.post('/add', async (req, res) => {
    const { name, host, port, user: dbUser, password, database, ssl, db_type } = req.body;
    if (!name || !host || !dbUser) {
      return res.render('add-connection', {
        user: req.session.user,
        error: 'Name, host, and username are required.',
        welcome: false
      });
    }
    if (ssl !== 'on') {
      return res.status(400).render('add-connection', {
        user: req.session.user,
        error: 'TLS is required for every public database connection.',
        welcome: false
      });
    }
    try {
      const target = await assertPublicDatabaseTarget({
        host,
        port: parseInt(port) || (db_type === 'postgres' ? 5432 : 3306)
      });
      const userId = req.session.user.id;
      const connId = await store.addConnection(userId, {
        name,
        host: target.host,
        port: target.port,
        user: dbUser,
        password,
        database: database || '',
        ssl: ssl === 'on',
        db_type: db_type || 'mysql'
      });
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
  });

  router.get('/:id/edit', async (req, res) => {
    const conn = await store.getConnectionById(req.session.user.id, parseInt(req.params.id));
    if (!conn) return res.redirect('/connections');
    res.render('edit-connection', { connId: conn.id, conn, user: req.session.user, error: null });
  });

  router.post('/:id/edit', async (req, res) => {
    const connId = parseInt(req.params.id);
    const { name, host, port, user: dbUser, password, database, ssl, db_type } = req.body;
    const userId = req.session.user.id;
    const existing = await store.getConnectionById(userId, connId);
    if (!existing) return res.redirect('/connections');
    if (ssl !== 'on') {
      return res.status(400).render('edit-connection', {
        connId,
        conn: { ...existing, name, host, port, username: dbUser, database_name: database, db_type },
        user: req.session.user,
        error: 'TLS is required for every public database connection.'
      });
    }
    try {
      const target = await assertPublicDatabaseTarget({
        host,
        port: parseInt(port) || (db_type === 'postgres' ? 5432 : 3306)
      });
      await store.updateConnection(userId, connId, {
        name,
        host: target.host,
        port: target.port,
        user: dbUser,
        password,
        database: database || '',
        ssl: ssl === 'on',
        db_type: db_type || 'mysql'
      });
      await removePool(userId, connId);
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
          password,
          database_name: database,
          ssl: ssl === 'on',
          db_type
        },
        user: req.session.user,
        error: err.message
      });
    }
  });

  router.post('/:id/delete', async (req, res) => {
    const connId = parseInt(req.params.id);
    const userId = req.session.user.id;
    await removePool(userId, connId);
    await store.deleteConnection(userId, connId);
    if (req.session.connId === connId) {
      const remaining = await store.getUserConnections(userId);
      req.session.connId = remaining.length > 0 ? remaining[0].id : null;
    }
    res.redirect('/connections');
  });

  router.post('/:id/activate', async (req, res) => {
    const connId = parseInt(req.params.id);
    const userId = req.session.user.id;
    const conn = await store.getConnectionById(userId, connId);
    if (!conn) return res.redirect('/connections');
    req.session.connId = connId;
    res.redirect('/');
  });

  router.post('/test', async (req, res) => {
    const { host, port, user: dbUser, password, database, ssl, db_type } = req.body;
    try {
      const result = await testConnection({ host, port, username: dbUser, password, database, ssl, db_type });
      const msg =
        result.note || (result.ssl ? 'Connection successful (SSL enabled).' : 'Connection successful!');
      res.json({ success: true, message: msg });
    } catch (err) {
      res.json({ success: false, message: err.message });
    }
  });

  return router;
}

module.exports = { createConnectionsRouter };
