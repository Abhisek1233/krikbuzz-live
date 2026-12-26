# Krikbuzz Live

A real-time cricket match centre engineered for under-second fan delivery, gapless WebSocket replay, live over predictions, moderated fan chat, and strictly grounded AI commentary and Q&A — served from a single origin.

**Live Demo:** [https://krikbuzz-live-hu37.onrender.com](https://krikbuzz-live-hu37.onrender.com)  
**Health Check:** [https://krikbuzz-live-hu37.onrender.com/api/health](https://krikbuzz-live-hu37.onrender.com/api/health)  
**Repository:** [https://github.com/Abhisek1233/krikbuzz-live](https://github.com/Abhisek1233/krikbuzz-live)

> Admin test credentials (`ADMIN_EMAIL` / `ADMIN_PASSWORD`) are shared privately with the organisers and are **never** stored in this repository.

---

## Key Capabilities

| Area | Implementation |
| --- | --- |
| **Auth & Roles (M1)** | Email/password signup & login with `bcrypt` hashing and expiring Bearer JWTs. Server enforces `fan` on signup (ignores client-supplied `role`) and restricts `/simulate` to `admin` (`401`/`403`). |
| **Live Feed & Scorecard (M2)** | Always-live `demo` match (5 overs/side, `2.5 s` tempo, auto-looping across cycles with monotonic `seq`). Pure cricket rules engine in `packages/shared` covers wides, no-balls, byes, leg byes, run outs, strike rotation, CRR, RRR, fall of wickets, and mid-over restart recovery. |
| **Realtime & Replay (M3)** | Native `ws` WebSocket hub at `/ws?matchId=&since=` with exact join-then-replay algorithm, keyset-paged DB replay (`LIMIT 500`), single JSON serialisation per fan-out, heartbeat ping/pong, slow-client eviction, REST gap repair, reconnect jitter, and `"While you were away"` missed-ball summary. |
| **Predictions & Leaderboard (M4)** | Next-over run buckets (`0-5`, `6-10`, `11+`), strict pre-first-ball locking using PostgreSQL transaction clock, `UNIQUE` constraint preventing double picks (`409`), idempotent settlement (`10` exact / `3` adjacent / `0` otherwise), voiding unbowled overs, and live-pushed numeric leaderboard (`::int` casts). |
| **Fan Chat & Moderation (M5)** | Persisted per-match chat broadcast live over WebSocket, `5 messages / 10 s` sliding-window rate limit (`429`), two-stage moderation (normalized English + Hinglish + zero-width Unicode + prompt-injection filter, then optional LLM classifier) returning `422`. Rendered strictly as plain text. |
| **Grounded AI (M6 & G2)** | Side-path commentary queue (never blocks ball writes) with caching and number/name validation against ball data. **Ask the Match** parses strict JSON intent only (`zod`-validated against squad rosters); code queries PostgreSQL and writes every sentence with expandable **"Show the balls"** evidence. **G2 innings summaries** pick 3 highlights in code with numeric guard and template fallback. |
| **Scaling (G1)** | Interchangeable bus, leader lock, and rate limiter: runs in-memory on a single node or automatically upgrades to **Redis pub/sub**, renewable **Redis leader lock**, and **Redis sorted-set rate limiting** when `REDIS_URL` is provided. |
| **Bonus Features** | **Web Push wicket alerts** (`web-push` + VAPID keys), **installable offline PWA** (`manifest.webmanifest` + `sw.js` preserving last scorecard, commentary, and saved timestamp), and **voice input for Ask** via the Web Speech API (hidden where unsupported). |
| **UI & Accessibility (M7)** | Mobile-first daytime **liquid-glass** interface built on the 10-token cricket-ground palette (`Barlow Condensed` + `Source Sans 3`, tabular numerals), safe-area-aware mobile bottom nav (`360px+`), desktop split view with pinned Fan Chat rail, full-width Over Worm chart, native `<dialog>` auth modal, loading/empty/error/offline states, keyboard tab/radio navigation, and centralized `aria-live="polite"` announcing wickets and over totals only. |

> **Design note:** The original build-plan PDF requested no glass effects or gradients. Per explicit project-owner directive, this build implements a restrained daytime liquid-glass aesthetic strictly confined to the 10-token cricket palette (`chalk`, `white`, `sky`, `blue`, `grass`, `grey`, `line`, `ink`, `brick`, `amber`) with no purple, neon, emoji icons, or marketing slogans.

---

## Architecture

```mermaid
flowchart LR
  S["Ball simulator / Admin simulate"] --> E["Single-writer engine"]
  E --> D[("PostgreSQL (Neon)")]
  D --> B["Broadcast bus (Memory / Redis pub-sub)"]
  B --> H["WebSocket hub (/ws)"]
  H --> W["Fans (React PWA)"]
  W --> A["REST API (/api)"]
  A --> D
  E --> C["Async commentary queue"]
  C --> L["LLM (Groq / Gemini)"]
  C --> B
```

### Fixed Write Order per Delivery
1. Lock predictions for the over inside PostgreSQL **before** the first delivery is inserted.
2. Compute the next monotonic `seq` inside a `FOR UPDATE` transaction (never using DB `SEQUENCE` objects that can skip numbers).
3. Persist the ball row (stamped with PostgreSQL `now()`) and updated match state atomically.
4. Settle completed overs (or void unbowled overs if an innings ends early) idempotently.
5. Publish the ball message immediately on the broadcast bus.
6. Enqueue side-path commentary, innings summary, and wicket push notifications asynchronously — a slow or hanging LLM never delays the score.

---

## Production Stack

| Layer | Technology |
| --- | --- |
| **Runtime & Language** | Node.js 22 (ES modules, JavaScript end-to-end with `zod` validation & JSDoc) |
| **Web Client** | React 19, Vite 6, Tailwind CSS v4 (`@tailwindcss/vite`), native WebSocket, Service Worker |
| **API & Realtime** | Express 4, native `ws` (`/ws`), single-origin static + API + WS hosting |
| **Database** | PostgreSQL (`pg`, ordered SQL migrations) — deployed on **Neon** |
| **Multi-instance Scaling** | Redis (`ioredis` TLS auto-enabled for managed hosts) — deployed on **Upstash** |
| **AI Provider** | Groq (`llama-3.1-8b-instant`) or Google Gemini (`gemini-2.0-flash`) behind one interface |
| **Push Notifications** | `web-push` with VAPID keys |
| **Deployment & CI** | Docker (`Dockerfile` + `docker-compose.yml`), **Render**, GitHub Actions (`.github/workflows/ci.yml`) |
| **Testing** | Vitest, Supertest, ESLint 9, Prettier, `scripts/load-50.js` |

---

## API Contract

| Endpoint | Access | Request / Response Contract |
| --- | --- | --- |
| `GET /api/health` | Public | Returns exactly `{"status":"ok"}` |
| `POST /api/auth/signup` | Public | `{name, email, password}` → `201 {token, user}`; `409` duplicate; always creates `role: "fan"` |
| `POST /api/auth/login` | Public | `{email, password}` → `200 {token, user}`; `401` invalid credentials; rate-limited |
| `GET /api/auth/me` | Signed in | `200 {user}` |
| `GET /api/matches` | Public | `200 {matches: [...]}` with current score summary |
| `GET /api/matches/:id` | Public | Current snapshot (`match`, `scorecard`, `lastSeq`, `openPrediction`, `recentBalls`, `commentary`, `summaries`) |
| `GET /api/matches/:id/balls?since=` | Public | `200 {balls: [...]}` strictly ascending where `seq > since` (clamped safely against invalid query inputs) |
| `WS /ws?matchId=&since=` | Public | Join-then-replay missed balls, then live `{"type":"ball","seq":...}` stream |
| `POST /api/matches/:id/predictions` | Fan | `{innings?, over?, bucket: "0-5"\|"6-10"\|"11+"}` → `201`; `409` duplicate or locked; `400` invalid |
| `GET /api/matches/:id/predictions/me` | Signed in | User's recent prediction history |
| `GET /api/matches/:id/leaderboard` | Public | `{leaderboard: [{rank, userId, name, points, settled, exact, adjacent}]}` (numeric integers) |
| `GET /api/matches/:id/chat` | Public | Recent persisted chat messages |
| `POST /api/matches/:id/chat` | Signed in | Accepts `{text}` or `{body}` → `201`; `422` abuse / prompt injection; `429` over 5 msgs / 10 s |
| `POST /api/matches/:id/ask` | Signed in | `{question}` → `200 {answer, intent, facts, balls}` |
| `GET /api/matches/:id/summary` | Public | G2 innings summaries for current cycle |
| `POST /api/matches/:id/simulate` | Admin | Optional `{outcome}` (`dot`, `1`–`6`, `wide`, `noball`, `bye`, `legbye`, `wicket`, `runout`); `401` no token; `403` fan |
| `GET /api/push/vapid-public-key` | Public | `{enabled, publicKey}` |
| `POST /api/push/subscribe` | Public | Persists Web Push subscription when VAPID keys are configured |

### Ball Event Shape (Identical in REST & WebSocket)

```json
{
  "type": "ball",
  "matchId": "demo",
  "seq": 412,
  "cycle": 3,
  "innings": 1,
  "over": 4,
  "ball": 2,
  "batter": "R. Sethi",
  "bowler": "K. Nair",
  "runs": { "bat": 4, "extra": 0 },
  "extraType": null,
  "wicket": null,
  "score": { "runs": 38, "wickets": 1, "legalBalls": 20 },
  "ts": 1798275600000
}
```

---

## Verified Test & Load Results

All numbers below are **real measured outputs**:

- **ESLint:** `0` errors, `0` warnings
- **Vitest + Supertest:** **`36/36` tests passed**
  - `16` pure cricket engine & AI guardrail unit tests (`packages/shared/test/engine.test.js`)
  - `20` PostgreSQL + HTTP + WebSocket contract & red-team tests (`apps/server/test/integration.test.js`) covering signup role enforcement, `401`/`403`, parallel prediction race (`201`/`409`), numeric leaderboard casts, mid-over restart sequence continuity, join-then-replay ordering, hanging-LLM non-blocking commentary, Hinglish/zero-width/prompt-injection `422`, chat `429`, `{text}` contract payload, malformed `?since=Infinity/-5/abc`, non-numeric JWT `sub`, and security headers.
- **Production Web Build (`vite build`):** `dist/index.html` (`1.10 kB`), CSS (`44.02 kB`, `8.43 kB` gzip), JS (`358.24 kB`, `103.46 kB` gzip)
- **50-Client WebSocket Load & Replay (`scripts/load-50.js`):**
  - **Local (`127.0.0.1:3000`):** `50/50` clients received live ball `#7` (`p50=27ms`, `p95=28ms`, `max=28ms`); `10 s` drop/replay recovered `[8, 9, 10, 11]`, `contiguous=true`.
  - **Live Render HTTPS/WSS (`https://krikbuzz-live-hu37.onrender.com`, tested India → US-East Ohio with Neon PostgreSQL + Upstash Redis TLS + Groq LLM):**
    - Steady-state run: `50/50` clients received ball `#31` (**`22ms` spread** from 1st to 50th client).
    - Drop/replay run (`10 s` disconnect): `50/50` received ball `#52`, and reconnect replay recovered all `6` missed balls (`[53, 54, 55, 56, 57, 58]`, `contiguous=true`). WAN end-to-end `p50=1788ms`, `p95=2497ms`, `max=2499ms` (includes PostgreSQL transaction `now()` timestamp delta + India→Ohio RTT + 50 concurrent TLS sockets on free tier).

---

## Walkthrough Answers

**1. How does a reconnecting fan receive every missed ball without gaps or duplicates?**  
The client keeps its highest `lastSeq` and connects to `/ws?matchId=demo&since=<lastSeq>`. The server joins the socket to the match room *first* (`live = false`, buffering live broadcasts), streams stored deliveries with `seq > since` in paged batches of `500`, flushes buffered live events skipping `seq <= lastSent`, and flips `live = true` synchronously with zero `await` between flush and flip. On the client, any skipped sequence triggers a REST gap-repair fetch (`/api/matches/:id/balls?since=`).

**2. How do you stop the AI from inventing stats?**  
For **Ask the Match**, the LLM only classifies the question into strict JSON (`intent`, `player`, `innings`). `zod` validates the output, players must exist in the match squads, code queries stored PostgreSQL balls and calculates every number, and code writes the final sentence with exact supporting deliveries attached. Unsupported or fabricated prompts return `"I can only answer from this match's ball data, and it does not cover that."`. For **commentary** and **innings summaries**, a validator rejects out-of-length text, unexpected numbers, or uninvolved player surnames and falls back to factual templates.

**3. What breaks first at 100,000 concurrent fans?**  
A single Node process fanning out ~500-byte JSON frames to 100k sockets pushes ~50 MB per ball (~20 MB/s at a 2.5 s cadence before commentary and chat), followed by reconnect storms hitting PostgreSQL and chat fan-out saturation. Scaling order:
1. Run multiple stateless WebSocket hub instances behind a load balancer fed by **Redis pub/sub** (already implemented).
2. Add an in-memory recent-ball replay ring buffer and cached snapshot response to keep reconnect storms off PostgreSQL.
3. Keep client reconnect jitter (already implemented).
4. Batch or sample high-velocity fan chat messages.
5. Split the ball simulator and AI commentary jobs into dedicated background workers.

---

## Design Decisions

- **1-based overs:** Display overs and prediction targets are 1-based (`1..5`).
- **Prediction scoring:** `10` points for exact bucket, `3` points for adjacent (`6-10` is adjacent to both `0-5` and `11+`), `0` otherwise.
- **Last-over prediction rule:** During the final over of innings 1, the open prediction target automatically advances to over 1 of innings 2.
- **Demo match looping:** Matches default to 5 overs/side (`MATCH_OVERS`) and bowl every `2.5 s` (`BALL_INTERVAL_MS`). On completion, the match restarts at `cycle + 1` while `seq` keeps incrementing monotonically forever.
- **Admin simulate payload:** `POST /api/matches/:id/simulate` accepts an optional `{outcome}` (`dot`, `1`, `2`, `3`, `4`, `6`, `wide`, `noball`, `bye`, `legbye`, `wicket`, `runout`) for deterministic verification and live demos.
- **Chat payload compatibility:** `POST /api/matches/:id/chat` accepts both `{text}` and `{body}` and returns both properties.

---

## Repository Structure

```text
krikbuzz-live/
├── packages/shared/
│   ├── src/                Pure scoring engine, prediction rules, zod schemas, AI guards
│   └── test/               Unit tests for cricket rules & AI validators
├── apps/server/
│   ├── migrations/         Ordered SQL migrations (001_init.sql, 002_summary_and_push.sql)
│   ├── src/
│   │   ├── config/         zod environment validation
│   │   ├── db/             pg pool & transactional migration runner
│   │   ├── auth/           signup, login, me, bcrypt, JWT, requireAuth, requireRole, rate limit
│   │   ├── matches/        list, snapshot, balls?since=, summary, simulate, restart recovery
│   │   ├── sim/            weighted generator, single-writer engine, loop, leader lock
│   │   ├── realtime/       native ws hub (join-then-replay), Memory & Redis pub/sub bus
│   │   ├── predictions/    submit, history, idempotent settlement, numeric leaderboard
│   │   ├── chat/           persisted chat, 5/10s sliding window, Hinglish+LLM moderation
│   │   ├── ai/             Groq/Gemini client, async commentary queue, Ask, innings summary
│   │   └── push/           VAPID Web Push wicket alerts
│   └── test/               PostgreSQL + HTTP + WebSocket contract & red-team tests
├── apps/web/
│   ├── public/             PWA manifest, icon, and service worker (offline + push)
│   └── src/                Liquid-glass React UI, useLiveMatch hook, components
├── scripts/load-50.js      50-client WS/WSS fan-out & disconnect/replay verification script
├── docs/                   PROBLEM.md and BUILD.md
├── Dockerfile              Multi-workspace production image (builds web + runs migrations)
├── docker-compose.yml      Local PostgreSQL + Redis + app stack
└── .github/workflows/      CI pipeline (lint, migrate, test, build)
```

---

## Local Setup

```bash
# 1. Install workspace dependencies
npm install --workspaces --include-workspace-root

# 2. Configure environment variables
cp .env.example .env
# Populate DATABASE_URL, JWT_SECRET, ADMIN_EMAIL, ADMIN_PASSWORD
# Optional: REDIS_URL, LLM_PROVIDER/LLM_API_KEY/LLM_MODEL, VAPID_PUBLIC_KEY/VAPID_PRIVATE_KEY

# 3. Run SQL migrations
npm run migrate

# 4. Run lint, unit + integration tests, and production build
npm run lint
npm test
npm run build

# 5. Start the single-origin server (web + /api + /ws)
npm start
```

Or launch PostgreSQL, Redis, and Krikbuzz Live together with Docker Compose:

```bash
docker compose up --build
```

Run the 50-client WebSocket load & replay check against any local or live deployment:

```bash
BASE_URL=https://krikbuzz-live-hu37.onrender.com npm run load
```

---

## Security & Limits

- All SQL queries are parameterised; schema changes are ordered SQL migrations.
- Chat bodies render strictly as plain text (XSS-safe), and moderation strips zero-width Unicode and rejects prompt-injection attempts.
- Express enables `trust proxy` (`1` hop), `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy`, and `128kb` JSON body limits.
- Secrets stay strictly in environment variables (`.env` and `.pgdata` are gitignored).
- Current public deployment runs on Render's free tier (paired with an external `/api/health` keep-alive ping); production scale beyond a single node simply enables additional instances behind a load balancer sharing Neon PostgreSQL and Upstash Redis (`REDIS_URL` is already active).

---

## Test Logins & AI Usage Log

### Test Logins
- **Fan account:** Any judge can self-register in seconds via **Sign up** (always receives `role: "fan"`, `409` on duplicate email).
- **Admin account (`role: "admin"`):** Seeded from `ADMIN_EMAIL` / `ADMIN_PASSWORD` environment variables. Shared privately with the organisers (never committed to Git).

### AI Usage Log
- **Development assistance:** Built with AI pair-programming assistance (Antigravity / Gemini) for architecture scaffolding, test authoring, red-team auditing, UI polish, and deployment debugging. Every file, contract rule, SQL migration, and edge case was tested and verified locally (`36/36` tests, `0` lint errors) and live on Render (`50/50` clients + contiguous replay).
- **Runtime AI usage inside Krikbuzz Live:** Groq (`llama-3.1-8b-instant`, configurable to Gemini) is called **strictly** for (1) async one-line ball commentary, (2) Ask the Match JSON intent classification, (3) secondary fan-chat moderation classification, and (4) wording of 3 code-picked innings summary highlights. The LLM never calculates or supplies numbers; deterministic code and template fallbacks guarantee zero invented stats and zero blocked ball writes.
