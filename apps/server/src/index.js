import http from 'node:http';
import Redis from 'ioredis';
import { loadEnv } from './config/env.js';
import { createPool } from './db/pool.js';
import { runMigrations } from './db/migrate.js';
import { seedAdmin } from './auth/seedAdmin.js';
import { ensureDemoMatch } from './matches/seedDemo.js';
import { createMemoryBus, createRedisBus } from './realtime/bus.js';
import { createWsHub } from './realtime/hub.js';
import { createMemoryLeaderLock, createRedisLeaderLock } from './sim/leaderLock.js';
import { createMatchEngine } from './sim/engine.js';
import { createSimulatorLoop } from './sim/loop.js';
import {
  getLeaderboard,
  settlePredictionsForOver,
  settleUnsettledPredictions,
} from './predictions/settle.js';
import {
  createMemoryChatRateLimiter,
  createRedisChatRateLimiter,
} from './chat/rateLimit.js';
import { createChatModerator } from './chat/moderation.js';
import { createLlmClient } from './ai/llmClient.js';
import { createCommentaryQueue } from './ai/commentary.js';
import { createAskService } from './ai/ask.js';
import { createSummaryService } from './ai/summary.js';
import { createPushService } from './push/service.js';
import { createApp } from './app.js';

async function main() {
  const env = loadEnv();
  const pool = createPool(env.DATABASE_URL);

  await runMigrations(pool);
  await seedAdmin(pool, env);
  await ensureDemoMatch(pool, env);
  await settleUnsettledPredictions(pool, env.DEMO_MATCH_ID);

  // Optional Redis setup for G1 multi-instance scaling
  let redisPub = null;
  let redisSub = null;
  let redisCmd = null;
  let bus;
  let leaderLock;
  let chatRateLimiter;

  if (env.REDIS_URL) {
    // Upstash and managed TLS Redis hosts require TLS (even if redis:// was pasted without the extra 's')
    const rawRedisUrl = env.REDIS_URL.trim().replace(/^redis:\/\/([^@]+@[^:/]*\.upstash\.io)/i, 'rediss://$1');
    const useTls = rawRedisUrl.toLowerCase().startsWith('rediss://');
    const makeRedisClient = (label) => {
      const client = new Redis(rawRedisUrl, {
        maxRetriesPerRequest: null,
        enableReadyCheck: false,
        family: 0,
        ...(useTls ? { tls: {} } : {}),
        retryStrategy(times) {
          return Math.min(times * 500, 5000);
        },
      });
      client.on('error', (err) => {
        console.error(`[redis:${label}] ${err.message}`);
      });
      return client;
    };

    redisPub = makeRedisClient('pub');
    redisSub = makeRedisClient('sub');
    redisCmd = makeRedisClient('cmd');
    bus = createRedisBus(redisPub, redisSub);
    leaderLock = createRedisLeaderLock(redisCmd, `krikbuzz:sim:leader:${env.DEMO_MATCH_ID}`);
    chatRateLimiter = createRedisChatRateLimiter(redisCmd);
    console.log(`[boot] Redis mode enabled (tls=${useTls}, pub/sub, leader lock, rate limit)`);
  } else {
    bus = createMemoryBus();
    leaderLock = createMemoryLeaderLock();
    chatRateLimiter = createMemoryChatRateLimiter();
    console.log('[boot] Single-instance memory mode');
  }

  const llmClient = createLlmClient(env);
  console.log(
    llmClient.isConfigured
      ? `[boot] LLM enabled (${llmClient.provider}:${llmClient.model})`
      : '[boot] LLM not configured — using verified template & keyword fallbacks'
  );

  const commentaryQueue = createCommentaryQueue({ pool, bus, llmClient });
  const askService = createAskService({ pool, llmClient });
  const summaryService = createSummaryService({ pool, llmClient });
  const pushService = createPushService({ pool, env });
  const chatModerator = createChatModerator({ llmClient });

  const engine = createMatchEngine({
    pool,
    bus,
    env,
    commentaryQueue,
    summaryService,
    pushService,
    settlePredictions: settlePredictionsForOver,
    getLeaderboard,
  });

  const app = createApp({
    pool,
    env,
    bus,
    engine,
    leaderLock,
    askService,
    chatRateLimiter,
    chatModerator,
    pushService,
  });

  const server = http.createServer(app);
  const wsHub = createWsHub({ server, pool, bus });
  const simLoop = createSimulatorLoop({ engine, leaderLock, env });

  server.listen(env.PORT, env.HOST, () => {
    console.log(`[boot] Krikbuzz Live listening on http://${env.HOST}:${env.PORT}`);
    simLoop.start();
  });

  const shutdown = async (signal) => {
    console.log(`[shutdown] received ${signal}`);
    engine.stop();
    commentaryQueue.stop();
    await simLoop.stop();
    await wsHub.close();
    await bus.close();
    await new Promise((resolve) => server.close(resolve));
    if (redisPub) redisPub.disconnect();
    if (redisSub) redisSub.disconnect();
    if (redisCmd) redisCmd.disconnect();
    await pool.end();
    process.exit(0);
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((err) => {
  console.error('[fatal] failed to start server:', err);
  process.exit(1);
});
