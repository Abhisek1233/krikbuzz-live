import {
  DEFAULT_SQUADS,
  DEFAULT_TEAMS,
  applyBall,
  createInitialMatchState,
} from '@krikbuzz/shared';
import { getCycleBalls } from './ballRepository.js';

/**
 * Ensures the demo match row exists in PostgreSQL.
 * On restart, rebuilds the live match state directly from stored balls
 * so mid-over restarts preserve exact score, striker, bowler, and monotonic seq.
 *
 * @param {import('pg').Pool} pool
 * @param {{ DEMO_MATCH_ID: string, MATCH_OVERS: number }} env
 */
export async function ensureDemoMatch(pool, env) {
  const matchId = env.DEMO_MATCH_ID;
  const { rows } = await pool.query(
    `SELECT id, teams, squads, state, cycle::int AS cycle,
            locked_innings::int AS locked_innings, locked_over::int AS locked_over, locked_at
     FROM matches
     WHERE id = $1`,
    [matchId]
  );

  if (rows.length === 0) {
    const initialState = createInitialMatchState({
      matchId,
      cycle: 1,
      maxOvers: env.MATCH_OVERS,
      teams: DEFAULT_TEAMS,
      squads: DEFAULT_SQUADS,
    });
    await pool.query(
      `INSERT INTO matches (id, teams, squads, state, cycle)
       VALUES ($1, $2::jsonb, $3::jsonb, $4::jsonb, $5)`,
      [
        matchId,
        JSON.stringify(DEFAULT_TEAMS),
        JSON.stringify(DEFAULT_SQUADS),
        JSON.stringify(initialState),
        1,
      ]
    );
    return initialState;
  }

  const row = rows[0];
  const { rows: maxRows } = await pool.query(
    `SELECT COALESCE(MAX(seq), 0)::int AS max_seq FROM balls WHERE match_id = $1`,
    [matchId]
  );
  const maxSeq = maxRows[0].max_seq;

  // Rebuild state from stored balls of current cycle so crashes never drift score or seq
  const cycleBalls = await getCycleBalls(pool, matchId, row.cycle, 500);
  let rebuilt = createInitialMatchState({
    matchId,
    cycle: row.cycle,
    maxOvers: row.state?.maxOvers ?? env.MATCH_OVERS,
    teams: row.teams,
    squads: row.squads,
  });

  for (const ball of cycleBalls) {
    rebuilt = applyBall(rebuilt, ball);
  }
  rebuilt.lastSeq = maxSeq;

  await pool.query(
    `UPDATE matches
     SET state = $2::jsonb, updated_at = now()
     WHERE id = $1`,
    [matchId, JSON.stringify(rebuilt)]
  );

  return rebuilt;
}
