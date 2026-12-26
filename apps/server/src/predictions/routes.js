import { Router } from 'express';
import { getOpenPredictionTarget, predictionInputSchema } from '@krikbuzz/shared';
import { getLeaderboard } from './settle.js';

/**
 * Predictions & leaderboard router mounted under /api/matches/:id.
 * @param {{ pool: import('pg').Pool, requireAuth: Function }} deps
 */
export function createPredictionsRouter({ pool, requireAuth }) {
  const router = Router({ mergeParams: true });

  router.post('/predictions', requireAuth, async (req, res, next) => {
    try {
      const matchId = req.params.id;
      const parsed = predictionInputSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          error: parsed.error.issues[0]?.message ?? 'Invalid prediction input',
        });
      }

      const { rows: matchRows } = await pool.query(
        `SELECT id, state, cycle::int AS cycle,
                locked_innings::int AS locked_innings, locked_over::int AS locked_over
         FROM matches
         WHERE id = $1`,
        [matchId]
      );
      if (matchRows.length === 0) {
        return res.status(404).json({ error: 'Match not found' });
      }

      const match = matchRows[0];
      const openTarget = getOpenPredictionTarget(match.state);
      if (!openTarget) {
        return res.status(409).json({ error: 'No over is currently open for prediction' });
      }

      const targetInnings = parsed.data.innings ?? openTarget.innings;
      const targetOver = parsed.data.over ?? openTarget.over;

      // Enforce that client can only predict the currently open future over
      if (targetInnings !== openTarget.innings || targetOver !== openTarget.over) {
        return res.status(409).json({
          error: `Locked. Over ${targetOver} is not open for prediction`,
          openPrediction: openTarget,
        });
      }

      // Reject if the over has already been locked or has any ball recorded
      const isLocked =
        match.locked_innings === targetInnings && match.locked_over === targetOver;
      if (isLocked) {
        return res.status(409).json({
          error: `Locked. Over ${targetOver} has started`,
        });
      }

      const { rows: existingBall } = await pool.query(
        `SELECT 1 FROM balls
         WHERE match_id = $1 AND cycle = $2 AND innings = $3 AND over_no = $4
         LIMIT 1`,
        [matchId, match.cycle, targetInnings, targetOver]
      );
      if (existingBall.length > 0) {
        return res.status(409).json({
          error: `Locked. Over ${targetOver} has started`,
        });
      }

      // Unique constraint stops concurrent duplicate submissions; no returned row => 409
      const { rows } = await pool.query(
        `INSERT INTO predictions (user_id, match_id, cycle, innings, over_no, bucket, status)
         VALUES ($1, $2, $3, $4, $5, $6, 'open')
         ON CONFLICT (user_id, match_id, cycle, innings, over_no) DO NOTHING
         RETURNING id::int AS id, match_id AS "matchId", cycle::int AS cycle,
                   innings::int AS innings, over_no::int AS over,
                   bucket, status, points::int AS points, created_at AS "createdAt"`,
        [req.user.id, matchId, match.cycle, targetInnings, targetOver, parsed.data.bucket]
      );

      if (rows.length === 0) {
        return res.status(409).json({
          error: `You already predicted over ${targetOver}`,
        });
      }

      return res.status(201).json({ prediction: rows[0] });
    } catch (err) {
      return next(err);
    }
  });

  router.get('/predictions/me', requireAuth, async (req, res, next) => {
    try {
      const matchId = req.params.id;
      const { rows } = await pool.query(
        `SELECT id::int AS id, cycle::int AS cycle, innings::int AS innings,
                over_no::int AS over, bucket, status, points::int AS points,
                created_at AS "createdAt"
         FROM predictions
         WHERE match_id = $1 AND user_id = $2
         ORDER BY id DESC
         LIMIT 25`,
        [matchId, req.user.id]
      );
      return res.status(200).json({ predictions: rows });
    } catch (err) {
      return next(err);
    }
  });

  router.get('/leaderboard', async (req, res, next) => {
    try {
      const rows = await getLeaderboard(pool, req.params.id);
      return res.status(200).json({ leaderboard: rows });
    } catch (err) {
      return next(err);
    }
  });

  return router;
}
