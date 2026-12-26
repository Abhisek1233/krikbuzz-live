import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { createRequireAuth, requireRole } from './auth/middleware.js';
import { createAuthRouter } from './auth/routes.js';
import { createMatchesRouter } from './matches/routes.js';
import { createPredictionsRouter } from './predictions/routes.js';
import { createChatRouter } from './chat/routes.js';
import { createPushRouter } from './push/routes.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const defaultWebDist = path.resolve(__dirname, '../../web/dist');

/**
 * Builds the Express application serving /api/* and the built React web app
 * from a single origin.
 */
export function createApp({
  pool,
  env,
  bus,
  engine,
  leaderLock,
  askService,
  chatRateLimiter,
  chatModerator,
  pushService,
  webDistDir = defaultWebDist,
}) {
  const app = express();
  app.disable('x-powered-by');
  // Respect single reverse proxy hop (Render / Railway / Fly) so rate limits see real client IPs
  app.set('trust proxy', 1);
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    next();
  });
  app.use(express.json({ limit: '128kb' }));

  const requireAuth = createRequireAuth(env.JWT_SECRET);

  // Contract: GET /api/health returns exactly {"status":"ok"}
  app.get('/api/health', (_req, res) => {
    res.setHeader('Content-Type', 'application/json');
    res.status(200).send('{"status":"ok"}');
  });

  // Auth routes
  app.use('/api/auth', createAuthRouter({ pool, env, requireAuth }));

  // Match, predictions, leaderboard, chat, ask, simulate routes
  app.use(
    '/api/matches',
    createMatchesRouter({
      pool,
      env,
      engine,
      leaderLock,
      askService,
      requireAuth,
      requireRole,
    })
  );
  app.use('/api/matches/:id', createPredictionsRouter({ pool, requireAuth }));
  app.use(
    '/api/matches/:id',
    createChatRouter({
      pool,
      bus,
      requireAuth,
      rateLimiter: chatRateLimiter,
      moderator: chatModerator,
    })
  );

  // Optional Web Push routes (Phase 11)
  app.use('/api/push', createPushRouter({ pool, pushService }));

  // Return 404 JSON for unknown API routes (never fall through to index.html)
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API route not found' });
  });

  // Serve built React app on the exact same origin
  if (fs.existsSync(webDistDir)) {
    app.use(
      express.static(webDistDir, {
        index: false,
        setHeaders(res, filePath) {
          if (filePath.endsWith('sw.js')) {
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
          }
        },
      })
    );

    app.get('*', (_req, res) => {
      res.sendFile(path.join(webDistDir, 'index.html'));
    });
  } else {
    app.get('/', (_req, res) => {
      res
        .status(200)
        .send(
          '<!doctype html><html><head><title>Krikbuzz Live</title></head><body><h1>Krikbuzz Live API is running</h1><p>Build apps/web to serve the match centre UI.</p></body></html>'
        );
    });
  }

  // Centralised error handler
  app.use((err, _req, res, _next) => {
    if (err.type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'Invalid JSON request body' });
    }
    console.error('[server] unhandled error:', err);
    return res.status(500).json({ error: 'Internal server error' });
  });

  return app;
}
