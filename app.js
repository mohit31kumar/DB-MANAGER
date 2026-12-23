'use strict';

const express = require('express');
const session = require('express-session');
const helmet = require('helmet');
const path = require('node:path');
const { createCsrfProtection } = require('./security/csrf');
const { createRequestContext } = require('./middleware/request-context');
const { handleError } = require('./middleware/error-handler');

const { createAuthRouter } = require('./features/auth/routes');
const { createConnectionsRouter } = require('./features/connections/routes');
const { createIndexRouter } = require('./features/dashboard/routes');
const { createDatabaseRouter } = require('./features/databases/routes');
const { createTableRouter } = require('./features/tables/routes');
const { createQueryRouter } = require('./features/query/routes');
const { createImportRouter } = require('./features/import-export/routes');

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

  app.use(createRequestContext({ config, store, db }));

  app.use((req, res, next) => {
    res.locals.currentPath = req.path;
    next();
  });

  app.use('/', createAuthRouter({ store, emailVerification, config }));
  app.use('/connections', createConnectionsRouter({ store, db }));
  app.use('/', createIndexRouter({ store, db }));
  app.use('/database', createDatabaseRouter());
  app.use('/table', createTableRouter());
  app.use('/query', createQueryRouter());
  app.use('/import', createImportRouter({ config }));

  app.use(handleError);

  return app;
}

module.exports = { createApp };
