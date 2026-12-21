const mysql = require('mysql2/promise');
const bcrypt = require('bcrypt');
const fs = require('fs');
const path = require('path');

const INTERNAL_DB_HOST = process.env.INTERNAL_DB_HOST || 'localhost';
const INTERNAL_DB_PORT = parseInt(process.env.INTERNAL_DB_PORT || '3306', 10);
const INTERNAL_DB_USER = process.env.INTERNAL_DB_USER || 'root';
const INTERNAL_DB_PASSWORD = process.env.INTERNAL_DB_PASSWORD || '';
const INTERNAL_DB_NAME = process.env.INTERNAL_DB_NAME || 'db_manager';
const INTERNAL_DB_SSL = process.env.INTERNAL_DB_SSL === 'true' || process.env.INTERNAL_DB_SSL === 1;

const pool = mysql.createPool({
  host: INTERNAL_DB_HOST,
  port: INTERNAL_DB_PORT,
  user: INTERNAL_DB_USER,
  password: INTERNAL_DB_PASSWORD,
  database: INTERNAL_DB_NAME,
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
  dateStrings: true,
  connectTimeout: 10000,
  ssl: INTERNAL_DB_SSL ? { rejectUnauthorized: false } : undefined
});

const USERS_DB_PATH = path.join(__dirname, 'users.db');

async function testInternalConnection() {
  const conn = await pool.getConnection();
  try {
    await conn.ping();
    return true;
  } finally {
    conn.release();
  }
}

async function ensureSchema() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id INT AUTO_INCREMENT PRIMARY KEY,
      username VARCHAR(255) NOT NULL UNIQUE,
      password_hash VARCHAR(255) NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `);

  try {
    await pool.query(`ALTER TABLE users ADD COLUMN email VARCHAR(320) NULL AFTER username`);
  } catch (err) {
    if (err.code !== 'ER_DUP_FIELDNAME' && !err.message.includes('Duplicate column name')) {
      throw err;
    }
  }

  try {
    await pool.query(`ALTER TABLE users ADD COLUMN email_verified_at DATETIME NULL AFTER password_hash`);
  } catch (err) {
    if (err.code !== 'ER_DUP_FIELDNAME' && !err.message.includes('Duplicate column name')) {
      throw err;
    }
  }

  try {
    await pool.query(`ALTER TABLE users ADD UNIQUE INDEX uq_users_email (email)`);
  } catch (err) {
    if (err.code !== 'ER_DUP_KEYNAME' && !err.message.includes('Duplicate key name')) {
      throw err;
    }
  }

  await pool.query(`
    CREATE TABLE IF NOT EXISTS connections (
      id INT AUTO_INCREMENT PRIMARY KEY,
      user_id INT NOT NULL,
      name VARCHAR(255) NOT NULL,
      host VARCHAR(255) NOT NULL,
      port INT DEFAULT 3306,
      username VARCHAR(255) NOT NULL,
      password TEXT NOT NULL,
      database_name VARCHAR(255) DEFAULT '',
      \`ssl\` TINYINT(1) DEFAULT 0,
      db_type VARCHAR(20) DEFAULT 'mysql',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `);

  try {
    await pool.query(`ALTER TABLE connections ADD COLUMN db_type VARCHAR(20) DEFAULT 'mysql'`);
  } catch (err) {
    if (err.code !== 'ER_DUP_FIELDNAME' && !err.message.includes('Duplicate column name')) {
      throw err;
    }
  }

  await pool.query(`
    CREATE TABLE IF NOT EXISTS saved_queries (
      id INT AUTO_INCREMENT PRIMARY KEY,
      user_id INT NOT NULL,
      name VARCHAR(255) NOT NULL,
      query_text LONGTEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS email_verification_tokens (
      id BIGINT AUTO_INCREMENT PRIMARY KEY,
      user_id INT NOT NULL,
      email VARCHAR(320) NOT NULL,
      token_hash CHAR(64) NOT NULL UNIQUE,
      expires_at DATETIME NOT NULL,
      consumed_at DATETIME NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_email_verification_user_created (user_id, created_at),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `);
}

