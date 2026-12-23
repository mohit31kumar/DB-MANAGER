'use strict';

const { sessionUser } = require('../features/auth/service');

function createRequestContext({ config, store, db }) {
  return async (req, res, next) => {
    const isPublicAuthPage =
      req.path === '/login' || req.path === '/register' || req.path === '/verify-email/confirm';
    const isVerificationPage = req.path.startsWith('/verify-email/') || req.path === '/logout';
    const isStatic = req.path.startsWith('/css') || req.path.startsWith('/js');

    if (isStatic || req.path === '/health') return next();

    if (!isPublicAuthPage && (!req.session || !req.session.user)) {
      if ((await store.getUserCount()) === 0 && config.registrationEnabled) {
        return res.redirect('/register');
      }
      return res.redirect('/login');
    }

    if (req.session?.user) {
      const currentUser = await store.getUserById(req.session.user.id);
      if (!currentUser) {
        return req.session.destroy(() => res.redirect('/login'));
      }

      req.session.user = sessionUser(currentUser);
      res.locals.user = req.session.user;

      if (!currentUser.email_verified_at && !isPublicAuthPage && !isVerificationPage) {
        return res.redirect(currentUser.email ? '/verify-email/pending' : '/verify-email/setup');
      }

      if (currentUser.email_verified_at) {
        const userId = currentUser.id;
        const userConns = await store.getUserConnections(userId);
        res.locals.userConns = userConns;

        if (!req.session.connId && userConns.length > 0) {
          req.session.connId = userConns[0].id;
        }

        if (req.session.connId) {
          const activeConn = await store.getConnectionById(userId, req.session.connId);
          req.connId = req.session.connId;
          try {
            req.adapter = activeConn ? await db.getAdapter(userId, req.session.connId) : null;
          } catch (err) {
            if (!['BLOCKED_DATABASE_HOST', 'DATABASE_TLS_REQUIRED'].includes(err.code)) throw err;
            req.adapter = null;
            res.locals.connectionError = err.message;
          }
          req.connConfig = activeConn || null;
          res.locals.connId = req.connId;
          res.locals.connConfig = req.connConfig;
          res.locals.dbType = activeConn ? activeConn.db_type : null;
        } else {
          req.connId = null;
          req.adapter = null;
          req.connConfig = null;
          res.locals.connId = null;
          res.locals.connConfig = null;
          res.locals.dbType = null;
        }
      }
    }

    res.locals.user = req.session ? req.session.user : null;
    next();
  };
}

module.exports = { createRequestContext };
