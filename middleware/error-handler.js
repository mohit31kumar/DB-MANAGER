'use strict';

const { actionableDatabaseTlsError } = require('../security/database-tls-errors');

function handleError(err, req, res, next) {
  if (res.headersSent) return next(err);
  const actionableError = actionableDatabaseTlsError(err);
  if (actionableError !== err) {
    console.error(err.code || 'Database TLS error');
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
  console.error(err.code || err.name || 'Unexpected error');
  return res.status(500).send('Something went wrong.');
}

module.exports = { handleError };
