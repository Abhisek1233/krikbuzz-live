# Krikbuzz Live

A real-time cricket match centre with ball-by-ball WebSocket replay, over predictions, a live numeric leaderboard, moderated fan chat, intent-only **Ask the Match**, and a **daytime liquid-glass PWA** served from a single origin.

## Highlights

- **Single origin:** One Node + Express service serves the built React app, `/api/*`, and native `ws` WebSockets at `/ws`.
- **Pure scoring engine:** Cricket rules (`applyBall`) and prediction scoring (`scorePrediction`) live in `packages/shared` and run identically on server and web.
- **Exact join-then-replay:** Reconnecting fans receive every missed ball once, strictly in order, with zero gaps or duplicates — plus a `"While you were away"` summary.
- **No invented numbers:** The LLM never computes or supplies a number. Ask the Match parses intent only (validated by `zod` against the squads), code queries stored balls and computes every figure, and commentary/summaries are guarded by number/name checks with verified template fallbacks.
- **Daytime liquid-glass UI:** Built strictly on the 10-token cricket-ground palette (`chalk`, `white`, `sky`, `blue`, `grass`, `grey`, `line`, `ink`, `brick`, `amber`) using translucent glass layers, specular rims, `Barlow Condensed` + `Source Sans 3`, and tabular numbers.
- **Scaling & Bonus ready:** Optional Redis pub/sub bus, renewable leader lock, and sliding-window rate limiter (`REDIS_URL`), plus G2 innings summaries, Web Push wicket alerts (VAPID), offline PWA scorecard with saved timestamp, and Web Speech API voice input for Ask.

> **Design Note:** The original build plan PDF prohibits glass effects and gradients. This repository intentionally implements a **liquid-glass UI** per explicit user directive while strictly retaining the 10-token daytime cricket palette, typography, tabular numbers, zero emoji icons, zero marketing slogans, zero purple/neon, and full WCAG accessibility.

## Quick Setup (Local)

```bash
# 1. Install all workspace dependencies
npm install --workspaces --include-workspace-root

# 2. Configure environment variables
cp .env.example .env
# Edit .env with your DATABASE_URL, JWT_SECRET, ADMIN_EMAIL, and ADMIN_PASSWORD

# 3. Run database migrations
npm run migrate

# 4. Build the React web app
npm run build

# 5. Start the single-origin server (web + /api + /ws)
npm start
```

Or run PostgreSQL, Redis, and Krikbuzz Live together with Docker Compose:

```bash
docker compose up --build
```

## Architecture

```mermaid
flowchart LR
  S["Ball simulator / Admin simulate"] --> E["Single-writer engine"]
  E --> D[("PostgreSQL")]
  D --> B["Broadcast bus (Memory or Redis)"]
  B --> H["WebSocket hub (/ws)"]
  H --> W["Fans (React PWA)"]
  W --> A["REST API (/api)"]
  A --> D
  E --> C["Commentary queue"]
  C --> L["LLM (Gemini / Groq)"]
  C --> B
```

Fixed write order for every delivery:
1. Lock predictions for the over before the first delivery is created.
2. Assign monotonic `seq` inside a PostgreSQL transaction (never using DB sequences that can skip numbers).
3. Persist ball and updated match state atomically.
4. Settle completed overs (or void unbowled overs) idempotently.
5. Broadcast the ball message immediately on the bus.
6. Enqueue side-path commentary, innings summary, and wicket push notifications (a slow or hanging LLM never delays the score).

## Repository Layout

```text
krikbuzz-live/
  packages/shared/src/      Pure scoring engine, prediction rules, zod schemas, AI guards
  apps/server/
    migrations/             Ordered SQL migrations (001_init.sql, 002_summary_and_push.sql)
    src/
      config/               zod env validation
      db/                   pg pool & migration runner
      auth/                 signup/login/me, bcrypt, JWT, requireAuth, requireRole, rate limit
      matches/              snapshot, balls?since=, list, simulate, summary, restart recovery
      sim/                  outcome generator, single-writer engine, loop, leader lock
      realtime/             native ws hub (join-then-replay), Memory & Redis pub/sub bus
      predictions/          POST predictions, GET my picks, idempotent settle, leaderboard
      chat/                 persisted chat, 5/10s sliding window, Hinglish+LLM moderation
      ai/                   LLM client (Gemini/Groq), commentary queue, Ask, innings summary
      push/                 VAPID Web Push wicket alerts
  apps/web/src/             Liquid-glass React PWA, live-match hook, components, SW/manifest
  scripts/load-50.js        50-client WS fan-out and disconnect/replay test script
  docs/                     PROBLEM.md and BUILD.md
```

## API Contract