async function migrateFromSqliteIfNeeded() {
  if (!fs.existsSync(USERS_DB_PATH)) {
    return;
  }

  const [userCountRows] = await pool.query('SELECT COUNT(*) as count FROM users');
  const userCount = userCountRows[0]?.count ?? 0;
  if (userCount > 0) {
    return;
  }

  let Database;
  try {
    Database = require('better-sqlite3');
  } catch {
    console.warn('Skipping SQLite migration: better-sqlite3 is not installed.');
    return;
  }

  const sqliteDb = new Database(USERS_DB_PATH);
  sqliteDb.pragma('journal_mode = WAL');
  sqliteDb.pragma('foreign_keys = ON');

  const users = sqliteDb.prepare('SELECT id, username, password_hash, created_at FROM users').all();
  const connections = sqliteDb.prepare('SELECT * FROM connections').all();
  const savedQueries = sqliteDb.prepare('SELECT * FROM saved_queries').all();

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    const userMap = new Map();
    for (const user of users) {
      const [result] = await connection.execute(
        'INSERT INTO users (username, password_hash, created_at) VALUES (?, ?, ?)',
        [user.username, user.password_hash, user.created_at]
      );
      userMap.set(user.id, result.insertId);
    }

    for (const conn of connections) {
      await connection.execute(
        'INSERT INTO connections (user_id, name, host, port, username, password, database_name, `ssl`, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [
          userMap.get(conn.user_id) || conn.user_id,
          conn.name,
          conn.host,
          conn.port || 3306,
          conn.username,
          conn.password,
          conn.database_name || '',
          conn.ssl ? 1 : 0,
          conn.created_at
        ]
      );
    }

    for (const query of savedQueries) {
      await connection.execute(
        'INSERT INTO saved_queries (user_id, name, query_text, created_at) VALUES (?, ?, ?, ?)',
        [userMap.get(query.user_id) || query.user_id, query.name, query.query_text, query.created_at]
      );
    }

    await connection.commit();
  } catch (err) {
    await connection.rollback();
    throw err;
  } finally {
    connection.release();
    sqliteDb.close();
  }
}

async function initialize() {
  await ensureSchema();
  await migrateFromSqliteIfNeeded();
}

function getUserCount() {
  return pool.query('SELECT COUNT(*) as count FROM users').then(([rows]) => rows[0].count);
}

function createUser(username, email, password) {
  const hash = bcrypt.hashSync(password, 10);
  return pool
    .query('INSERT INTO users (username, email, password_hash) VALUES (?, ?, ?)', [
      username,
      email.toLowerCase(),
      hash
    ])
    .then(([result]) => result.insertId);
}

function getUser(username) {
  return pool.query('SELECT * FROM users WHERE username = ?', [username]).then(([rows]) => rows[0] || null);
}

function getUserById(id) {
  return pool
    .query('SELECT id, username, email, email_verified_at, created_at FROM users WHERE id = ?', [id])
    .then(([rows]) => rows[0] || null);
}

function getUserByEmail(email) {
  return pool
    .query('SELECT * FROM users WHERE email = ?', [String(email).toLowerCase()])
    .then(([rows]) => rows[0] || null);
}

async function setUserEmail(userId, email) {
  const normalizedEmail = String(email).trim().toLowerCase();
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    await connection.execute('UPDATE users SET email = ?, email_verified_at = NULL WHERE id = ?', [
      normalizedEmail,
      userId
    ]);
    await connection.execute(
      'UPDATE email_verification_tokens SET consumed_at = NOW() WHERE user_id = ? AND consumed_at IS NULL',
      [userId]
    );
    await connection.commit();
  } catch (err) {
    await connection.rollback();
    throw err;
  } finally {
    connection.release();
  }
  return getUserById(userId);
}

