'use strict';

function createHealth({ check, timeoutMs = 2000 }) {
  let accepting = true;
  let pending;

  async function ready() {
    if (!accepting) return false;
    if (!pending) {
      let timer;
      const operation = Promise.resolve()
        .then(check)
        .then(
          (result) => result !== false,
          () => false
        );
      // Keep a shared, time-bounded response. After a timeout, new probes
      // immediately return false until the underlying DB check settles.
      const result = Promise.race([
        operation,
        new Promise((resolve) => {
          timer = setTimeout(() => resolve(false), timeoutMs);
        })
      ]).finally(() => clearTimeout(timer));
      pending = result;
      operation.finally(() => {
        pending = null;
      });
    }
    return accepting && (await pending) && accepting;
  }

  return {
    ready,
    isAccepting: () => accepting,
    beginDrain: () => {
      accepting = false;
    }
  };
}

module.exports = { createHealth };
