import { templateCommentary } from '@krikbuzz/shared';

function badgeMeta(ball) {
  if (ball.wicket) {
    return { text: 'WICKET', className: 'bg-brick text-white' };
  }
  if (ball.extraType === 'wide') {
    return { text: ball.runs.extra > 1 ? `${ball.runs.extra}WD` : 'WD', className: 'bg-sky text-ink border border-blue/25' };
  }
  if (ball.extraType === 'noball') {
    const total = ball.runs.bat + ball.runs.extra;
    return { text: total > 1 ? `${total}NB` : 'NB', className: 'bg-sky text-ink border border-blue/25' };
  }
  if (ball.extraType === 'bye') {
    return { text: `${ball.runs.extra}B`, className: 'bg-white border border-line text-grey' };
  }
  if (ball.extraType === 'legbye') {
    return { text: `${ball.runs.extra}LB`, className: 'bg-white border border-line text-grey' };
  }
  if (ball.runs.bat === 6) {
    return { text: 'SIX', className: 'bg-amber text-ink' };
  }
  if (ball.runs.bat === 4) {
    return { text: 'FOUR', className: 'bg-blue text-white' };
  }
  if (ball.runs.bat === 0) {
    return { text: 'DOT', className: 'bg-white/90 border border-line text-grey' };
  }
  return { text: String(ball.runs.bat), className: 'bg-white border border-line text-ink' };
}

/**
 * Ball-by-ball feed grouped by over with thin dividers and plain crisp rows.
 */
export function BallFeed({ balls, commentary, lastBallEvent }) {
  if (!balls || balls.length === 0) {
    return (
      <div className="glass-inset rounded-2xl p-6 text-center">
        <p className="text-sm font-semibold text-ink">Waiting for the first ball</p>
        <p className="mt-1 text-xs text-grey">
          Deliveries appear here in sequence as soon as the bowler runs in.
        </p>
      </div>
    );
  }

  // Group newest-first by innings + over
  const groups = [];
  const reversed = [...balls].sort((a, b) => b.seq - a.seq);
  for (const ball of reversed) {
    const key = `${ball.cycle}:${ball.innings}:${ball.over}`;
    let group = groups.find((g) => g.key === key);
    if (!group) {
      group = {
        key,
        innings: ball.innings,
        over: ball.over,
        runs: 0,
        wickets: 0,
        balls: [],
      };
      groups.push(group);
    }
    group.balls.push(ball);
    group.runs += ball.runs.bat + ball.runs.extra;
    if (ball.wicket) group.wickets += 1;
  }

  return (
    <div className="space-y-4">
      {groups.map((group) => (
        <section key={group.key} aria-label={`Innings ${group.innings}, over ${group.over}`}>
          <div className="mb-1.5 flex items-center justify-between border-b border-line pb-1.5 px-1">
            <h2 className="font-score text-lg font-bold tracking-tight text-ink">
              Innings {group.innings} · Over {group.over}
            </h2>
            <span className="text-xs font-semibold text-grey tabular-nums">
              {group.runs} runs{group.wickets > 0 ? ` · ${group.wickets} wkt` : ''}
            </span>
          </div>

          <ol className="divide-y divide-line/80">
            {group.balls.map((ball) => {
              const badge = badgeMeta(ball);
              const text = commentary?.[ball.seq] || ball.commentary || templateCommentary(ball);
              const overDisplay = `${Math.max(0, ball.over - 1)}.${ball.ball}`;
              const isFresh = ball.seq === lastBallEvent?.seq;

              const accentClass = ball.wicket
                ? 'border-l-[3px] border-l-brick pl-3 bg-brick/[0.03]'
                : ball.runs.bat === 6
                  ? 'border-l-[3px] border-l-amber pl-3 bg-amber/[0.05]'
                  : ball.runs.bat === 4
                    ? 'border-l-[3px] border-l-blue pl-3 bg-sky/30'
                    : 'border-l-[3px] border-l-transparent pl-3';

              return (
                <li
                  key={ball.seq}
                  className={`flex items-start gap-3 py-3 pr-2 transition-colors ${accentClass} ${
                    isFresh ? 'animate-row-enter' : ''
                  }`}
                >
                  <span className="mt-1 w-9 shrink-0 font-score text-sm font-semibold text-grey tabular-nums">
                    {overDisplay}
                  </span>
                  <span
                    className={`mt-0.5 inline-flex min-w-[3.4rem] shrink-0 items-center justify-center rounded-lg px-2 py-0.5 font-score text-xs font-bold tracking-wide tabular-nums ${badge.className}`}
                  >
                    {badge.text}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium leading-snug text-ink">{text}</p>
                    <p className="mt-0.5 text-xs text-grey tabular-nums">
                      {ball.bowler} to {ball.batter} · #{ball.seq}
                    </p>
                  </div>
                </li>
              );
            })}
          </ol>
        </section>
      ))}
    </div>
  );
}
