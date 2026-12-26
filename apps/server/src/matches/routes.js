import { Router } from 'express';
import jwt from 'jsonwebtoken';
import { askInputSchema, simulateInputSchema, buildScorecard } from '@krikbuzz/shared';
import { getBallsAfter } from './ballRepository.js';
import { getMatchSnapshot } from './snapshot.js';

/**
 * Matches router mounted at /api/matches.
 * Serves match list, snapshot, ball replay, Ask, innings summary, and admin simulate.
 */
export function createMatchesRouter({
  pool,
  env,
  engine,
  leaderLock,
  askService,
  requireAuth,
  requireRole,
}) {
  const router = Router();

  function optionalUserId(req) {
    const header = req.headers.authorization;
    if (!header || !header.startsWith('Bearer ')) return null;
    try {
      const payload = jwt.verify(header.slice('Bearer '.length).trim(), env.JWT_SECRET);
      return Number(payload.sub);
    } catch {
      return null;
    }
  }

  router.get('/', async (_req, res, next) => {
    try {
      const { rows } = await pool.query(
        `SELECT id, teams, state, cycle::int AS cycle, updated_at
         FROM matches
         ORDER BY id ASC`
      );

      const matches = rows.map((row) => {
        const scorecard = buildScorecard(row.state);
        const currentInn =
          scorecard.innings.find((i) => i.number === scorecard.currentInnings) ??
          scorecard.innings[0] ??
          null;
        return {
          id: row.id,
          cycle: row.cycle,
          teams: row.teams,
          maxOvers: row.state.maxOvers,
          status: row.state.status,
          result: row.state.result,
          lastSeq: Number(row.state.lastSeq ?? 0),
          currentInnings: scorecard.currentInnings,
          score: currentInn
            ? {
                battingTeam: currentInn.team?.name,
                runs: currentInn.runs,
                wickets: currentInn.wickets,
                overs: currentInn.overs,
                runRate: currentInn.runRate,
              }
            : null,
          updatedAt: row.updated_at,
        };
      });

      return res.status(200).json({ matches });
    } catch (err) {
      return next(err);
    }
  });

  router.get('/:id', async (req, res, next) => {
    try {
      const userId = optionalUserId(req);
      const snapshot = await getMatchSnapshot(pool, req.params.id, userId);
      if (!snapshot) {
        return res.status(404).json({ error: 'Match not found' });
      }
      return res.status(200).json(snapshot);
    } catch (err) {
      return next(err);
    }
  });

  router.get('/:id/balls', async (req, res, next) => {
    try {
      const rawSince = req.query.since;
      let since = 0;
      if (rawSince !== undefined && rawSince !== '') {
        const parsed = Number(rawSince);
        if (!Number.isFinite(parsed) || parsed < 0 || parsed > 2_147_483_647) {
          since = 0;
        } else {
          since = Math.floor(parsed);
        }
      }

      const { rows: exists } = await pool.query('SELECT 1 FROM matches WHERE id = $1', [
        req.params.id,
      ]);
      if (exists.length === 0) {
        return res.status(404).json({ error: 'Match not found' });
      }

      const balls = await getBallsAfter(pool, req.params.id, since);
      return res.status(200).json({ balls });
    } catch (err) {
      return next(err);
    }
  });

  router.get('/:id/summary', async (req, res, next) => {
    try {
      const { rows: matchRows } = await pool.query(
        'SELECT cycle::int AS cycle FROM matches WHERE id = $1',
        [req.params.id]
      );
      if (matchRows.length === 0) {
        return res.status(404).json({ error: 'Match not found' });
      }
      const { rows } = await pool.query(
        `SELECT innings::int AS innings, lines, source, created_at AS "createdAt"
         FROM innings_summaries
         WHERE match_id = $1 AND cycle = $2
         ORDER BY innings ASC`,
        [req.params.id, matchRows[0].cycle]
      );
      return res.status(200).json({ summaries: rows });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/:id/ask', requireAuth, async (req, res, next) => {
    try {
      const parsed = askInputSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          error: parsed.error.issues[0]?.message ?? 'Ask a valid question',
        });
      }

      const result = await askService.answerQuestion(req.params.id, parsed.data.question);
      if (!result) {
        return res.status(404).json({ error: 'Match not found' });
      }
      return res.status(200).json(result);
    } catch (err) {
      return next(err);
    }
  });

  router.post('/:id/simulate', requireAuth, requireRole('admin'), async (req, res, next) => {
    try {
      const parsed = simulateInputSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Invalid simulate body' });
      }

      // G1: If this instance is not the Redis leader and a leader URL is configured, forward
      if (leaderLock && !leaderLock.isLeader && env.LEADER_INTERNAL_URL) {
        const target = `${env.LEADER_INTERNAL_URL.replace(/\/$/, '')}/api/matches/${encodeURIComponent(req.params.id)}/simulate`;
        try {
          const forwarded = await fetch(target, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: req.headers.authorization,
            },
            body: JSON.stringify(parsed.data ?? {}),
            signal: AbortSignal.timeout(5000),
          });
          const data = await forwarded.json();
          return res.status(forwarded.status).json(data);
        } catch {
          return res.status(502).json({ error: 'Leader instance unreachable' });
        }
      }

      const result = await engine.bowlOneBall(req.params.id, {
        outcome: parsed.data?.outcome,
      });
      return res.status(201).json(result);
    } catch (err) {
      if (err.status === 404) {
        return res.status(404).json({ error: err.message });
      }
      return next(err);
    }
  });

  return router;
}
