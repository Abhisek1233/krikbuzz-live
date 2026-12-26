import { useEffect, useState } from 'react';
import { PREDICTION_BUCKETS } from '@krikbuzz/shared';
import { api } from '../lib/api.js';

const BUCKET_LABELS = {
  '0-5': '0–5 runs',
  '6-10': '6–10 runs',
  '11+': '11+ runs',
};

/**
 * Over prediction radio group + personal history + live numeric leaderboard.
 */
export function PredictionsPanel({
  matchId,
  openPrediction,
  leaderboard,
  isAuthenticated,
  onRequireAuth,
  onPredicted,
  user,
}) {
  const [selectedBucket, setSelectedBucket] = useState('6-10');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [myPredictions, setMyPredictions] = useState([]);

  useEffect(() => {
    if (!isAuthenticated) {
      setMyPredictions([]);
      return;
    }
    api
      .getMyPredictions(matchId)
      .then((res) => setMyPredictions(res.predictions ?? []))
      .catch(() => {});
  }, [isAuthenticated, matchId, leaderboard]);

  const userCurrentPick = openPrediction?.userPrediction;
  const locked = openPrediction?.locked;

  async function handleSubmit(e) {
    e.preventDefault();
    if (!isAuthenticated) {
      onRequireAuth();
      return;
    }
    if (!openPrediction || locked || userCurrentPick) return;

    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await api.submitPrediction(matchId, {
        bucket: selectedBucket,
        innings: openPrediction.innings,
        over: openPrediction.over,
      });
      onPredicted(res.prediction);
      setMyPredictions((prev) => [res.prediction, ...prev.slice(0, 24)]);
      setFeedback({
        type: 'ok',
        text: `Saved: ${res.prediction.bucket} for innings ${res.prediction.innings}, over ${res.prediction.over}.`,
      });
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-4">
      <section className="glass-inset rounded-2xl p-4" aria-label="Next over prediction">
        {!openPrediction ? (
          <div>
            <h2 className="font-score text-xl font-bold text-ink">Predictions closed</h2>
            <p className="mt-1 text-sm text-grey">
              This over is the final over of the match. New predictions open when the next cycle starts.
            </p>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-score text-xl font-bold text-ink">
                  Predict over {openPrediction.over}
                </h2>
                <p className="text-xs text-grey">
                  Innings {openPrediction.innings} · 10 pts exact, 3 pts adjacent
                </p>
              </div>
              {locked ? (
                <span className="rounded-lg bg-brick/15 px-2.5 py-1 text-xs font-semibold text-brick">
                  Locked. Over {openPrediction.over} has started
                </span>
              ) : userCurrentPick ? (
                <span className="rounded-lg bg-grass/15 px-2.5 py-1 text-xs font-semibold text-grass">
                  Locked in: {userCurrentPick.bucket}
                </span>
              ) : (
                <span className="rounded-lg bg-sky px-2.5 py-1 text-xs font-semibold text-blue">
                  Open
                </span>
              )}
            </div>

            <fieldset disabled={locked || Boolean(userCurrentPick) || submitting}>
              <legend className="visually-hidden">
                Choose total runs for innings {openPrediction.innings}, over {openPrediction.over}
              </legend>
              <div className="grid grid-cols-3 gap-2">
                {PREDICTION_BUCKETS.map((bucket) => {
                  const active = (userCurrentPick?.bucket ?? selectedBucket) === bucket;
                  const inputId = `pred-${bucket}`;
                  return (
                    <label
                      key={bucket}
                      htmlFor={inputId}
                      className={`glass-control flex min-h-[48px] cursor-pointer flex-col items-center justify-center rounded-2xl border px-2 py-2.5 text-center transition-colors ${
                        active
                          ? 'border-blue bg-sky text-ink shadow-sm'
                          : 'border-line bg-white/75 text-grey hover:border-blue/40 hover:text-ink'
                      } ${locked || userCurrentPick ? 'cursor-default opacity-85' : ''}`}
                    >
                      <input
                        id={inputId}
                        type="radio"
                        name="prediction-bucket"
                        value={bucket}
                        checked={active}
                        onChange={() => setSelectedBucket(bucket)}
                        className="visually-hidden"
                      />
                      <span className="font-score text-lg font-bold tabular-nums">{bucket}</span>
                      <span className="text-xs">{BUCKET_LABELS[bucket]}</span>
                    </label>
                  );
                })}
              </div>
            </fieldset>

            {feedback && (
              <p
                role={feedback.type === 'error' ? 'alert' : 'status'}
                className={`rounded-xl px-3 py-2 text-xs font-semibold ${
                  feedback.type === 'error'
                    ? 'bg-brick/10 text-brick'
                    : 'bg-grass/10 text-grass'
                }`}
              >
                {feedback.text}
              </p>
            )}

            {!userCurrentPick && !locked && (
              <button
                type="submit"
                disabled={submitting}
                className="glass-control min-h-[44px] w-full rounded-2xl bg-blue px-4 py-2.5 text-sm font-semibold text-white hover:bg-ink disabled:opacity-60"
              >
                {isAuthenticated
                  ? submitting
                    ? 'Saving prediction...'
                    : `Lock in ${selectedBucket} for over ${openPrediction.over}`
                  : 'Sign in to predict'}
              </button>
            )}
          </form>
        )}
      </section>

      {/* Leaderboard */}
      <section aria-labelledby="lb-heading" className="glass-inset rounded-2xl">
        <div className="flex items-center justify-between border-b border-line px-3.5 py-2.5">
          <h2 id="lb-heading" className="font-score text-lg font-bold text-ink">
            Leaderboard
          </h2>
          <span className="text-xs font-medium text-grey">Updates after each over</span>
        </div>

        {leaderboard.length === 0 ? (
          <p className="px-3.5 py-5 text-center text-sm text-grey">
            No settled predictions yet. Pick the next over to claim the top spot.
          </p>
        ) : (
          <div className="table-wrapper">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-line text-xs font-semibold text-grey">
                  <th scope="col" className="px-3.5 py-2">
                    #
                  </th>
                  <th scope="col" className="px-2 py-2">
                    Fan
                  </th>
                  <th scope="col" className="px-2 py-2 text-right">
                    Exact
                  </th>
                  <th scope="col" className="px-3.5 py-2 text-right">
                    Pts
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line/70">
                {leaderboard.map((row) => {
                  const isMe = user && row.userId === user.id;
                  return (
                    <tr key={row.userId} className={isMe ? 'bg-sky/55' : ''}>
                      <td className="px-3.5 py-2.5 font-score font-bold text-grey tabular-nums">
                        {row.rank}
                      </td>
                      <th scope="row" className="px-2 py-2.5 font-semibold text-ink">
                        {row.name}
                        {isMe ? ' (you)' : ''}
                      </th>
                      <td className="px-2 py-2.5 text-right text-grey tabular-nums">{row.exact}</td>
                      <td className="px-3.5 py-2.5 text-right font-score text-lg font-bold text-ink tabular-nums">
                        {row.points}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Personal history */}
      {myPredictions.length > 0 && (
        <section className="glass-inset rounded-2xl p-3.5">
          <h2 className="mb-2 font-score text-lg font-bold text-ink">Your picks</h2>
          <ul className="divide-y divide-line/70 text-xs">
            {myPredictions.slice(0, 6).map((p) => (
              <li key={p.id} className="flex items-center justify-between py-2 tabular-nums">
                <span className="font-medium text-ink">
                  Inn {p.innings} · Over {p.over} · <strong>{p.bucket}</strong>
                </span>
                <span
                  className={`font-semibold ${
                    p.status === 'settled'
                      ? p.points === 10
                        ? 'text-grass'
                        : p.points === 3
                          ? 'text-blue'
                          : 'text-grey'
                      : p.status === 'void'
                        ? 'text-brick'
                        : 'text-grey'
                  }`}
                >
                  {p.status === 'settled'
                    ? `+${p.points} pts`
                    : p.status === 'void'
                      ? 'Void'
                      : 'Open'}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
