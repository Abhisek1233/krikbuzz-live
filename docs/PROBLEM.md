# Krikbuzz Live — Problem Statement

Build a real-time cricket match centre with AI commentary, Ask the Match, predictions, leaderboard, and moderated fan chat served from a single origin.

## Core Requirements

- **M1 Auth and roles (10 pts):** Signup and login with hashed passwords and expiring JWTs. Ignore any client-supplied role on signup. Protect admin-only endpoints.
- **M2 Live feed and scorecard (12 pts):** Live ball-by-ball feed, batters/bowler, full scorecard, and snapshot endpoint.
- **M3 Realtime and replay (20 pts):** Plain WebSocket (`/ws?matchId=&since=`) with join-then-replay algorithm, zero gaps/duplicates, gap repair via REST, and 50-client verification under 1 second.
- **M4 Predictions and leaderboard (15 pts):** Next-over run bucket predictions (`0-5`, `6-10`, `11+`), strict lock before first ball, unique DB constraint, idempotent settlement, and live-pushed numeric leaderboard.
- **M5 Fan chat and moderation (10 pts):** Persisted chat broadcast over WebSocket, 5 messages per 10 seconds sliding window rate limit (429), two-stage moderation (local list including Hinglish abuse + LLM classifier) returning 422, safe plain-text rendering.
- **M6 Commentary and Ask the match (18 pts):** Async side-path AI commentary validated against ball data (template fallback), and intent-only Ask the Match where code computes every number and writes the answer.
- **M7 Product quality (part of 15 pts):** Mobile-first responsive UI, loading/empty/error/offline states, full keyboard navigation, screen reader announcements, and smooth interactions.
- **Engineering (part of 15 pts):** Unit and contract tests, docs, clean modular code, parameterised SQL migrations, no committed secrets.
- **G1 Scaling:** Redis pub/sub bus, renewable leader lock for simulator, shared rate limit, admin simulate forwarding.
- **G2 Innings summary:** Code picks 3 highlights, LLM words them with numeric guard, template fallback.
- **Bonus (+30 pts):** Web Push for wickets (VAPID), installable offline PWA showing last scorecard with saved time, voice input for Ask when browser supports it.

## API Contract

- `GET /api/health` → exactly `{"status":"ok"}`
- `POST /api/auth/signup` → `{token, user}`; 409 on duplicate email; ignores supplied `role`
- `POST /api/auth/login` → `{token, user}`; 401 on invalid credentials
- `GET /api/matches` → `{matches:[...]}`
- `GET /api/matches/:id` → current snapshot (`match`, `scorecard`, `lastSeq`, `openPrediction`, `recentBalls`, `commentary`, `summaries`)
- `GET /api/matches/:id/balls?since=` → `{balls:[...]}` ascending where `seq > since`
- `WS /ws?matchId=&since=` → replay then live
- `POST /api/matches/:id/predictions` → 201; 409 duplicate/locked; 400 bad input
- `GET /api/matches/:id/leaderboard` → ranked rows with numeric `points`
- `GET /api/matches/:id/chat` → recent messages
- `POST /api/matches/:id/chat` → 201; 422 abusive; 429 too fast
- `POST /api/matches/:id/ask` → `{answer, intent, facts, balls}`
- `POST /api/matches/:id/simulate` → admin bowls one ball; 401 no token; 403 fan

## Explicit User Design Directive Override

The user explicitly requested a **liquid glass UI** redesign ("Act as a senior product designer... use like liquide glass ui"). That explicit user instruction overrides the "no glass effects / no gradients" visual rule in the original PDF while strictly preserving the daytime cricket-ground 10-token palette, Barlow Condensed + Source Sans 3 typography, tabular numbers, zero emoji icons, zero marketing slogans, zero purple/neon, high contrast, and accessibility standards.
