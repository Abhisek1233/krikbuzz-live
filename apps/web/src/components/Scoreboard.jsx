import { ballBadgeLabel } from '@krikbuzz/shared';

function circleToneClass(ball) {
  if (!ball) {
    return 'bg-white/45 border-line/90 text-grey';
  }
  if (ball.isWicket) {
    return 'bg-brick border-brick text-white shadow-sm';
  }
  if (ball.batRuns === 6) {
    return 'bg-amber border-amber text-ink shadow-sm';
  }
  if (ball.batRuns === 4) {
    return 'bg-blue border-blue text-white shadow-sm';
  }
  if (ball.extraType === 'wide' || ball.extraType === 'noball') {
    return 'bg-white/85 border-amber text-ink';
  }
  if (ball.runs === 0) {
    return 'bg-white/80 border-grey/35 text-grey';
  }
  return 'bg-white/95 border-blue/35 text-ink';
}

function ConnectionBadge({ state, savedOfflineAt }) {
  const timeStr = savedOfflineAt
    ? new Date(savedOfflineAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : '';

  if (state === 'live') {
    return (
      <span className="glass-pill inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold text-grass">
        <span className="inline-block h-2 w-2 rounded-full bg-grass" aria-hidden="true" />
        Live
      </span>
    );
  }
  if (state === 'reconnecting') {
    return (
      <span className="glass-pill inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold text-ink">
        <span className="inline-block h-2 w-2 rounded-full bg-amber" aria-hidden="true" />
        Catching up
      </span>
    );
  }
  return (
    <span className="glass-pill inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold text-brick">
      <span className="inline-block h-2 w-2 rounded-full bg-brick" aria-hidden="true" />
      Offline{timeStr ? ` · saved ${timeStr}` : ''}
    </span>
  );
}

/**
 * Sticky liquid-glass Scoreboard board featuring the signature Over Strip:
 * six circular balls that fill as legal deliveries are bowled, plus extra chips
 * for wides and no-balls.
 */
export function Scoreboard({ scorecard, connectionState, savedOfflineAt, lastBallEvent }) {
  if (!scorecard) return null;

  const activeInn =
    scorecard.innings.find((i) => i.number === scorecard.currentInnings) ??
    scorecard.innings[0] ??
    null;
  if (!activeInn) return null;

  const firstInn = scorecard.innings.find((i) => i.number === 1);
  const strikerObj = activeInn.batters.find((b) => b.name === activeInn.striker);
  const nonStrikerObj = activeInn.batters.find((b) => b.name === activeInn.nonStriker);
  const bowlerObj = activeInn.bowlers.find((bw) => bw.name === activeInn.currentBowler);

  // Split current over balls into 6 legal slots + any illegal extra deliveries
  const currentBalls = activeInn.currentOverBalls ?? [];
  const legalSlotBalls = currentBalls.filter((b) => b.isLegal);
  const extraChipBalls = currentBalls.filter((b) => !b.isLegal);
  const overSlots = Array.from({ length: 6 }, (_, idx) => legalSlotBalls[idx] ?? null);

  const isWicketPulse = lastBallEvent?.isWicket;
  const scoreBumpKey = `score-${activeInn.runs}-${activeInn.wickets}`;

  return (
    <section
      aria-label="Live scoreboard"
      className={`glass-scoreboard rounded-3xl p-4 sm:p-5 ${
        isWicketPulse ? 'animate-wicket-pulse' : ''
      }`}
    >
      {/* Top row: team name, match state, connection pill */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="glass-pill inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl font-score text-sm font-bold text-blue">
            {activeInn.team?.shortName ?? 'TM'}
          </span>
          <div className="min-w-0">
            <h1 className="truncate font-score text-2xl font-bold leading-none tracking-tight text-ink sm:text-3xl">
              {activeInn.team?.name ?? 'Match'}
            </h1>
            <p className="mt-0.5 text-xs font-medium text-grey">
              Innings {activeInn.number} vs {activeInn.bowlingTeam?.name} · Cycle {scorecard.cycle}
            </p>
          </div>
        </div>
        <ConnectionBadge state={connectionState} savedOfflineAt={savedOfflineAt} />
      </div>

      {/* Center hero score + rates */}
      <div className="mt-3 flex flex-wrap items-end justify-between gap-x-4 gap-y-2 border-b border-white/70 pb-3">
        <div className="flex items-baseline gap-3">
          <span
            key={scoreBumpKey}
            className="animate-score-bump font-score text-5xl font-extrabold leading-none tracking-tight text-ink tabular-nums sm:text-6xl"
          >
            {activeInn.runs}/{activeInn.wickets}
          </span>
          <span className="font-score text-xl font-semibold text-grey tabular-nums sm:text-2xl">
            {activeInn.overs} / {scorecard.maxOvers} ov
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-sm tabular-nums">
          <span className="glass-pill rounded-xl px-2.5 py-1 font-medium text-ink">
            <span className="text-grey">RR </span>
            <strong className="font-score text-base font-bold">{activeInn.runRate}</strong>
          </span>
          {activeInn.target !== null && (
            <>
              <span className="glass-pill rounded-xl px-2.5 py-1 font-medium text-ink">
                <span className="text-grey">Need </span>
                <strong className="font-score text-base font-bold">
                  {activeInn.runsNeeded} ({activeInn.ballsRemaining})
                </strong>
              </span>
              {activeInn.requiredRate && (
                <span className="glass-pill rounded-xl px-2.5 py-1 font-medium text-ink">
                  <span className="text-grey">RRR </span>
                  <strong className="font-score text-base font-bold">
                    {activeInn.requiredRate}
                  </strong>
                </span>
              )}
            </>
          )}
        </div>
      </div>

      {/* Result or innings context banner */}
      {(scorecard.result || scorecard.status === 'innings_break' || (firstInn && activeInn.number === 2)) && (
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs font-semibold">
          {scorecard.result ? (
            <span className="rounded-xl bg-grass px-2.5 py-1 text-white">{scorecard.result}</span>
          ) : scorecard.status === 'innings_break' ? (
            <span className="rounded-xl bg-amber px-2.5 py-1 text-ink">
              Innings break · Target {(firstInn?.runs ?? 0) + 1}
            </span>
          ) : (
            <span className="text-grey tabular-nums">
              1st innings: {firstInn.team?.shortName} {firstInn.runs}/{firstInn.wickets} (
              {firstInn.overs} ov) · Target {activeInn.target}
            </span>
          )}
          <span className="text-grey tabular-nums">
            P&apos;ship {activeInn.partnership?.runs ?? 0} ({activeInn.partnership?.balls ?? 0})
          </span>
        </div>
      )}

      {/* Crease batters and current bowler */}
      <div className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
        <div className="glass-pill flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-2xl px-3 py-2">
          <div className="flex min-w-0 items-center gap-1.5 font-semibold text-ink">
            <span className="truncate">{strikerObj?.name ?? activeInn.striker}*</span>
            <span className="text-grey tabular-nums">
              {strikerObj?.runs ?? 0} ({strikerObj?.balls ?? 0})
            </span>
          </div>
          {nonStrikerObj && (
            <div className="flex min-w-0 items-center gap-1.5 text-grey">
              <span className="truncate">{nonStrikerObj.name}</span>
              <span className="tabular-nums">
                {nonStrikerObj.runs} ({nonStrikerObj.balls})
              </span>
            </div>
          )}
        </div>

        <div className="glass-pill flex items-center justify-between gap-2 rounded-2xl px-3 py-2">
          <span className="truncate font-semibold text-ink">
            {bowlerObj?.name ?? activeInn.currentBowler}
          </span>
          <span className="shrink-0 font-medium text-grey tabular-nums">
            {bowlerObj?.wickets ?? 0}/{bowlerObj?.runs ?? 0} ({bowlerObj?.overs ?? '0.0'})
          </span>
        </div>
      </div>

      {/* Signature Over Strip */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <div
          className="flex flex-wrap items-center gap-2"
          role="group"
          aria-label={`Over ${activeInn.currentOverNumber} deliveries`}
        >
          {overSlots.map((slot, idx) => {
            const label = slot
              ? slot.label === '0'
                ? '·'
                : slot.label
              : '';
            const accessible = slot
              ? `Ball ${idx + 1}: ${slot.isWicket ? 'Wicket' : slot.label === '0' ? 'Dot ball' : `${slot.label} runs`}`
              : `Ball ${idx + 1}: pending`;
            return (
              <span
                key={slot ? `ball-${slot.seq}` : `empty-${idx}`}
                aria-label={accessible}
                className={`inline-flex h-9 w-9 items-center justify-center rounded-full border font-score text-sm font-bold tabular-nums transition-colors ${circleToneClass(
                  slot
                )} ${slot && slot.seq === lastBallEvent?.seq ? 'animate-ball-pop' : ''}`}
              >
                {label}
              </span>
            );
          })}

          {extraChipBalls.map((extra) => (
            <span
              key={`extra-${extra.seq}`}
              aria-label={`Extra delivery: ${extra.label}`}
              className={`inline-flex h-8 items-center justify-center rounded-full border px-2.5 font-score text-xs font-bold tabular-nums ${circleToneClass(
                extra
              )} ${extra.seq === lastBallEvent?.seq ? 'animate-ball-pop' : ''}`}
            >
              {extra.label || ballBadgeLabel(extra)}
            </span>
          ))}
        </div>

        <span className="text-xs font-semibold text-grey tabular-nums">
          Over {activeInn.currentOverNumber}
        </span>
      </div>
    </section>
  );
}
