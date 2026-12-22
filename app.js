'use strict';

const express = require('express');
const session = require('express-session');
const helmet = require('helmet');
const path = require('node:path');
const { createCsrfProtection } = require('./security/csrf');
const { actionableDatabaseTlsError } = require('./security/database-tls-errors');

const { createAuthRouter } = require('./routes/auth');
const { createConnectionsRouter } = require('./routes/connections');
const { createIndexRouter } = require('./routes/index');
const databaseRoutes = require('./routes/database');
const tableRoutes = require('./routes/table');
const queryRoutes = require('./routes/query');
const importRoutes = require('./routes/import');

function createApp({ config, store, db, emailVerification, sessionStore }) {
  const app = express();
  const sessionTtlHours = config.session?.ttlHours || 24;
  const requestBodyLimit = config.requestBodyLimit || '100kb';
  const csrfEnabled = config.security?.csrfEnabled !== false;
  app.locals.operationLimits = config.operations;
  if (config.isProduction && !sessionStore) {
    throw new Error('A persistent session store is required in production.');
  }

  app.set('view engine', 'ejs');
  app.set('views', path.join(__dirname, 'views'));
  if (config.isProduction) app.set('trust proxy', 1);

  app.disable('x-powered-by');
  app.use(
    helmet({
      crossOriginEmbedderPolicy: false,
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: [
            "'self'",
            "'unsafe-inline'",
            'https://cdn.jsdelivr.net',
            'https://cdnjs.cloudflare.com'
          ],
          styleSrc: ["'self'", "'unsafe-inline'", 'https://cdn.jsdelivr.net', 'https://cdnjs.cloudflare.com'],
          fontSrc: ["'self'", 'https://cdn.jsdelivr.net', 'data:'],
          imgSrc: ["'self'", 'data:'],
          connectSrc: ["'self'"],
          upgradeInsecureRequests: config.isProduction ? [] : null
        }
      },
      strictTransportSecurity: config.isProduction ? { maxAge: 31536000, includeSubDomains: true } : false
    })
  );
  app.use(express.static(path.join(__dirname, 'public')));
  app.use(express.urlencoded({ extended: true, limit: requestBodyLimit }));
  app.use(express.json({ limit: requestBodyLimit }));

  app.use(
    session({
      secret: config.sessionSecret || 'development-only-secret-change-me',
      ...(sessionStore ? { store: sessionStore } : {}),
      name: 'dbm.sid',
      resave: false,
      saveUninitialized: false,
      rolling: true,
      cookie: {
        httpOnly: true,
        secure: config.isProduction,
        sameSite: 'lax',
        maxAge: sessionTtlHours * 60 * 60 * 1000
      }
    })
  );

  app.get('/health', (_req, res) => {
    res.status(200).json({ status: 'ok' });
  });

  app.use(createCsrfProtection({ enabled: csrfEnabled }));

  app.use(async (req, res, next) => {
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

      req.session.user = {
        id: currentUser.id,
        username: currentUser.username,
        email: currentUser.email || null,
        emailVerified: Boolean(currentUser.email_verified_at)
      };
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
  });

  app.use((req, res, next) => {
    res.locals.currentPath = req.path;
    next();
  });

  app.use('/', createAuthRouter({ store, emailVerification, config }));
  app.use('/connections', createConnectionsRouter({ store, db }));
  app.use('/', createIndexRouter({ store, db }));
  app.use('/database', databaseRoutes);
  app.use('/table', tableRoutes);
  app.use('/query', queryRoutes);
  app.use('/import', importRoutes);

  app.use((err, req, res, _next) => {
    res.locals.csrfToken ||= '';
    const actionableError = actionableDatabaseTlsError(err);
    if (actionableError !== err) {
      console.error(err.stack || err);
      return res.status(502).send(actionableError.message);
    }
    if (err.code === 'INVALID_CSRF_TOKEN') {
      if (req.accepts('json') && !req.accepts('html')) {
        return res.status(403).json({ success: false, message: err.message });
      }
      return res.status(403).send(err.message);
    }
    console.error(err.stack || err);
    if (err.message && err.message.includes('file')) {
      return res.status(400).render('login', {
        error: err.message,
        success: null,
        username: ''
      });
    }
    return res.status(500).render('login', {
      error: 'Something went wrong.',
      success: null,
      username: ''
    });
  });

  return app;
}

module.exports = { createApp };