async function createEmailVerificationToken(userId, email, tokenHash, expiresAt) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    await connection.execute(
      'UPDATE email_verification_tokens SET consumed_at = NOW() WHERE user_id = ? AND consumed_at IS NULL',
      [userId]
    );
    await connection.execute(
      'INSERT INTO email_verification_tokens (user_id, email, token_hash, expires_at) VALUES (?, ?, ?, ?)',
      [userId, String(email).toLowerCase(), tokenHash, expiresAt]
    );
    await connection.commit();
  } catch (err) {
    await connection.rollback();
    throw err;
  } finally {
    connection.release();
  }
}

async function getEmailVerificationRetryAfter(userId, cooldownSeconds) {
  const [rows] = await pool.execute(
    `SELECT GREATEST(0, ? - TIMESTAMPDIFF(SECOND, created_at, NOW())) AS retry_after
     FROM email_verification_tokens
     WHERE user_id = ?
       AND consumed_at IS NULL
     ORDER BY created_at DESC
     LIMIT 1`,
    [cooldownSeconds, userId]
  );
  return rows.length > 0 ? Number(rows[0].retry_after) : 0;
}

function invalidateEmailVerificationTokens(userId) {
  return pool.query(
    'UPDATE email_verification_tokens SET consumed_at = NOW() WHERE user_id = ? AND consumed_at IS NULL',
    [userId]
  );
}

async function consumeEmailVerificationToken(tokenHash) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [rows] = await connection.execute(
      `SELECT evt.id, evt.user_id, evt.email
       FROM email_verification_tokens evt
       WHERE evt.token_hash = ?
         AND evt.consumed_at IS NULL
         AND evt.expires_at > NOW()
       FOR UPDATE`,
      [tokenHash]
    );

    if (rows.length === 0) {
      await connection.rollback();
      return null;
    }

    const token = rows[0];
    await connection.execute('UPDATE users SET email = ?, email_verified_at = NOW() WHERE id = ?', [
      token.email,
      token.user_id
    ]);
    await connection.execute('UPDATE email_verification_tokens SET consumed_at = NOW() WHERE id = ?', [
      token.id
    ]);
    await connection.commit();
    return getUserById(token.user_id);
  } catch (err) {
    await connection.rollback();
    throw err;
  } finally {
    connection.release();
  }
}

function verifyPassword(plainPassword, hash) {
  return bcrypt.compareSync(plainPassword, hash);
}

function addConnection(userId, data) {
  const dbType = data.db_type || detectDbType(data.host, data.database) || 'mysql';
  return pool
    .query(
      'INSERT INTO connections (user_id, name, host, port, username, password, database_name, `ssl`, db_type) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [
        userId,
        data.name,
        data.host,
        data.port || (dbType === 'postgres' ? 5432 : 3306),
        data.user,
        data.password,
        data.database || '',
        data.ssl ? 1 : 0,
        dbType
      ]
    )
    .then(([result]) => result.insertId);
}

function getUserConnections(userId) {
  return pool
    .query('SELECT * FROM connections WHERE user_id = ? ORDER BY created_at DESC', [userId])
    .then(([rows]) => rows);
}

function getConnectionById(userId, connId) {
  return pool
    .query('SELECT * FROM connections WHERE id = ? AND user_id = ?', [connId, userId])
    .then(([rows]) => rows[0] || null);
}

function updateConnection(userId, connId, data) {
  const dbType = data.db_type || 'mysql';
  return pool.query(
    'UPDATE connections SET name = ?, host = ?, port = ?, username = ?, password = ?, database_name = ?, `ssl` = ?, db_type = ? WHERE id = ? AND user_id = ?',
    [
      data.name,
      data.host,
      data.port || (dbType === 'postgres' ? 5432 : 3306),
      data.user,
      data.password,
      data.database || '',
      data.ssl ? 1 : 0,
      dbType,
      connId,
      userId
    ]
  );
}

