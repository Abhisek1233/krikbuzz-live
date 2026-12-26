/**
 * Sliding-window chat rate limiter: 5 messages per 10 seconds per user.
 * Supports both single-instance memory and multi-instance Redis sorted sets (G1).
 */

const MAX_MESSAGES = 5;
const WINDOW_MS = 10_000;

export function createMemoryChatRateLimiter({
  maxMessages = MAX_MESSAGES,
  windowMs = WINDOW_MS,
} = {}) {
  const history = new Map();

  return {
    mode: 'memory',
    async check(userId) {
      const key = String(userId);
      const now = Date.now();
      const cutoff = now - windowMs;
      const list = (history.get(key) ?? []).filter((ts) => ts > cutoff);

      if (list.length >= maxMessages) {
        const retryAfter = Math.max(1, Math.ceil((list[0] + windowMs - now) / 1000));
        history.set(key, list);
        return { allowed: false, retryAfter };
      }

      list.push(now);
      history.set(key, list);
      return { allowed: true, retryAfter: 0 };
    },
  };
}

/**
 * Redis-backed sliding-window rate limiter using ZREMRANGEBYSCORE + ZADD.
 * @param {import('ioredis').default} redis
 */
export function createRedisChatRateLimiter(
  redis,
  { maxMessages = MAX_MESSAGES, windowMs = WINDOW_MS } = {}
) {
  return {
    mode: 'redis',
    async check(userId) {
      const key = `krikbuzz:chat:rl:${userId}`;
      const now = Date.now();
      const cutoff = now - windowMs;

      await redis.zremrangebyscore(key, 0, cutoff);
      const count = await redis.zcard(key);

      if (count >= maxMessages) {
        const oldest = await redis.zrange(key, 0, 0, 'WITHSCORES');
        const oldestTs = oldest.length >= 2 ? Number(oldest[1]) : now;
        const retryAfter = Math.max(1, Math.ceil((oldestTs + windowMs - now) / 1000));
        return { allowed: false, retryAfter };
      }

      const member = `${now}:${Math.random().toString(36).slice(2, 8)}`;
      await redis.zadd(key, now, member);
      await redis.pexpire(key, windowMs + 1000);
      return { allowed: true, retryAfter: 0 };
    },
  };
}
