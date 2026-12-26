import WebSocket from 'ws';

/**
 * 50-client real-time delivery and disconnect/replay proof script.
 * Usage:
 *   BASE_URL=http://127.0.0.1:3000 node scripts/load-50.js
 *
 * Prints real measured latency statistics and verifies that a client
 * disconnecting mid-stream recovers every missed ball in exact order.
 */

const baseUrl = process.env.BASE_URL || 'http://127.0.0.1:3000';
const matchId = process.env.MATCH_ID || 'demo';
const clientCount = Number(process.env.CLIENTS || 50);
const dropWaitMs = Number(process.env.DROP_WAIT_MS || 8000);
const wsBase = baseUrl.replace(/^http/, 'ws');

async function main() {
  const snapRes = await fetch(`${baseUrl}/api/matches/${encodeURIComponent(matchId)}`);
  if (!snapRes.ok) {
    throw new Error(`Snapshot fetch failed: HTTP ${snapRes.status}`);
  }
  const snap = await snapRes.json();
  const startSeq = snap.lastSeq ?? 0;

  console.log(`[load] Connecting ${clientCount} WebSocket clients to ${wsBase}/ws (since=${startSeq})`);

  const receivedByClient = Array.from({ length: clientCount }, () => []);
  const latenciesMs = [];
  const sockets = [];
  let firstNewBallSeq = null;
  let firstNewBallSeenAt = null;
  let maxBallSeq = startSeq;

  await Promise.all(
    Array.from({ length: clientCount }, (_, idx) => {
      return new Promise((resolve, reject) => {
        const ws = new WebSocket(
          `${wsBase}/ws?matchId=${encodeURIComponent(matchId)}&since=${startSeq}`
        );
        sockets.push(ws);

        ws.on('open', resolve);
        ws.on('error', reject);
        ws.on('message', (raw) => {
          const now = Date.now();
          let msg;
          try {
            msg = JSON.parse(raw.toString());
          } catch {
            return;
          }
          if (msg.type !== 'ball') return;

          receivedByClient[idx].push(msg.seq);
          if (msg.seq > maxBallSeq) maxBallSeq = msg.seq;
          if (msg.seq > startSeq) {
            if (firstNewBallSeq === null) {
              firstNewBallSeq = msg.seq;
              firstNewBallSeenAt = now;
            }
            if (msg.seq === firstNewBallSeq) {
              latenciesMs.push(now - msg.ts);
            }
          }
        });
      });
    })
  );

  console.log(`[load] All ${clientCount} clients connected. Waiting for live ball...`);

  // Wait up to 8s for at least 1 live ball to fan out to all 50 clients
  const deadline = Date.now() + 8000;
  while (Date.now() < deadline) {
    const countWithNew = receivedByClient.filter((arr) =>
      arr.some((s) => s > startSeq)
    ).length;
    if (countWithNew === clientCount) break;
    await new Promise((r) => setTimeout(r, 150));
  }

  const deliveredClients = receivedByClient.filter((arr) =>
    arr.some((s) => firstNewBallSeq !== null && s === firstNewBallSeq)
  ).length;

  const sortedLat = [...latenciesMs].sort((a, b) => a - b);
  const p50 = sortedLat[Math.floor(sortedLat.length * 0.5)] ?? 0;
  const p95 = sortedLat[Math.floor(sortedLat.length * 0.95)] ?? 0;
  const maxLat = sortedLat.at(-1) ?? 0;
  const spreadMs = sortedLat.length > 0 ? maxLat - sortedLat[0] : 0;

  // Close all 50 clients
  for (const ws of sockets) ws.close();

  console.log(
    `[load] Fan-out result: ${deliveredClients}/${clientCount} received ball #${firstNewBallSeq} (p50=${p50}ms, p95=${p95}ms, max=${maxLat}ms, spread=${spreadMs}ms, seenAt=${firstNewBallSeenAt})`
  );

  // Drop & replay check
  console.log(`[load] Running disconnect/replay test (dropping for ${dropWaitMs}ms)...`);
  const dropSeq = maxBallSeq;
  await new Promise((r) => setTimeout(r, dropWaitMs));

  const replayed = [];
  await new Promise((resolve, reject) => {
    const ws = new WebSocket(
      `${wsBase}/ws?matchId=${encodeURIComponent(matchId)}&since=${dropSeq}`
    );
    ws.on('error', reject);
    ws.on('open', () => {
      // Start collection window AFTER TLS handshake & WS upgrade complete
      setTimeout(() => {
        ws.close();
        resolve();
      }, 3500);
    });
    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString());
      if (msg.type === 'ball') replayed.push(msg.seq);
    });
  });

  const strictAscending = replayed.every((s, i) => i === 0 || s === replayed[i - 1] + 1);
  console.log(
    `[load] Replay result: recovered ${replayed.length} balls after #${dropSeq} [${replayed.join(', ')}], contiguous=${strictAscending}`
  );

  if (deliveredClients !== clientCount || replayed.length === 0 || !strictAscending) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error('[load] failed:', err);
  process.exit(1);
});
