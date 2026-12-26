import crypto from 'node:crypto';

/**
 * In-memory single-instance leader lock (always acquired).
 */
export function createMemoryLeaderLock() {
  return {
    isLeader: true,
    id: 'memory-leader',
    async acquire() {
      return true;
    },
    async renew() {
      return true;
    },
    async release() {
      return true;
    },
  };
}

/**
 * Renewable Redis leader lock for multi-instance deployments (G1).
 * Only the holder runs the ball simulator loop so multiple instances
 * never emit duplicate balls or skip sequence numbers.
 *
 * @param {import('ioredis').default} redis
 * @param {string} lockKey
 * @param {number} [ttlMs]
 */
export function createRedisLeaderLock(redis, lockKey = 'krikbuzz:sim:leader', ttlMs = 10_000) {
  const token = crypto.randomUUID();
  let holding = false;

  const renewScript = `
    if redis.call("GET", KEYS[1]) == ARGV[1] then
      return redis.call("PEXPIRE", KEYS[1], ARGV[2])
    else
      return 0
    end
  `;

  const releaseScript = `
    if redis.call("GET", KEYS[1]) == ARGV[1] then
      return redis.call("DEL", KEYS[1])
    else
      return 0
    end
  `;

  return {
    id: token,
    get isLeader() {
      return holding;
    },
    async acquire() {
      if (holding) return this.renew();
      const res = await redis.set(lockKey, token, 'PX', ttlMs, 'NX');
      holding = res === 'OK';
      return holding;
    },
    async renew() {
      if (!holding) return this.acquire();
      const res = await redis.eval(renewScript, 1, lockKey, token, String(ttlMs));
      holding = res === 1;
      return holding;
    },
    async release() {
      if (!holding) return true;
      await redis.eval(releaseScript, 1, lockKey, token);
      holding = false;
      return true;
    },
  };
}
