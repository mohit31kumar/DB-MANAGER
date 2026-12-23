'use strict';

const safeCode = (value) =>
  typeof value === 'string' && /^[A-Z][A-Z0-9_]{0,79}$/.test(value) ? value : 'UNKNOWN';

function createLogger(sink = console) {
  function write(level, event, fields = {}) {
    // Only call sites construct fields. Never pass request bodies, URLs, SQL, credentials or Error objects.
    const line = JSON.stringify({ timestamp: new Date().toISOString(), level, event, ...fields });
    (sink[level] || sink.log).call(sink, line);
  }
  return {
    info: (event, fields) => write('info', event, fields),
    warn: (event, fields) => write('warn', event, fields),
    error: (event, fields) => write('error', event, fields),
    reportError: (event, error, fields = {}) =>
      write('error', event, { ...fields, code: safeCode(error?.code) })
  };
}
const logger = createLogger();
module.exports = { createLogger, logger };
