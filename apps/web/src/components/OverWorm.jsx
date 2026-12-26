/**
 * Compact inline SVG Over Worm chart comparing cumulative runs per over
 * across both innings, with accessible figcaption + summary description.
 */
export function OverWorm({ scorecard }) {
  if (!scorecard || scorecard.innings.length === 0) return null;

  const maxOvers = scorecard.maxOvers || 5;
  const series = scorecard.innings.map((inn) => {
    let running = 0;
    const points = [{ over: 0, runs: 0 }];
    for (let ov = 1; ov <= maxOvers; ov += 1) {
      const val = inn.overTotals?.[String(ov)];
      if (val === undefined) break;
      running += Number(val);
      points.push({ over: ov, runs: running });
    }
    return {
      number: inn.number,
      name: inn.team?.shortName ?? `Inn ${inn.number}`,
      fullName: inn.team?.name ?? `Innings ${inn.number}`,
      color: inn.number === 1 ? 'var(--color-blue)' : 'var(--color-grass)',
      points,
    };
  });

  const maxRuns = Math.max(
    20,
    ...series.flatMap((s) => s.points.map((p) => p.runs))
  );
  const yCeiling = Math.ceil(maxRuns / 10) * 10;

  const width = 460;
  const height = 160;
  const pad = { top: 16, right: 20, bottom: 26, left: 34 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const xFor = (over) => pad.left + (over / maxOvers) * plotW;
  const yFor = (runs) => pad.top + plotH - (runs / yCeiling) * plotH;

  return (
    <figure className="glass-inset rounded-2xl p-4">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <figcaption className="font-score text-base font-bold tracking-tight text-ink">
          Over worm (cumulative runs)
        </figcaption>
        <div className="flex items-center gap-3 text-xs font-medium text-grey">
          {series.map((s) => (
            <span key={s.number} className="inline-flex items-center gap-1.5">
              <span
                className="inline-block h-2.5 w-2.5 rounded-full"
                style={{ backgroundColor: s.color }}
                aria-hidden="true"
              />
              {s.name}
            </span>
          ))}
        </div>
      </div>

      <svg
        role="img"
        aria-label={`Cumulative runs worm chart comparing ${series.map((s) => s.fullName).join(' and ')} over ${maxOvers} overs`}
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-auto max-h-[190px] overflow-visible"
      >
        <defs>
          <linearGradient id="worm-fill-1" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--color-blue)" stopOpacity="0.18" />
            <stop offset="100%" stopColor="var(--color-blue)" stopOpacity="0.01" />
          </linearGradient>
          <linearGradient id="worm-fill-2" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--color-grass)" stopOpacity="0.18" />
            <stop offset="100%" stopColor="var(--color-grass)" stopOpacity="0.01" />
          </linearGradient>
        </defs>
        {[0, 0.5, 1].map((step) => {
          const val = Math.round(yCeiling * step);
          const y = yFor(val);
          return (
            <g key={step}>
              <line
                x1={pad.left}
                x2={width - pad.right}
                y1={y}
                y2={y}
                stroke="var(--color-line)"
                strokeWidth="1"
              />
              <text
                x={pad.left - 8}
                y={y + 4}
                textAnchor="end"
                fill="var(--color-grey)"
                fontSize="11"
              >
                {val}
              </text>
            </g>
          );
        })}

        {Array.from({ length: maxOvers + 1 }, (_, ov) => (
          <text
            key={ov}
            x={xFor(ov)}
            y={height - 7}
            textAnchor="middle"
            fill="var(--color-grey)"
            fontSize="11"
          >
            {ov}
          </text>
        ))}

        {series.map((s) => {
          if (s.points.length < 2) return null;
          const d = s.points
            .map((p, i) => `${i === 0 ? 'M' : 'L'} ${xFor(p.over)} ${yFor(p.runs)}`)
            .join(' ');
          const last = s.points.at(-1);
          const areaD = `${d} L ${xFor(last.over)} ${yFor(0)} L ${xFor(0)} ${yFor(0)} Z`;
          return (
            <g key={s.number}>
              <path d={areaD} fill={`url(#worm-fill-${s.number})`} />
              <path
                d={d}
                fill="none"
                stroke={s.color}
                strokeWidth="2.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              {s.points.slice(1).map((p) => (
                <circle
                  key={`${s.number}-${p.over}`}
                  cx={xFor(p.over)}
                  cy={yFor(p.runs)}
                  r="3.5"
                  fill="var(--color-white)"
                  stroke={s.color}
                  strokeWidth="2.2"
                >
                  <title>{`${s.fullName} after over ${p.over}: ${p.runs} runs`}</title>
                </circle>
              ))}
              <text
                x={xFor(last.over) + 6}
                y={yFor(last.runs) + 4}
                fill={s.color}
                fontSize="11"
                fontWeight="700"
              >
                {last.runs}
              </text>
            </g>
          );
        })}
      </svg>
    </figure>
  );
}