function deleteConnection(userId, connId) {
  return pool.query('DELETE FROM connections WHERE id = ? AND user_id = ?', [connId, userId]);
}

function saveQuery(userId, name, queryText) {
  return pool.query('INSERT INTO saved_queries (user_id, name, query_text) VALUES (?, ?, ?)', [
    userId,
    name,
    queryText
  ]);
}

function getSavedQueries(userId) {
  return pool
    .query('SELECT * FROM saved_queries WHERE user_id = ? ORDER BY created_at DESC', [userId])
    .then(([rows]) => rows);
}

function deleteSavedQuery(userId, queryId) {
  return pool.query('DELETE FROM saved_queries WHERE id = ? AND user_id = ?', [queryId, userId]);
}

function parseConnectionString(str) {
  if (!str) return null;
  str = str.trim();

  const parseParams = (query) => {
    const params = {};
    if (!query) return params;
    query.split('&').forEach((p) => {
      const eq = p.indexOf('=');
      if (eq !== -1) {
        params[p.slice(0, eq)] = decodeURIComponent(p.slice(eq + 1));
      }
    });
    return params;
  };

  // jdbc:postgresql:// or jdbc:mysql://
  const jdbcMatch = str.match(/^jdbc:(postgresql|postgres|mysql):\/\/([^:/]+):?(\d+)?\/([^?]*)(?:\?(.*))?$/i);
  if (jdbcMatch) {
    const type = jdbcMatch[1].toLowerCase() === 'mysql' ? 'mysql' : 'postgres';
    const params = parseParams(jdbcMatch[5]);
    return {
      db_type: type,
      user: params.user || '',
      password: params.password || '',
      host: jdbcMatch[2],
      port: jdbcMatch[3] || (type === 'postgres' ? '5432' : '3306'),
      database: decodeURIComponent(jdbcMatch[4] || ''),
      ssl: !!(params.sslmode && params.sslmode !== 'disable')
    };
  }

  // postgres:// / postgresql:// / mysql://
  const uriMatch = str.match(
    /^(postgresql|postgres|mysql):\/\/(?:([^:@]+)(?::([^@]*))?@)?([^:/]+):?(\d+)?\/([^?]*)(?:\?(.*))?$/i
  );
  if (uriMatch) {
    const type = uriMatch[1].toLowerCase() === 'mysql' ? 'mysql' : 'postgres';
    const params = parseParams(uriMatch[7]);
    return {
      db_type: type,
      user: decodeURIComponent(uriMatch[2] || ''),
      password: decodeURIComponent(uriMatch[3] || ''),
      host: uriMatch[4],
      port: uriMatch[5] || (type === 'postgres' ? '5432' : '3306'),
      database: decodeURIComponent(uriMatch[6] || ''),
      ssl: !!(params.sslmode && params.sslmode !== 'disable')
    };
  }

  // simple user:pass@host:port/db
  const simpleMatch = str.match(/^([^:@]+):([^@]+)@([^:/]+):?(\d+)?\/(.+)$/);
  if (simpleMatch)
    return {
      db_type: 'mysql',
      user: decodeURIComponent(simpleMatch[1]),
      password: decodeURIComponent(simpleMatch[2]),
      host: simpleMatch[3],
      port: simpleMatch[4] || '3306',
      database: decodeURIComponent(simpleMatch[5]),
      ssl: false
    };

  return null;
}

function detectDbType(_host, _database) {
  return 'mysql';
}

module.exports = {
  initialize,
  testInternalConnection,
  getUserCount,
  createUser,
  getUser,
  getUserById,
  getUserByEmail,
  setUserEmail,
  verifyPassword,
  createEmailVerificationToken,
  getEmailVerificationRetryAfter,
  invalidateEmailVerificationTokens,
  consumeEmailVerificationToken,
  addConnection,
  getUserConnections,
  getConnectionById,
  updateConnection,
  deleteConnection,
  saveQuery,
  getSavedQueries,
  deleteSavedQuery,
  parseConnectionString,
  detectDbType
};
