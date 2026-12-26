/**
 * Creates a lightweight in-memory login rate limiter keyed by IP + email.
 * @param {{ maxAttempts?: number, windowMs?: number }} [opts]
 */
export function createLoginRateLimiter({ maxAttempts = 12, windowMs = 60_000 } = {}) {
  const attempts = new Map();

  return function loginRateLimit(req, res, next) {
    const ip = req.ip || req.socket?.remoteAddress || 'unknown';
    const email = String(req.body?.email ?? '').toLowerCase();
    const key = `${ip}:${email}`;
    const now = Date.now();
    const cutoff = now - windowMs;

    const prev = (attempts.get(key) ?? []).filter((ts) => ts > cutoff);
    if (prev.length >= maxAttempts) {
      const retryAfter = Math.max(1, Math.ceil((prev[0] + windowMs - now) / 1000));
      res.set('Retry-After', String(retryAfter));
      return res.status(429).json({
        error: `Too many login attempts. Try again in ${retryAfter} s`,
        retryAfter,
      });
    }

    prev.push(now);
    attempts.set(key, prev);

    // Opportunistic cleanup to keep memory bounded
    if (attempts.size > 5000) {
      for (const [k, list] of attempts) {
        const fresh = list.filter((ts) => ts > cutoff);
        if (fresh.length === 0) attempts.delete(k);
        else attempts.set(k, fresh);
      }
    }

    return next();
  };
}
