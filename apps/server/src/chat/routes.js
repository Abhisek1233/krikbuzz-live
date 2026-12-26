import { Router } from 'express';
import { chatInputSchema } from '@krikbuzz/shared';

/**
 * Fan chat router mounted at /api/matches/:id/chat.
 * Persists messages to PostgreSQL and broadcasts over WebSocket.
 */
export function createChatRouter({ pool, bus, requireAuth, rateLimiter, moderator }) {
  const router = Router({ mergeParams: true });

  router.get('/chat', async (req, res, next) => {
    try {
      const matchId = req.params.id;
      const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 50));

      const { rows } = await pool.query(
        `SELECT m.id::int AS id,
                m.match_id AS "matchId",
                m.user_id::int AS "userId",
                u.name AS "userName",
                u.role AS "userRole",
                m.body,
                m.body AS text,
                m.created_at AS "createdAt"
         FROM messages m
         JOIN users u ON u.id = m.user_id
         WHERE m.match_id = $1
         ORDER BY m.id DESC
         LIMIT $2`,
        [matchId, limit]
      );

      return res.status(200).json({ messages: rows.reverse() });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/chat', requireAuth, async (req, res, next) => {
    try {
      const matchId = req.params.id;
      const parsed = chatInputSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          error: parsed.error.issues[0]?.message ?? 'Invalid chat message',
        });
      }

      // Check match exists
      const { rows: matchRows } = await pool.query('SELECT 1 FROM matches WHERE id = $1', [
        matchId,
      ]);
      if (matchRows.length === 0) {
        return res.status(404).json({ error: 'Match not found' });
      }

      // Rate limit: 5 messages per 10 s sliding window
      const rate = await rateLimiter.check(req.user.id);
      if (!rate.allowed) {
        res.set('Retry-After', String(rate.retryAfter));
        return res.status(429).json({
          error: `Too fast. Try again in ${rate.retryAfter} s`,
          retryAfter: rate.retryAfter,
        });
      }

      // Two-stage moderation (local Hinglish+English list, then LLM classifier)
      const mod = await moderator.check(parsed.data.body);
      if (!mod.allowed) {
        return res.status(422).json({
          error:
            mod.reason === 'prompt_injection_attempt'
              ? 'Message blocked by chat moderation rules'
              : 'Message blocked: please keep fan chat respectful',
          reason: mod.reason,
        });
      }

      const { rows } = await pool.query(
        `INSERT INTO messages (match_id, user_id, body)
         VALUES ($1, $2, $3)
         RETURNING id::int AS id, match_id AS "matchId", user_id::int AS "userId",
                   body, created_at AS "createdAt"`,
        [matchId, req.user.id, parsed.data.body]
      );

      const message = {
        ...rows[0],
        text: rows[0].body,
        userName: req.user.name,
        userRole: req.user.role,
      };

      await bus.publish(matchId, {
        type: 'chat',
        matchId,
        message,
        ts: Date.now(),
      });

      return res.status(201).json({ message });
    } catch (err) {
      return next(err);
    }
  });

  return router;
}
