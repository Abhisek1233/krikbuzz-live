/**
 * Maps a PostgreSQL row from `balls` to the exact contract BallMessage JSON shape.
 * @param {Object} row
 * @param {Object} [scoreOverride]
 */
export function toBallMessage(row, scoreOverride = null) {
  const score = scoreOverride ?? {
    runs: Number(row.score_runs ?? 0),
    wickets: Number(row.score_wickets ?? 0),
    legalBalls: Number(row.score_legal_balls ?? 0),
  };

  const msg = {
    type: 'ball',
    matchId: row.match_id,
    seq: Number(row.seq),
    cycle: Number(row.cycle),
    innings: Number(row.innings),
    over: Number(row.over_no),
    ball: Number(row.ball_no),
    batter: row.batter,
    bowler: row.bowler,
    runs: {
      bat: Number(row.runs_bat),
      extra: Number(row.runs_extra),
    },
    extraType: row.extra_type ?? null,
    wicket: row.wicket ?? null,
    score,
    ts: row.ts instanceof Date ? row.ts.getTime() : Number(new Date(row.ts).getTime()),
  };

  if (row.commentary) {
    msg.commentary = row.commentary;
  }

  return msg;
}

/**
 * Reconstructs cumulative score snapshots for rows queried from `balls` so that
 * replay and REST endpoints emit identical score objects to live broadcasts.
 * @param {Object[]} rows
 */
export function hydrateBallMessagesWithScores(rows) {
  let activeKey = '';
  let runs = 0;
  let wickets = 0;
  let legalBalls = 0;

  return rows.map((row) => {
    const key = `${row.cycle}:${row.innings}`;
    if (key !== activeKey) {
      activeKey = key;
      runs = 0;
      wickets = 0;
      legalBalls = 0;
    }
    runs += Number(row.runs_bat) + Number(row.runs_extra);
    if (row.wicket) wickets += 1;
    if (row.is_legal) legalBalls += 1;
    return toBallMessage(row, { runs, wickets, legalBalls });
  });
}

/**
 * Returns every ball with seq > since, ascending, with accurate cumulative scores.
 * Uses a keyset-paged generator so large replays never spike memory.
 * @param {import('pg').Pool} pool
 * @param {string} matchId
 * @param {number} since
 */
export async function* ballsAfterGenerator(pool, matchId, since = 0) {
  let cursor = Math.max(0, Number(since) || 0);
  // Seed running cumulative score from the latest ball at or before cursor if needed
  const scoreTracker = new Map();

  while (true) {
    const { rows } = await pool.query(
      `SELECT match_id, seq::int AS seq, cycle::int AS cycle, innings::int AS innings,
              over_no::int AS over_no, ball_no::int AS ball_no, is_legal,
              batter, bowler, runs_bat::int AS runs_bat, runs_extra::int AS runs_extra,
              extra_type, wicket, commentary, ts
       FROM balls
       WHERE match_id = $1 AND seq > $2
       ORDER BY seq ASC
       LIMIT 500`,
      [matchId, cursor]
    );
    if (rows.length === 0) return;

    for (const row of rows) {
      const key = `${row.cycle}:${row.innings}`;
      if (!scoreTracker.has(key)) {
        const { rows: prior } = await pool.query(
          `SELECT COALESCE(SUM(runs_bat + runs_extra), 0)::int AS runs,
                  COALESCE(SUM(CASE WHEN wicket IS NOT NULL THEN 1 ELSE 0 END), 0)::int AS wickets,
                  COALESCE(SUM(CASE WHEN is_legal THEN 1 ELSE 0 END), 0)::int AS legal_balls
           FROM balls
           WHERE match_id = $1 AND cycle = $2 AND innings = $3 AND seq < $4`,
          [matchId, row.cycle, row.innings, row.seq]
        );
        scoreTracker.set(key, {
          runs: prior[0].runs,
          wickets: prior[0].wickets,
          legalBalls: prior[0].legal_balls,
        });
      }
      const acc = scoreTracker.get(key);
      acc.runs += Number(row.runs_bat) + Number(row.runs_extra);
      if (row.wicket) acc.wickets += 1;
      if (row.is_legal) acc.legalBalls += 1;

      yield toBallMessage(row, { ...acc });
    }
    cursor = rows.at(-1).seq;
  }
}

/**
 * Fetches balls strictly after `since` as an array (capped for REST responses).
 * @param {import('pg').Pool} pool
 * @param {string} matchId
 * @param {number} since
 */
export async function getBallsAfter(pool, matchId, since = 0) {
  const results = [];
  for await (const ball of ballsAfterGenerator(pool, matchId, since)) {
    results.push(ball);
  }
  return results;
}

/**
 * Fetches the latest balls for the current cycle of a match (for snapshot & Ask).
 * @param {import('pg').Pool} pool
 * @param {string} matchId
 * @param {number} cycle
 * @param {number} [limit]
 */
export async function getCycleBalls(pool, matchId, cycle, limit = 200) {
  const { rows } = await pool.query(
    `SELECT match_id, seq::int AS seq, cycle::int AS cycle, innings::int AS innings,
            over_no::int AS over_no, ball_no::int AS ball_no, is_legal,
            batter, bowler, runs_bat::int AS runs_bat, runs_extra::int AS runs_extra,
            extra_type, wicket, commentary, ts
     FROM balls
     WHERE match_id = $1 AND cycle = $2
     ORDER BY seq ASC
     LIMIT $3`,
    [matchId, cycle, limit]
  );
  return hydrateBallMessagesWithScores(rows);
}
