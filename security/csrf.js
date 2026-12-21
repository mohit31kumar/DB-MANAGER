'use strict';

const crypto = require('node:crypto');

class CsrfError extends Error {
  constructor() {
    super('The security token is invalid or expired. Refresh the page and try again.');
    this.name = 'CsrfError';
    this.code = 'INVALID_CSRF_TOKEN';
    this.status = 403;
  }
}

function tokensMatch(expected, received) {
  if (!expected || !received || typeof received !== 'string') return false;
  const expectedBuffer = Buffer.from(expected);
  const receivedBuffer = Buffer.from(received);
  return (
    expectedBuffer.length === receivedBuffer.length && crypto.timingSafeEqual(expectedBuffer, receivedBuffer)
  );
}

function createCsrfProtection({ enabled = true } = {}) {
  return function csrfProtection(req, res, next) {
    if (!enabled) {
      res.locals.csrfToken = '';
      return next();
    }
    if (req.path === '/health') return next();
    if (!req.session) return next(new CsrfError());

    if (!req.session.csrfToken) {
      req.session.csrfToken = crypto.randomBytes(32).toString('base64url');
    }
    res.locals.csrfToken = req.session.csrfToken;

    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();

    const received = req.get('x-csrf-token') || req.body?._csrf || req.query?._csrf;
    if (!tokensMatch(req.session.csrfToken, received)) return next(new CsrfError());
    return next();
  };
}

module.exports = { CsrfError, createCsrfProtection, tokensMatch };
