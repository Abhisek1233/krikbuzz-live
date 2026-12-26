/**
 * Broadcast bus interface.
 * - MemoryBus for single-instance runs
 * - RedisBus (pub/sub via ioredis) for multi-instance G1 scaling
 */

/**
 * Single-instance in-memory broadcast bus.
 */
export function createMemoryBus() {
  const listeners = new Set();

  return {
    mode: 'memory',
    subscribe(handler) {
      listeners.add(handler);
      return () => listeners.delete(handler);
    },
    async publish(matchId, payload) {
      for (const handler of listeners) {
        handler(matchId, payload);
      }
    },
    async close() {
      listeners.clear();
    },
  };
}

/**
 * Multi-instance Redis pub/sub bus using two dedicated ioredis connections.
 * @param {import('ioredis').default} pubClient
 * @param {import('ioredis').default} subClient
 * @param {string} [channel]
 */
export function createRedisBus(pubClient, subClient, channel = 'krikbuzz:events') {
  const listeners = new Set();

  const onMessage = (ch, raw) => {
    if (ch !== channel) return;
    try {
      const { matchId, payload } = JSON.parse(raw);
      for (const handler of listeners) {
        handler(matchId, payload);
      }
    } catch (err) {
      console.error('[redis-bus] invalid message:', err.message);
    }
  };

  subClient.on('message', onMessage);
  subClient.subscribe(channel).catch((err) => {
    console.error('[redis-bus] subscribe error:', err.message);
  });

  return {
    mode: 'redis',
    subscribe(handler) {
      listeners.add(handler);
      return () => listeners.delete(handler);
    },
    async publish(matchId, payload) {
      await pubClient.publish(channel, JSON.stringify({ matchId, payload }));
    },
    async close() {
      subClient.off('message', onMessage);
      listeners.clear();
      await subClient.unsubscribe(channel).catch(() => {});
    },
  };
}
