import { WebSocketServer, WebSocket } from 'ws';
import { ballsAfterGenerator } from '../matches/ballRepository.js';

const SLOW_CLIENT_BUFFER_LIMIT = 1024 * 1024; // 1 MB backpressure guard
const HEARTBEAT_INTERVAL_MS = 25_000;

/**
 * Native `ws` WebSocket hub mounted at `/ws?matchId=&since=`.
 * Implements the exact join-then-replay algorithm:
 *   1. Join room first with `live = false` (incoming live balls buffered).
 *   2. Stream stored balls with `seq > since` in paged batches of 500.
 *   3. Flush buffer skipping `seq <= lastSent`.
 *   4. Flip `live = true` synchronously with zero `await` between flush and flip.
 *
 * Also serialises each live broadcast message ONCE per fan-out.
 */
export function createWsHub({ server, pool, bus }) {
  const wss = new WebSocketServer({ server, path: '/ws' });
  /** @type {Map<string, Set<any>>} */
  const rooms = new Map();

  function join(matchId, client) {
    let room = rooms.get(matchId);
    if (!room) {
      room = new Set();
      rooms.set(matchId, room);
    }
    room.add(client);
  }

  function leave(matchId, client) {
    const room = rooms.get(matchId);
    if (!room) return;
    room.delete(client);
    if (room.size === 0) rooms.delete(matchId);
  }

  function sendRaw(client, rawString) {
    const ws = client.ws;
    if (ws.readyState !== WebSocket.OPEN) return;
    if (ws.bufferedAmount > SLOW_CLIENT_BUFFER_LIMIT) {
      ws.terminate();
      return;
    }
    ws.send(rawString);
  }

  function sendBall(client, ball, preSerialised = null) {
    if (ball.seq <= client.lastSent) return;
    client.lastSent = ball.seq;
    sendRaw(client, preSerialised ?? JSON.stringify(ball));
  }

  function flushBuffer(client) {
    for (const item of client.buffer) {
      if (item.payload.type === 'ball') {
        sendBall(client, item.payload, item.raw);
      } else {
        sendRaw(client, item.raw);
      }
    }
    client.buffer.length = 0;
  }

  // Serialise each bus event ONCE across the entire room
  const unsubscribeBus = bus.subscribe((matchId, payload) => {
    const room = rooms.get(matchId);
    if (!room || room.size === 0) return;

    const raw = JSON.stringify(payload);
    for (const client of room) {
      if (client.live) {
        if (payload.type === 'ball') {
          sendBall(client, payload, raw);
        } else {
          sendRaw(client, raw);
        }
      } else {
        client.buffer.push({ payload, raw });
      }
    }
  });

  async function onConnect(ws, req) {
    const url = new URL(req.url ?? '/ws', 'http://localhost');
    const matchId = url.searchParams.get('matchId') || 'demo';
    const rawSince = url.searchParams.get('since');
    const hasSince = rawSince !== null && rawSince !== '';
    const parsedSince = hasSince ? Number(rawSince) : undefined;
    const since =
      hasSince &&
      Number.isFinite(parsedSince) &&
      parsedSince >= 0 &&
      parsedSince <= 2_147_483_647
        ? Math.floor(parsedSince)
        : undefined;

    const client = {
      ws,
      matchId,
      lastSent: since ?? 0,
      live: false,
      isAlive: true,
      buffer: [],
    };

    ws.on('pong', () => {
      client.isAlive = true;
    });

    ws.on('close', () => {
      leave(matchId, client);
    });

    ws.on('error', () => {
      leave(matchId, client);
    });

    // 1. Join first so live balls arriving during replay are buffered
    join(matchId, client);

    try {
      // 2. Replay stored balls strictly after `since` using paged DB cursor
      if (since !== undefined) {
        for await (const ball of ballsAfterGenerator(pool, matchId, since)) {
          if (ws.readyState !== WebSocket.OPEN) break;
          sendBall(client, ball);
        }
      }
    } catch (err) {
      console.error('[ws] replay error:', err.message);
    }

    // 3. Flush buffered live events (deduping seq <= lastSent)
    // 4. Flip live = true synchronously (no await between flush and here)
    flushBuffer(client);
    client.live = true;
  }

  wss.on('connection', (ws, req) => {
    onConnect(ws, req);
  });

  const heartbeat = setInterval(() => {
    for (const room of rooms.values()) {
      for (const client of room) {
        if (!client.isAlive) {
          client.ws.terminate();
          continue;
        }
        client.isAlive = false;
        if (client.ws.readyState === WebSocket.OPEN) {
          client.ws.ping();
        }
      }
    }
  }, HEARTBEAT_INTERVAL_MS);
  heartbeat.unref?.();

  function getClientCount(matchId) {
    if (matchId) return rooms.get(matchId)?.size ?? 0;
    let total = 0;
    for (const room of rooms.values()) total += room.size;
    return total;
  }

  function close() {
    clearInterval(heartbeat);
    unsubscribeBus();
    return new Promise((resolve) => wss.close(() => resolve()));
  }

  return { wss, getClientCount, close };
}
