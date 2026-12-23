'use strict';

function capacityError() {
  const error = new Error('Database connection capacity reached. Try again shortly.');
  error.code = 'DATABASE_CAPACITY';
  return error;
}

function createAdapterRegistry({
  create,
  maxAdapters = 32,
  maxUserAdapters = 4,
  idleMs = 300000,
  now = Date.now
}) {
  const entries = new Map();
  let accepting = true;

  async function acquire(userId, connId) {
    const key = `${userId}:${connId}`;
    if (!accepting) throw capacityError();
    let entry = entries.get(key);
    if (entry?.retiring) throw capacityError();
    if (!entry) {
      const userCount = [...entries.values()].filter((item) => item.userId === userId).length;
      if (entries.size >= maxAdapters || userCount >= maxUserAdapters) throw capacityError();
      entry = { userId, active: 0, lastUsed: now(), adapter: null, retiring: null };
      entries.set(key, entry);
      entry.promise = Promise.resolve()
        .then(() => create(userId, connId))
        .then(
          (adapter) => {
            entry.adapter = adapter;
            if (!adapter && entries.get(key) === entry) entries.delete(key);
            return adapter;
          },
          (err) => {
            if (entries.get(key) === entry) entries.delete(key);
            throw err;
          }
        );
    }
    entry.active++;
    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      entry.active--;
      entry.lastUsed = now();
    };
    try {
      const adapter = await entry.promise;
      if (entry.retiring || !accepting) throw capacityError();
      if (!adapter) release();
      return { adapter, release };
    } catch (err) {
      release();
      throw err;
    }
  }

  function retire(key, entry) {
    if (entry.retiring) return entry.retiring;
    entry.retiring = (async () => {
      const adapter = await entry.promise.catch(() => null);
      if (adapter) await adapter.close();
    })().finally(() => {
      if (entries.get(key) === entry) entries.delete(key);
    });
    return entry.retiring;
  }

  function remove(userId, connId) {
    const key = `${userId}:${connId}`;
    const entry = entries.get(key);
    return entry ? retire(key, entry) : Promise.resolve();
  }

  async function closeMatching(predicate) {
    const results = await Promise.allSettled(
      [...entries].filter(([, entry]) => predicate(entry)).map(([key, entry]) => retire(key, entry))
    );
    if (results.some((result) => result.status === 'rejected'))
      throw new Error('One or more adapter pools failed to close.');
  }

  return {
    acquire,
    remove,
    removeUser: (userId) => closeMatching((entry) => entry.userId === userId),
    sweep: () => closeMatching((entry) => entry.active === 0 && now() - entry.lastUsed >= idleMs),
    async closeAll() {
      accepting = false;
      await closeMatching(() => true);
    },
    stats() {
      let activeLeases = 0;
      let pools = 0;
      let openingAdapters = 0;
      for (const entry of entries.values()) {
        activeLeases += entry.active;
        if (!entry.adapter) openingAdapters++;
        else pools += entry.adapter.dialect === 'postgres' ? Object.keys(entry.adapter.pools).length : 1;
      }
      return { cachedAdapters: entries.size, activeLeases, openingAdapters, externalPools: pools };
    }
  };
}

module.exports = { createAdapterRegistry, capacityError };
