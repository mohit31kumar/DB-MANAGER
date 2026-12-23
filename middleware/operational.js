'use strict';

const { randomUUID } = require('node:crypto');
const { performance } = require('node:perf_hooks');

function createOperationalMiddleware({ health, logger, maxRequests = 100 }) {
  let active = 0;
  function requestLog(req, res, next) {
    const started = performance.now();
    const requestId = randomUUID();
    req.requestId = requestId;
    res.setHeader('X-Request-Id', requestId);
    let logged = false;
    function report(aborted) {
      if (logged) return;
      logged = true;
      // Never record concrete URLs, route parameters, headers, bodies, or client IPs.
      logger.info('http_request', {
        requestId,
        method: req.method,
        status: res.statusCode,
        durationMs: Math.round(performance.now() - started),
        aborted
      });
    }
    res.once('finish', () => report(false));
    res.once('close', () => report(!res.writableFinished));
    next();
  }

  function admit(_req, res, next) {
    if (!health.isAccepting() || active >= maxRequests) {
      res.setHeader('Retry-After', '5');
      return res.status(503).json({ status: 'unavailable' });
    }
    active++;
    let released = false;
    function release() {
      if (released) return;
      released = true;
      active--;
    }
    res.once('finish', release);
    res.once('close', release);
    next();
  }

  return { requestLog, admit, stats: () => ({ activeRequests: active }) };
}

module.exports = { createOperationalMiddleware };
