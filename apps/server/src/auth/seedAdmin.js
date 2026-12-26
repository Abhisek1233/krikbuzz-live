import bcrypt from 'bcrypt';

/**
 * Seeds the admin account from environment variables idempotently.
 * @param {import('pg').Pool} pool
 * @param {{ ADMIN_EMAIL: string, ADMIN_PASSWORD: string, ADMIN_NAME: string }} env
 */
export async function seedAdmin(pool, env) {
  const email = env.ADMIN_EMAIL.toLowerCase();
  const passwordHash = await bcrypt.hash(env.ADMIN_PASSWORD, 10);

  await pool.query(
    `INSERT INTO users (email, password_hash, name, role)
     VALUES ($1, $2, $3, 'admin')
     ON CONFLICT (email) DO NOTHING`,
    [email, passwordHash, env.ADMIN_NAME]
  );
}
