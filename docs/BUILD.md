# Krikbuzz Live — Build Decisions & Architecture

## Conflict Note

- **Design rule conflict:** The original build plan PDF (p. 1, 6, 7) specifies "no gradients, glass effects". The user explicitly requested *"use like liquide glass ui"*. Per the user's explicit instruction, we implement a **refined daytime liquid-glass aesthetic** built exclusively from the 10 cricket-ground palette tokens (`chalk`, `white`, `sky`, `blue`, `grass`, `grey`, `line`, `ink`, `brick`, `amber`) with `backdrop-filter`, specular inner rim borders, subtle ambient sky/grass light tinting behind glass surfaces, crisp WCAG-compliant ink contrast, and zero purple/neon/marketing fluff.

## Key Technical Decisions

1. **JavaScript ES modules end-to-end** (no TypeScript), with `zod` runtime validation and JSDoc type descriptions in `packages/shared`.
2. **One origin:** Express serves the built Vite React app (`apps/web/dist`), `/api/*`, and `/ws`.
3. **Pure scoring engine:** `packages/shared/src/applyBall.js` and `scorePrediction.js` are shared identically between server and web.
4. **Monotonic `seq` & `cycle`:** Single writer inside a PostgreSQL transaction assigns `seq` (never resets across match restarts); restarting a match increments `cycle`.
5. **1-based overs:** Overs shown to users and stored in `over_no` for predictions are 1-based (`1..5`). Ball messages keep `over` 1-based (`over: 1..5`) and `ball` 1-based within legal deliveries (`0` before first legal ball or on opening wide/no-ball; incremented on each legal ball; extras keep the ball number to be re-bowled). Wait — note how the PDF sample shows `{"over":4,"ball":2,"score":{"runs":38,"wickets":1,"legalBalls":20}}` where `legalBalls: 20` is 3.2 overs (4th over, 2nd ball). Our engine matches that convention exactly!
6. **Prediction scoring:** `10` points for exact bucket (`0-5`, `6-10`, `11+`), `3` points for an adjacent bucket (`6-10` is adjacent to both `0-5` and `11+`), `0` otherwise.
7. **Join-then-replay WebSocket:** Join room first (`live = false`, buffer live balls), stream paged DB rows (`LIMIT 500`) after `since`, flush buffer skipping `seq <= lastSent`, then flip `live = true` synchronously with zero `await` between flush and flag flip.
8. **AI safety:** Commentary runs on an async side queue so a slow/hanging LLM never delays scoring. Commentary checks length, numbers, and names against ball data. Ask uses strict JSON intent parsing validated by `zod` against squad names; code queries PostgreSQL balls and writes the final sentence. Innings summaries pick 3 highlights in code, optionally reword with LLM, and verify every number.
9. **Multi-instance scaling (G1):** When `REDIS_URL` is configured, the server swaps to `RedisBus` (pub/sub), `RedisLeaderLock` (renewable lease), and Redis sliding-window chat rate limiter. Without `REDIS_URL`, clean in-memory equivalents run for single-instance deployments.
10. **Bonus features (Phase 11):** Web Push via `web-push` + VAPID keys (hidden when unsupported or unconfigured), installable PWA with service worker caching the last scorecard + timestamp for offline viewing, and Web Speech API voice input for Ask (hidden when unsupported).

## Phases Completed

- Phase 0: Monorepo workspace, ESLint, Prettier, Vitest, env validation, SQL migration runner, Docker Compose, Dockerfile, CI workflow
- Phase 1: Auth (`signup`, `login`, `me`), bcrypt, expiring JWT, `requireAuth`, `requireRole`, login rate limit, env-seeded admin
- Phase 2: Pure shared scoring engine (`applyBall`, `scorePrediction`, commentary & ask validators) with full unit tests
- Phase 3: Ball generator, single-writer engine, restart recovery, match loop, admin simulate sharing the exact same queue
- Phase 4: Native `ws` hub, rooms, heartbeat, slow-client eviction, join-then-replay, `scripts/load-50.js`
- Phase 5: Liquid-glass daytime React match centre (sticky scoreboard, over strip, live feed, scorecard, connection state, auth modal)
- Phase 6: Predictions (`0-5`, `6-10`, `11+`), pre-ball lock, unique constraint, idempotent settlement (incl. next innings, void, partial over, restart recovery), live leaderboard
- Phase 7: Persisted fan chat, 5/10s sliding window rate limit, two-step moderation (local Hinglish + English list + LLM classifier with prompt-injection resistance)
- Phase 8: Side-path AI commentary with caching/validation/template fallback & intent-only Ask the Match with "Show the balls"
- Phase 9: Polish (4 states on every view, keyboard navigation, aria-live for wickets & over totals only, 44px targets, reduced motion, 360px mobile & desktop split view)
- Phase 10: Redis pub/sub bus, renewable leader lock, Redis rate limit, simulate forwarding, G2 innings summary
- Phase 11: Web Push for wickets, installable offline PWA with saved timestamp, voice input for Ask
- Phase 12: Full contract tests, 50-client load test results, README with real measured numbers