| Endpoint | Access | Notes |
| --- | --- | --- |
| `GET /api/health` | Public | Returns exactly `{"status":"ok"}` |
| `POST /api/auth/signup` | Public | Returns `{token, user}`; `409` on duplicate email; always sets `role: "fan"` |
| `POST /api/auth/login` | Public | Returns `{token, user}`; `401` on invalid details; rate-limited |
| `GET /api/auth/me` | Signed in | Returns `{user}` |
| `GET /api/matches` | Public | Returns `{matches: [...]}` with live score summary |
| `GET /api/matches/:id` | Public | Snapshot: `{match, scorecard, lastSeq, openPrediction, recentBalls, commentary, summaries}` |
| `GET /api/matches/:id/balls?since=` | Public | Returns `{balls: [...]}` strictly ascending where `seq > since` |
| `WS /ws?matchId=&since=` | Public | Join-then-replay followed by live broadcasts |
| `POST /api/matches/:id/predictions` | Fan | Body `{bucket: "0-5"\|"6-10"\|"11+", innings?, over?}`; `201`, `409` dup/locked, `400` bad |
| `GET /api/matches/:id/predictions/me` | Signed in | User's recent prediction history |
| `GET /api/matches/:id/leaderboard` | Public | `{leaderboard: [{rank, userId, name, points, settled, exact, adjacent}]}` (numeric ints) |
| `GET /api/matches/:id/chat` | Public | Recent persisted chat messages |
| `POST /api/matches/:id/chat` | Signed in | Body `{text}` (also accepts `{body}`); `201`; `422` abuse or prompt injection; `429` over 5 msgs / 10 s |
| `POST /api/matches/:id/ask` | Signed in | `{answer, intent, facts, balls}` with supporting deliveries |
| `GET /api/matches/:id/summary` | Public | G2 innings summaries for current cycle |
| `POST /api/matches/:id/simulate` | Admin | Optional `{outcome}`; bowls one ball through the same single-writer queue (`401`/`403`) |
| `GET /api/push/vapid-public-key` | Public | `{enabled, publicKey}` |
| `POST /api/push/subscribe` | Public | Stores Web Push subscription when VAPID is configured |

## Choices Recorded

- **1-based overs:** Prediction targets and display overs (`1..5`) are 1-based.
- **Prediction scoring:** `10` points for exact bucket, `3` points for adjacent (`6-10` is adjacent to both `0-5` and `11+`), `0` otherwise.
- **Match length & tempo:** Default 5 overs a side, bowling every 2.5 s so a full match plays in a couple of minutes. When a match finishes, it restarts automatically with `cycle + 1` while `seq` continues monotonically upward.
- **Last-over prediction rule:** During the final over of innings 1, the open prediction target shifts to over 1 of innings 2.
- **Simulated outcomes:** `POST /api/matches/:id/simulate` accepts an optional `{outcome}` (`dot`, `1`, `2`, `3`, `4`, `6`, `wide`, `noball`, `bye`, `legbye`, `wicket`, `runout`) for deterministic verification.

## Walkthrough Answers

- **How does a reconnecting fan get missed balls?** The client connects with its `lastSeq`. The server joins the socket to the room with `live = false`, buffers incoming live events, replays stored balls strictly after `since` in paged batches of 500, flushes the buffer skipping `seq <= lastSent`, and flips `live = true` synchronously with zero `await` between flush and flip. The client also checks for skipped `seq` and repairs gaps over REST.
- **How do you stop invented stats?** Ask the Match asks the LLM only for strict JSON intent/parameters, validates with `zod`, confirms players exist in the squads, computes every number from stored PostgreSQL balls in code, and writes the sentence in code. Commentary and innings summaries verify every number and player surname against source data, falling back to templates on mismatch or timeout.
- **What breaks first at 100,000 fans?** One Node process fanning out ~500-byte frames to 100k sockets pushes ~50 MB per ball (~20 MB/s at 2.5 s/ball before commentary and chat), followed by reconnect storms hitting PostgreSQL and chat fan-out. Fixes in order: (1) horizontal hub instances behind a load balancer fed by Redis pub/sub, (2) in-memory recent-ball replay buffer and cached snapshot, (3) client reconnect jitter (already implemented), (4) batched/sampled chat, (5) dedicated worker services for simulator and AI jobs.

## Verification & Measured Numbers

Run checks:

```bash
npm run lint
npm test
npm run build
BASE_URL=http://127.0.0.1:3000 npm run load
```

Real measured results on this machine (Node v22.13.1, PostgreSQL 19 on `127.0.0.1:5433`, single-instance memory bus):

- **ESLint:** `0` errors, `0` warnings
- **Vitest + Supertest:** `2` test files, `30/30` tests passed (`16` shared cricket/AI unit tests + `14` PostgreSQL/HTTP/WS contract tests)
- **Web production build (`vite build`):** `dist/index.html` (`1.08 kB`), CSS (`33.79 kB`, `7.13 kB` gzip), JS (`351.49 kB`, `101.74 kB` gzip)
- **50-client WebSocket fan-out (local `127.0.0.1:3000`):** `50/50` clients received live ball `#7` (`p50=27ms`, `p95=28ms`, `max=28ms`)
- **Disconnect/replay (local, 10 s drop):** recovered `4` missed balls after `#7` (`[8, 9, 10, 11]`), `contiguous=true`
- **Live Render HTTPS/WSS (`https://krikbuzz-live-hu37.onrender.com`, tested from India → US-East Ohio with Neon PostgreSQL + Upstash Redis TLS + Groq LLM):**
  - Run 1 (steady-state): `50/50` clients received ball `#31` (`22ms` spread from 1st to 50th client)
  - Run 2 (10 s drop/replay): `50/50` clients received ball `#52`, and reconnect replay recovered all `6` missed balls after `#52` (`[53, 54, 55, 56, 57, 58]`), `contiguous=true` (WAN end-to-end `p50=1788ms`, `p95=2497ms`, `max=2499ms` — includes DB transaction timestamp delta + India→Ohio RTT + 50 concurrent TLS sockets on free tier)
