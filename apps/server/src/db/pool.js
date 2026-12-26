import pg from 'pg';

const { Pool } = pg;

/**
 * Creates a PostgreSQL connection pool using the supplied URL.
 * @param {string} connectionString
 */
export function createPool(connectionString) {
  const pool = new Pool({
    connectionString,
    max: 20,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 5000,
  });

  pool.on('error', (err) => {
    console.error('[db] unexpected pool error:', err.message);
  });

  return pool;
}
