import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { Router } from 'express';
import { loginSchema, signupSchema } from '@krikbuzz/shared';
import { createLoginRateLimiter } from './rateLimit.js';

const BCRYPT_ROUNDS = 10;

function signToken(user, jwtSecret, jwtExpiresIn) {
  return jwt.sign(
    {
      email: user.email,
      name: user.name,
      role: user.role,
    },
    jwtSecret,
    {
      subject: String(user.id),
      expiresIn: jwtExpiresIn,
    }
  );
}

/**
 * Auth router: signup (always creates 'fan', ignoring client role), login, and /me.
 * @param {{ pool: import('pg').Pool, env: Object, requireAuth: Function }} deps
 */
export function createAuthRouter({ pool, env, requireAuth }) {
  const router = Router();
  const loginRateLimit = createLoginRateLimiter({
    maxAttempts: env.NODE_ENV === 'test' ? 100 : 12,
    windowMs: 60_000,
  });

  router.post('/signup', async (req, res, next) => {
    try {
      const parsed = signupSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          error: parsed.error.issues[0]?.message ?? 'Invalid signup input',
          issues: parsed.error.issues,
        });
      }

      const { email, password, name } = parsed.data;
      const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);

      // Explicitly force 'fan' role regardless of any role field in req.body
      const { rows } = await pool.query(
        `INSERT INTO users (email, password_hash, name, role)
         VALUES ($1, $2, $3, 'fan')
         ON CONFLICT (email) DO NOTHING
         RETURNING id::int AS id, email, name, role`,
        [email, passwordHash, name]
      );

      if (rows.length === 0) {
        return res.status(409).json({ error: 'An account with this email already exists' });
      }

      const user = rows[0];
      const token = signToken(user, env.JWT_SECRET, env.JWT_EXPIRES_IN);
      return res.status(201).json({ token, user });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/login', loginRateLimit, async (req, res, next) => {
    try {
      const parsed = loginSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          error: parsed.error.issues[0]?.message ?? 'Invalid login input',
        });
      }

      const { email, password } = parsed.data;
      const { rows } = await pool.query(
        `SELECT id::int AS id, email, password_hash, name, role
         FROM users
         WHERE email = $1`,
        [email]
      );

      if (rows.length === 0) {
        return res.status(401).json({ error: 'Invalid email or password' });
      }

      const row = rows[0];
      const ok = await bcrypt.compare(password, row.password_hash);
      if (!ok) {
        return res.status(401).json({ error: 'Invalid email or password' });
      }

      const user = { id: row.id, email: row.email, name: row.name, role: row.role };
      const token = signToken(user, env.JWT_SECRET, env.JWT_EXPIRES_IN);
      return res.status(200).json({ token, user });
    } catch (err) {
      return next(err);
    }
  });

  router.get('/me', requireAuth, (req, res) => {
    return res.status(200).json({ user: req.user });
  });

  return router;
}
