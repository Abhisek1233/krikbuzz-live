import { templateCommentary, validateCommentaryLine } from '@krikbuzz/shared';

/**
 * Asynchronous side-path commentary queue.
 * Never blocks ball persistence or broadcast: slow/hanging LLMs time out
 * and gracefully fall back to verified templates.
 * Caches generated lines by outcome + batter + bowler to protect provider quota.
 */
export function createCommentaryQueue({ pool, bus, llmClient }) {
  const memCache = new Map();
  let stopped = false;

  function cacheKeyFor(ball) {
    const outcome = ball.wicket
      ? `W:${ball.wicket.kind}`
      : ball.extraType
        ? `E:${ball.extraType}:${ball.runs.bat}:${ball.runs.extra}`
        : `R:${ball.runs.bat}`;
    return `${outcome}|${ball.batter}|${ball.bowler}`;
  }

  async function resolveLine(ball, squads) {
    const key = cacheKeyFor(ball);
    if (memCache.has(key)) {
      return memCache.get(key);
    }

    const allPlayers = Object.values(squads ?? {}).flat();
    let candidate = null;

    if (llmClient?.isConfigured) {
      try {
        const prompt = JSON.stringify({
          batter: ball.batter,
          bowler: ball.bowler,
          runs: ball.runs,
          extraType: ball.extraType,
          wicket: ball.wicket,
          over: ball.over,
          ball: ball.ball,
          score: ball.score,
        });
        const raw = await llmClient.completeText({
          system:
            'You are a concise cricket radio scorer. Write ONE crisp sentence (max 120 chars) describing only the ball JSON provided. Do not add statistics, distances, speeds, or any player name not in the JSON.',
          prompt,
        });
        const check = validateCommentaryLine(raw, ball, allPlayers);
        if (check.ok) {
          candidate = check.text;
        }
      } catch {
        // Timeout or error falls through cleanly to template
      }
    }

    const text = candidate ?? templateCommentary(ball);
    memCache.set(key, text);
    if (memCache.size > 1000) {
      const oldest = memCache.keys().next().value;
      memCache.delete(oldest);
    }
    return text;
  }

  function enqueue(ball, squads) {
    if (stopped) return;

    // Run detached from the ball write path so scoring latency is unaffected
    Promise.resolve()
      .then(async () => {
        const text = await resolveLine(ball, squads);
        if (stopped) return;

        await pool.query(
          `UPDATE balls SET commentary = $3 WHERE match_id = $1 AND seq = $2`,
          [ball.matchId, ball.seq, text]
        );

        await bus.publish(ball.matchId, {
          type: 'commentary',
          matchId: ball.matchId,
          ballSeq: ball.seq,
          text,
          ts: Date.now(),
        });
      })
      .catch((err) => {
        console.error('[commentary] side-path error:', err.message);
      });
  }

  function stop() {
    stopped = true;
  }

  return { enqueue, resolveLine, stop };
}
