# Krikbuzz Live — Architecture

## System Overview

Krikbuzz Live runs as a single-origin Node.js + Express service serving:
- The built React + Vite + Tailwind CSS PWA (`apps/web/dist`)
- REST endpoints (`/api/*`)
- Native `ws` WebSocket connections (`/ws?matchId=<id>&since=<seq>`)

```mermaid
flowchart LR
  Sim["Simulator / Admin simulate"] --> Engine["Single-writer engine"]
  Engine --> PG[("PostgreSQL (Neon)")]
  PG --> Bus["Broadcast bus (Memory / Redis pub-sub)"]
  Bus --> Hub["WebSocket hub (/ws)"]
  Hub --> Clients["Web / Mobile PWA fans"]
  Clients --> API["REST API (/api)"]
  API --> PG
  Engine --> Queue["Async commentary queue"]
  Queue --> LLM["Groq / Gemini"]
  Queue --> Bus
```

## Core Data Flow & Invariants

1. **Single-writer sequencing:** Both the 2.5 s simulator loop and `POST /api/matches/:id/simulate` share one promise queue and lock the `matches` row (`FOR UPDATE`). `seq` is computed monotonically inside the transaction (`MAX(seq) + 1`) so database sequences never introduce gaps. When a match ends, `cycle` increments while `seq` keeps rising.
2. **Pre-ball prediction locking:** Before inserting the first delivery of an over, the engine records `locked_innings`, `locked_over`, and `locked_at = now()` on PostgreSQL's own clock. Concurrent duplicate picks fail via `UNIQUE (user_id, match_id, cycle, innings, over_no)` and return HTTP `409`.
3. **Pure shared scoring engine:** `packages/shared/src/applyBall.js` and `scorePrediction.js` run identically on server and web. Only legal balls advance the over; wides/no-balls are re-bowled; byes/leg byes skip bowler runs; run outs do not credit bowler wickets.
4. **Join-then-replay WebSocket delivery:** When a client connects with `?since=<lastSeq>`, the server joins the socket to the match room first (`live = false`, buffering live events), replays stored deliveries with `seq > since` in paged batches of `500`, flushes buffered events skipping `seq <= lastSent`, and flips `live = true` synchronously with zero `await` between flush and flip. The client also detects gaps and repairs them via `GET /api/matches/:id/balls?since=`.
5. **Grounded AI side path:** Commentary runs asynchronously after the ball commits and broadcasts, so LLM latency never delays scores. Lines are checked for length, unexpected numbers, and uninvolved player surnames with template fallback. Ask the Match lets the LLM output strict JSON intent only (`zod`-validated against squad names); code queries PostgreSQL and writes every sentence.
6. **Multi-instance scaling (G1):** When `REDIS_URL` is configured, the server uses Redis pub/sub (`RedisBus`), a renewable leader lease (`RedisLeaderLock`) so only one node runs the simulator, and a Redis sorted-set sliding-window chat rate limiter.
7. **Offline PWA & Push:** A service worker (`apps/web/public/sw.js`) caches the app shell and handles Web Push wicket notifications via VAPID keys. The web client caches the latest scorecard, commentary, and innings summaries in `localStorage` with a saved timestamp.

## Scaling Bottlenecks at 100,000 Concurrent Fans

First bottleneck: single-process WebSocket fan-out (~500 bytes × 100k ≈ 50 MB per ball, ~20 MB/s at 2.5 s/ball before commentary and chat), followed by reconnect storms hitting PostgreSQL and chat fan-out.

Mitigation order:
1. Horizontal stateless WebSocket hub instances fed by Redis pub/sub (already implemented).
2. In-memory recent-ball replay ring buffer and cached snapshot responses.
3. Client reconnect jitter (already implemented).
4. Batched or sampled fan chat fan-out.
5. Separate worker services for the ball simulator and AI commentary queue.
