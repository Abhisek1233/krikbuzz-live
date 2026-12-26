import { Router } from 'express';
import { pushSubscriptionSchema } from '@krikbuzz/shared';

/**
 * Web Push subscription endpoints (Phase 11).
 */
export function createPushRouter({ pool, pushService }) {
  const router = Router();

  router.get('/vapid-public-key', (_req, res) => {
    return res.status(200).json({
      enabled: pushService.configured,
      publicKey: pushService.publicKey,
    });
  });

  router.post('/subscribe', async (req, res, next) => {
    try {
      if (!pushService.configured) {
        return res.status(503).json({ error: 'Web Push is not configured on this server' });
      }
      const parsed = pushSubscriptionSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Invalid push subscription' });
      }
      const { endpoint, keys } = parsed.data;
      await pool.query(
        `INSERT INTO push_subscriptions (endpoint, p256dh, auth, user_id)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (endpoint) DO UPDATE
         SET p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth`,
        [endpoint, keys.p256dh, keys.auth, req.user?.id ?? null]
      );
      return res.status(201).json({ subscribed: true });
    } catch (err) {
      return next(err);
    }
  });

  router.delete('/subscribe', async (req, res, next) => {
    try {
      const endpoint = req.body?.endpoint;
      if (typeof endpoint === 'string' && endpoint.length > 0) {
        await pool.query('DELETE FROM push_subscriptions WHERE endpoint = $1', [endpoint]);
      }
      return res.status(200).json({ unsubscribed: true });
    } catch (err) {
      return next(err);
    }
  });

  return router;
}
