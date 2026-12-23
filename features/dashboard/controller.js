'use strict';

const { attachAdapter } = require('../../middleware/request-context');

function createIndexController({ store, db }) {
  const dashboard = async (req, res) => {
    if (!req.session || !req.session.user) {
      return res.redirect('/login');
    }

    const userId = req.session.user.id;
    const userConns = await store.getUserConnections(userId);

    if (userConns.length === 0) {
      return res.redirect('/connections/add?welcome=1');
    }

    if (!req.adapter) {
      return res.render('dashboard', {
        databases: [],
        user: req.session.user,
        error: res.locals.connectionError || 'No active connection. Please select one.',
        dbType: null
      });
    }

    try {
      const databases = await req.adapter.getDatabases();

      let serverInfo = null;
      try {
        serverInfo = await req.adapter.getServerInfo();
      } catch {}

      return res.render('dashboard', {
        databases,
        user: req.session.user,
        serverInfo,
        dbType: req.connConfig ? req.connConfig.db_type : null
      });
    } catch (err) {
      if (
        err.message === 'Pool is closed.' ||
        (err.message && err.message.includes('pool') && err.code !== 'DATABASE_CAPACITY')
      ) {
        await db.removePool(userId, req.connId);
        req.adapter = await attachAdapter(db, req, res, userId, req.connId);
        if (req.adapter) {
          try {
            const databases = await req.adapter.getDatabases();
            return res.render('dashboard', {
              databases,
              user: req.session.user,
              serverInfo: null,
              dbType: req.connConfig ? req.connConfig.db_type : null
            });
          } catch (retryErr) {
            req.app.locals.logger.reportError('database_operation_failed', retryErr, {
              requestId: req.requestId
            });
          }
        }
        return res.render('dashboard', {
          databases: [],
          user: req.session.user,
          error: 'Connection pool was refreshed. Please try again.',
          dbType: null
        });
      }
      if (err.code === 'ETIMEDOUT' || err.code === 'ECONNREFUSED' || err.code === 'ENOTFOUND') {
        await db.removePool(userId, req.connId);
        return res.render('dashboard', {
          databases: [],
          user: req.session.user,
          error: 'Could not connect to database server. Please verify the connection settings.',
          dbType: null
        });
      }
      req.app.locals.logger.reportError('database_operation_failed', err, { requestId: req.requestId });
      return res.render('dashboard', {
        databases: [],
        user: req.session.user,
        error: err.message,
        dbType: null
      });
    }
  };

  return { dashboard };
}

module.exports = { createIndexController };
