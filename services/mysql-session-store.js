'use strict';

const session = require('express-session');

class MySqlSessionStore extends session.Store {
  constructor({ pool, defaultTtlMs = 24 * 60 * 60 * 1000 }) {
    super();
    this.pool = pool;
    this.defaultTtlMs = defaultTtlMs;
    this.nextCleanupAt = Date.now() + 60 * 60 * 1000;
  }

  async get(sid, callback) {
    try {
      const [rows] = await this.pool.execute(
        'SELECT data FROM app_sessions WHERE sid = ? AND expires_at > NOW()',
        [sid]
      );
      callback(null, rows.length ? JSON.parse(rows[0].data) : null);
    } catch (err) {
      callback(err);
    }
  }

  async set(sid, value, callback = () => {}) {
    try {
      const expiresAt = value.cookie?.expires
        ? new Date(value.cookie.expires)
        : new Date(Date.now() + this.defaultTtlMs);
      await this.pool.execute(
        `INSERT INTO app_sessions (sid, data, expires_at)
         VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE data = VALUES(data), expires_at = VALUES(expires_at)`,
        [sid, JSON.stringify(value), expiresAt]
      );
      if (Date.now() >= this.nextCleanupAt) {
        await this.clearExpired();
        this.nextCleanupAt = Date.now() + 60 * 60 * 1000;
      }
      callback(null);
    } catch (err) {
      callback(err);
    }
  }

  async destroy(sid, callback = () => {}) {
    try {
      await this.pool.execute('DELETE FROM app_sessions WHERE sid = ?', [sid]);
      callback(null);
    } catch (err) {
      callback(err);
    }
  }

  async touch(sid, value, callback = () => {}) {
    try {
      const expiresAt = value.cookie?.expires
        ? new Date(value.cookie.expires)
        : new Date(Date.now() + this.defaultTtlMs);
      await this.pool.execute('UPDATE app_sessions SET expires_at = ? WHERE sid = ?', [expiresAt, sid]);
      callback(null);
    } catch (err) {
      callback(err);
    }
  }

  async clearExpired() {
    await this.pool.query('DELETE FROM app_sessions WHERE expires_at <= NOW()');
  }
}

module.exports = { MySqlSessionStore };
