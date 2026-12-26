/**
 * Drives the demo match simulator on a timer only while this instance holds
 * the leader lock. Respects innings break & cycle restart delays cleanly.
 */
export function createSimulatorLoop({ engine, leaderLock, env }) {
  let timer = null;
  let running = false;
  let nextDelayMs = env.BALL_INTERVAL_MS;

  async function tick() {
    if (!running) return;

    try {
      const hasLock = await leaderLock.acquire();
      if (!hasLock) {
        nextDelayMs = env.BALL_INTERVAL_MS;
      } else {
        const result = await engine.bowlOneBall(env.DEMO_MATCH_ID);
        if (!result) {
          nextDelayMs = env.BALL_INTERVAL_MS;
        } else if (result.matchJustCompleted) {
          nextDelayMs = env.INTER_CYCLE_DELAY_MS;
        } else if (result.inningsEnded) {
          nextDelayMs = env.INTER_INNINGS_DELAY_MS;
        } else {
          nextDelayMs = env.BALL_INTERVAL_MS;
        }
      }
    } catch (err) {
      console.error('[sim] tick error:', err.message);
      nextDelayMs = env.BALL_INTERVAL_MS;
    }

    if (running) {
      timer = setTimeout(tick, nextDelayMs);
    }
  }

  function start() {
    if (running || !env.ENABLE_SIMULATOR) return;
    running = true;
    // Start swiftly so reviewers see live balls almost immediately
    timer = setTimeout(tick, Math.min(800, env.BALL_INTERVAL_MS));
  }

  async function stop() {
    running = false;
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    await leaderLock.release();
  }

  return { start, stop };
}
