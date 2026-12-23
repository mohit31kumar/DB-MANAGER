'use strict';

function createShutdown({ server, health, closeResources, logger, timeoutMs = 25000 }) {
  let shutdown;
  return function stop(reason = 'shutdown') {
    if (shutdown) return shutdown;
    health.beginDrain();
    logger.info('shutdown_started', { reason });
    shutdown = (async () => {
      let timer;
      // Connections that become idle after close() must also be reaped.
      const idleReaper = setInterval(() => server.closeIdleConnections?.(), 50);
      const cleanup = (async () => {
        try {
          await new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
        } finally {
          await closeResources();
        }
      })();
      try {
        await Promise.race([
          cleanup,
          new Promise((_resolve, reject) => {
            timer = setTimeout(() => {
              server.closeAllConnections();
              reject(new Error('Shutdown deadline exceeded'));
            }, timeoutMs);
          })
        ]);
        logger.info('shutdown_complete');
        return true;
      } catch (err) {
        logger.reportError('shutdown_failed', err);
        return false;
      } finally {
        clearTimeout(timer);
        clearInterval(idleReaper);
      }
    })();
    return shutdown;
  };
}
module.exports = { createShutdown };
