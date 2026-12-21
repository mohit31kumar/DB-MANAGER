'use strict';

async function runInternalMigrations(pool, migrations) {
  const lockName = 'db_manager_internal_migrations';
  const [[lock]] = await pool.query('SELECT GET_LOCK(?, 30) AS acquired', [lockName]);
  if (Number(lock.acquired) !== 1) throw new Error('Could not acquire the internal migration lock.');

  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS internal_schema_migrations (
        id VARCHAR(191) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
        applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);
    const [rows] = await pool.query('SELECT id FROM internal_schema_migrations');
    const applied = new Set(rows.map((row) => row.id));

    for (const migration of migrations) {
      if (applied.has(migration.id)) continue;
      await migration.up(pool);
      await pool.execute('INSERT INTO internal_schema_migrations (id) VALUES (?)', [migration.id]);
    }
  } finally {
    await pool.query('SELECT RELEASE_LOCK(?)', [lockName]).catch(() => {});
  }
}

module.exports = { runInternalMigrations };
