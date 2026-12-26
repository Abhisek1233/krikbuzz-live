import { scorePrediction } from '@krikbuzz/shared';

/**
 * Settles predictions for a completed over or voids unbowled overs when an
 * innings finishes early. Idempotent: only updates rows currently in status 'open'.
 *
 * Also handles:
 * - Predictions created at or after locked_at (marked void / ignored).
 * - Partial overs when innings ends mid-over (settled on actual runs scored).
 * - Unbowled overs after innings ends (marked void).
 *
 * @param {import('pg').Pool} pool
 * @param {string} matchId
 * @param {{ cycle: number, innings: number, over: number, inningsEnded?: boolean }} target
 */
export async function settlePredictionsForOver(pool, matchId, target) {
  const { cycle, innings, over, inningsEnded = false } = target;
  const client = await pool.connect();
  let updated = 0;

  try {
    await client.query('BEGIN');

    // Compute exact runs scored in this over from stored balls
    const { rows: runRows } = await client.query(
      `SELECT COALESCE(SUM(runs_bat + runs_extra), 0)::int AS total_runs,
              COUNT(*)::int AS ball_count
       FROM balls
       WHERE match_id = $1 AND cycle = $2 AND innings = $3 AND over_no = $4`,
      [matchId, cycle, innings, over]
    );
    const actualRuns = runRows[0].total_runs;
    const ballCount = runRows[0].ball_count;

    // Determine the exact first ball timestamp of this over (lock boundary)
    const { rows: lockRows } = await client.query(
      `SELECT MIN(ts) AS first_ball_ts
       FROM balls
       WHERE match_id = $1 AND cycle = $2 AND innings = $3 AND over_no = $4`,
      [matchId, cycle, innings, over]
    );
    const firstBallTs = lockRows[0].first_ball_ts;

    if (ballCount > 0) {
      const { rows: openRows } = await client.query(
        `SELECT id::int AS id, bucket, created_at
         FROM predictions
         WHERE match_id = $1 AND cycle = $2 AND innings = $3 AND over_no = $4
           AND status = 'open'
         FOR UPDATE`,
        [matchId, cycle, innings, over]
      );

      for (const pred of openRows) {
        // Ignore any prediction timestamped at or after the over's first ball lock
        if (firstBallTs && new Date(pred.created_at) >= new Date(firstBallTs)) {
          await client.query(
            `UPDATE predictions SET status = 'void', points = 0 WHERE id = $1`,
            [pred.id]
          );
          updated += 1;
          continue;
        }
        const pts = scorePrediction(pred.bucket, actualRuns);
        await client.query(
          `UPDATE predictions SET status = 'settled', points = $2 WHERE id = $1`,
          [pred.id, pts]
        );
        updated += 1;
      }
    }

    // If innings ended early, void any predictions placed for overs never bowled
    if (inningsEnded) {
      const { rowCount } = await client.query(
        `UPDATE predictions
         SET status = 'void', points = 0
         WHERE match_id = $1 AND cycle = $2 AND innings = $3 AND over_no > $4
           AND status = 'open'`,
        [matchId, cycle, innings, over]
      );
      updated += rowCount ?? 0;
    }

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }

  return updated;
}

/**
 * Recovery sweep run on server startup: settles any open predictions belonging
 * to completed overs, completed innings, or previous cycles.
 * @param {import('pg').Pool} pool
 * @param {string} matchId
 */
export async function settleUnsettledPredictions(pool, matchId) {
  const { rows: matchRows } = await pool.query(
    `SELECT cycle::int AS cycle, state FROM matches WHERE id = $1`,
    [matchId]
  );
  if (matchRows.length === 0) return 0;

  const { cycle: currentCycle, state } = matchRows[0];
  const { rows: pending } = await pool.query(
    `SELECT DISTINCT cycle::int AS cycle, innings::int AS innings, over_no::int AS over
     FROM predictions
     WHERE match_id = $1 AND status = 'open'`,
    [matchId]
  );

  let total = 0;
  for (const row of pending) {
    if (row.cycle < currentCycle) {
      total += await settlePredictionsForOver(pool, matchId, {
        ...row,
        inningsEnded: true,
      });
      continue;
    }
    const inn = state.innings?.[row.innings];
    if (!inn) continue;
    const completedOvers = Math.floor(inn.legalBalls / 6);
    if (inn.status === 'completed' || row.over <= completedOvers) {
      total += await settlePredictionsForOver(pool, matchId, {
        ...row,
        inningsEnded: inn.status === 'completed' && row.over === Math.ceil(inn.legalBalls / 6),
      });
    }
  }
  return total;
}

/**
 * Returns ranked leaderboard rows with strictly numeric integer totals (::int casts).
 * @param {import('pg').Pool} pool
 * @param {string} matchId
 */
export async function getLeaderboard(pool, matchId) {
  const { rows } = await pool.query(
    `SELECT u.id::int AS "userId",
            u.name,
            COALESCE(SUM(CASE WHEN p.status = 'settled' THEN p.points ELSE 0 END), 0)::int AS points,
            COUNT(CASE WHEN p.status = 'settled' THEN 1 END)::int AS settled,
            COUNT(CASE WHEN p.status = 'settled' AND p.points = 10 THEN 1 END)::int AS exact,
            COUNT(CASE WHEN p.status = 'settled' AND p.points = 3 THEN 1 END)::int AS adjacent
     FROM users u
     JOIN predictions p ON p.user_id = u.id
     WHERE p.match_id = $1
     GROUP BY u.id, u.name
     ORDER BY points DESC, exact DESC, settled DESC, u.name ASC
     LIMIT 50`,
    [matchId]
  );

  return rows.map((row, idx) => ({
    rank: idx + 1,
    userId: row.userId,
    name: row.name,
    points: Number(row.points),
    settled: Number(row.settled),
    exact: Number(row.exact),
    adjacent: Number(row.adjacent),
  }));
}
