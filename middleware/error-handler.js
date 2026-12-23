'use strict';

const { actionableDatabaseTlsError } = require('../security/database-tls-errors');

function handleError(err, req, res, next) {
  if (res.headersSent) return next(err);
  const actionableError = actionableDatabaseTlsError(err);
  if (actionableError !== err) {
    req.app.locals.logger.reportError('database_tls_error', err, { requestId: req.requestId });
    return res.status(502).send(actionableError.message);
  }
  if (err.code === 'INVALID_CSRF_TOKEN') {
    if (req.accepts('json') && !req.accepts('html')) {
      return res.status(403).json({ success: false, message: err.message });
    }
    return res.status(403).send(err.message);
  }
  if (err.type === 'entity.too.large') return res.status(413).send('Request body too large.');
  if (err.type === 'entity.parse.failed') return res.status(400).send('Invalid request body.');
  req.app.locals.logger.reportError('request_error', err, { requestId: req.requestId });
  return res.status(500).send('Something went wrong.');
}

module.exports = { handleError };
