import {
  DEFAULT_SQUADS,
  DEFAULT_TEAMS,
  applyBall,
  createInitialMatchState,
} from '@krikbuzz/shared';
import { generateDelivery } from './generator.js';

/**
 * Single-writer match engine that serialises EVERY ball write (automatic loop
 * AND admin simulate endpoint) through one promise queue.
 *
 * Fixed order per delivery:
 *   1. Lock predictions for the over before the first delivery is created.
 *   2. Assign monotonic `seq` inside PostgreSQL transaction.
 *   3. Persist ball + updated match state atomically.
 *   4. Settle any completed/voided predictions idempotently.
 *   5. Broadcast the ball message immediately on the bus.
 *   6. Enqueue side-path AI commentary & innings summary & wicket push (never blocks).
 */
export function createMatchEngine({
  pool,
  bus,
  env,
  commentaryQueue,
  summaryService,
  pushService,
  settlePredictions,
  getLeaderboard,
}) {
  let queue = Promise.resolve();
  let stopped = false;

  function enqueue(fn) {
    const run = queue.then(() => fn());
    // Keep the queue alive even if one job rejects
    queue = run.catch((err) => {
      console.error('[engine] task error:', err.message);
    });
    return run;
  }

  /**
   * Bowls one delivery for the given match (or starts next cycle if completed).
   * @param {string} matchId
   * @param {{ outcome?: string }} [options]
   */
  async function bowlOneBall(matchId, options = {}) {
    return enqueue(async () => {
      if (stopped) return null;

      const client = await pool.connect();
      let ballMsg = null;
      let nextState = null;
      let prevState = null;
      let inningsJustCompleted = null;
      let shouldSettleOver = null;
      let matchJustCompleted = false;
      let cycleStarted = null;

      try {
        await client.query('BEGIN');

        const { rows: matchRows } = await client.query(
          `SELECT id, teams, squads, state, cycle::int AS cycle,
                  locked_innings::int AS locked_innings, locked_over::int AS locked_over, locked_at
           FROM matches
           WHERE id = $1
           FOR UPDATE`,
          [matchId]
        );
        if (matchRows.length === 0) {
          await client.query('ROLLBACK');
          throw Object.assign(new Error(`Match ${matchId} not found`), { status: 404 });
        }

        const row = matchRows[0];
        prevState = row.state;

        // If the previous match cycle already completed, restart seamlessly with cycle + 1
        // while keeping seq strictly increasing.
        if (prevState.status === 'completed') {
          const nextCycle = Number(row.cycle) + 1;
          prevState = createInitialMatchState({
            matchId,
            cycle: nextCycle,
            maxOvers: prevState.maxOvers ?? env.MATCH_OVERS,
            teams: row.teams ?? DEFAULT_TEAMS,
            squads: row.squads ?? DEFAULT_SQUADS,
          });
          prevState.lastSeq = Number(row.state?.lastSeq ?? 0);
          cycleStarted = nextCycle;

          await client.query(
            `UPDATE matches
             SET cycle = $2, state = $3::jsonb,
                 locked_innings = NULL, locked_over = NULL, locked_at = NULL,
                 updated_at = now()
             WHERE id = $1`,
            [matchId, nextCycle, JSON.stringify(prevState)]
          );
        }

        const delivery = generateDelivery(prevState, options.outcome);

        // Lock this over BEFORE its first delivery is inserted (strict prediction cutoff)
        if (
          row.locked_innings !== delivery.innings ||
          row.locked_over !== delivery.over ||
          cycleStarted !== null
        ) {
          await client.query(
            `UPDATE matches
             SET locked_innings = $2, locked_over = $3, locked_at = now()
             WHERE id = $1`,
            [matchId, delivery.innings, delivery.over]
          );
        }

        // Single writer computes monotonic seq (never uses PostgreSQL SEQUENCE to avoid gaps)
        const { rows: seqRows } = await client.query(
          `SELECT COALESCE(MAX(seq), 0)::int AS max_seq FROM balls WHERE match_id = $1`,
          [matchId]
        );
        const nextSeq = seqRows[0].max_seq + 1;
        const tsMs = Date.now();

        const provisionalBall = {
          type: 'ball',
          matchId,
          seq: nextSeq,
          cycle: prevState.cycle,
          innings: delivery.innings,
          over: delivery.over,
          ball: delivery.ball,
          batter: delivery.batter,
          bowler: delivery.bowler,
          runs: delivery.runs,
          extraType: delivery.extraType,
          wicket: delivery.wicket,
          score: { runs: 0, wickets: 0, legalBalls: 0 },
          ts: tsMs,
        };

        nextState = applyBall(prevState, provisionalBall);
        const innAfter = nextState.innings[delivery.innings];
        const score = {
          runs: innAfter.runs,
          wickets: innAfter.wickets,
          legalBalls: innAfter.legalBalls,
        };

        ballMsg = {
          ...provisionalBall,
          score,
        };

        const { rows: insertedBall } = await client.query(
          `INSERT INTO balls (
             match_id, seq, cycle, innings, over_no, ball_no, is_legal,
             batter, bowler, runs_bat, runs_extra, extra_type, wicket, ts
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb,now())
           RETURNING ts`,
          [
            matchId,
            ballMsg.seq,
            ballMsg.cycle,
            ballMsg.innings,
            ballMsg.over,
            ballMsg.ball,
            delivery.isLegal,
            ballMsg.batter,
            ballMsg.bowler,
            ballMsg.runs.bat,
            ballMsg.runs.extra,
            ballMsg.extraType,
            ballMsg.wicket ? JSON.stringify(ballMsg.wicket) : null,
          ]
        );
        // Align ball timestamp with PostgreSQL clock so prediction lock checks never skew across hosts
        if (insertedBall[0]?.ts) {
          ballMsg.ts =
            insertedBall[0].ts instanceof Date
              ? insertedBall[0].ts.getTime()
              : new Date(insertedBall[0].ts).getTime();
        }

        await client.query(
          `UPDATE matches
           SET state = $2::jsonb, cycle = $3, updated_at = now()
           WHERE id = $1`,
          [matchId, JSON.stringify(nextState), nextState.cycle]
        );

        await client.query('COMMIT');

        // Determine if an over or innings just completed for prediction settlement
        const overCompleted = delivery.isLegal && innAfter.legalBalls % 6 === 0;
        const inningsEnded = innAfter.status === 'completed';
        if (overCompleted || inningsEnded) {
          shouldSettleOver = {
            cycle: ballMsg.cycle,
            innings: ballMsg.innings,
            over: delivery.over,
            inningsEnded,
          };
        }
        if (inningsEnded) {
          inningsJustCompleted = {
            cycle: ballMsg.cycle,
            innings: ballMsg.innings,
            state: nextState,
          };
        }
        if (nextState.status === 'completed') {
          matchJustCompleted = true;
        }
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }

      // Broadcast ball immediately AFTER commit
      await bus.publish(matchId, ballMsg);

      // Settle predictions and push updated leaderboard right after over/innings closes
      if (shouldSettleOver && settlePredictions) {
        try {
          const settledCount = await settlePredictions(pool, matchId, shouldSettleOver);
          if (settledCount > 0 && getLeaderboard) {
            const leaderboard = await getLeaderboard(pool, matchId);
            await bus.publish(matchId, {
              type: 'leaderboard',
              matchId,
              rows: leaderboard,
              ts: Date.now(),
            });
          }
        } catch (err) {
          console.error('[engine] prediction settlement failed:', err.message);
        }
      }

      // Fire-and-forget side paths: slow LLM or push never delays ball delivery
      if (commentaryQueue) {
        commentaryQueue.enqueue(ballMsg, nextState.squads);
      }
      if (inningsJustCompleted && summaryService) {
        summaryService
          .generateAndStore(matchId, inningsJustCompleted.cycle, inningsJustCompleted.innings, inningsJustCompleted.state)
          .then((summary) => {
            if (summary) {
              bus.publish(matchId, {
                type: 'summary',
                matchId,
                cycle: inningsJustCompleted.cycle,
                innings: inningsJustCompleted.innings,
                lines: summary.lines,
                source: summary.source,
                ts: Date.now(),
              });
            }
          })
          .catch((err) => console.error('[engine] summary error:', err.message));
      }
      if (ballMsg.wicket && pushService) {
        pushService.notifyWicket(ballMsg, nextState).catch((err) => {
          console.error('[engine] push error:', err.message);
        });
      }

      return {
        ball: ballMsg,
        status: nextState.status,
        matchJustCompleted,
        inningsEnded: Boolean(inningsJustCompleted),
        cycle: nextState.cycle,
      };
    });
  }

  function stop() {
    stopped = true;
  }

  return {
    bowlOneBall,
    stop,
  };
}
