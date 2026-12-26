import { buildScorecard, getOpenPredictionTarget } from '@krikbuzz/shared';
import { getCycleBalls } from './ballRepository.js';

/**
 * Builds the complete match snapshot served by GET /api/matches/:id.
 * Lets the web client hydrate immediately without replaying the entire ball history.
 *
 * @param {import('pg').Pool} pool
 * @param {string} matchId
 * @param {number | null} [userId]
 */
export async function getMatchSnapshot(pool, matchId, userId = null) {
  const { rows } = await pool.query(
    `SELECT id, teams, squads, state, cycle::int AS cycle,
            locked_innings::int AS locked_innings,
            locked_over::int AS locked_over,
            locked_at, updated_at
     FROM matches
     WHERE id = $1`,
    [matchId]
  );
  if (rows.length === 0) return null;

  const row = rows[0];
  const state = row.state;
  const scorecard = buildScorecard(state);
  const openTarget = getOpenPredictionTarget(state);

  const cycleBalls = await getCycleBalls(pool, matchId, row.cycle, 250);
  const recentBalls = cycleBalls.slice(-60);

  const commentary = {};
  for (const ball of cycleBalls) {
    if (ball.commentary) {
      commentary[ball.seq] = ball.commentary;
    }
  }

  let userPrediction = null;
  if (userId && openTarget) {
    const { rows: predRows } = await pool.query(
      `SELECT id::int AS id, innings::int AS innings, over_no::int AS over,
              bucket, status, points::int AS points, created_at
       FROM predictions
       WHERE user_id = $1 AND match_id = $2 AND cycle = $3 AND innings = $4 AND over_no = $5`,
      [userId, matchId, row.cycle, openTarget.innings, openTarget.over]
    );
    userPrediction = predRows[0] ?? null;
  }

  const { rows: summaryRows } = await pool.query(
    `SELECT innings::int AS innings, lines, source, created_at
     FROM innings_summaries
     WHERE match_id = $1 AND cycle = $2
     ORDER BY innings ASC`,
    [matchId, row.cycle]
  );

  const isLocked =
    openTarget !== null &&
    row.locked_innings === openTarget.innings &&
    row.locked_over === openTarget.over;

  return {
    match: {
      id: row.id,
      cycle: row.cycle,
      teams: row.teams,
      squads: row.squads,
      maxOvers: state.maxOvers,
      status: state.status,
      result: state.result,
      updatedAt: row.updated_at,
    },
    scorecard,
    lastSeq: Number(state.lastSeq ?? 0),
    openPrediction: openTarget
      ? {
          cycle: row.cycle,
          innings: openTarget.innings,
          over: openTarget.over,
          locked: isLocked,
          lockedAt: isLocked ? row.locked_at : null,
          userPrediction,
        }
      : null,
    recentBalls,
    commentary,
    summaries: summaryRows.map((s) => ({
      innings: s.innings,
      lines: s.lines,
      source: s.source,
      createdAt: s.created_at,
    })),
  };
}
