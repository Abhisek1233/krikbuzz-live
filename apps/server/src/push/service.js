import webpush from 'web-push';

/**
 * Optional Web Push notification service for wicket alerts (Phase 11).
 * Automatically disabled when VAPID keys are not supplied.
 */
export function createPushService({ pool, env }) {
  const configured = Boolean(env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY);

  if (configured) {
    webpush.setVapidDetails(env.VAPID_SUBJECT, env.VAPID_PUBLIC_KEY, env.VAPID_PRIVATE_KEY);
  }

  async function notifyWicket(ball, state) {
    if (!configured || !ball.wicket) return 0;

    const { rows } = await pool.query(
      `SELECT id::int AS id, endpoint, p256dh, auth FROM push_subscriptions`
    );
    if (rows.length === 0) return 0;

    const inn = state.innings?.[ball.innings];
    const team = state.teams?.find((t) => t.id === inn?.battingTeamId);
    const payload = JSON.stringify({
      title: `Wicket · ${team?.name ?? 'Match'} ${ball.score.runs}/${ball.score.wickets}`,
      body: `${ball.wicket.batter} (${ball.wicket.kind}) off ${ball.bowler}`,
      url: '/',
      seq: ball.seq,
    });

    let sent = 0;
    for (const sub of rows) {
      try {
        await webpush.sendNotification(
          { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
          payload
        );
        sent += 1;
      } catch (err) {
        if (err.statusCode === 404 || err.statusCode === 410) {
          await pool.query('DELETE FROM push_subscriptions WHERE id = $1', [sub.id]);
        }
      }
    }
    return sent;
  }

  return {
    configured,
    publicKey: env.VAPID_PUBLIC_KEY || null,
    notifyWicket,
  };
}
