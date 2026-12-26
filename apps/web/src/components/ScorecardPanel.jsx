import { useState } from 'react';

/**
 * Full Scorecard panel with batting, bowling, extras, fall of wickets,
 * and G2 Innings Summary highlights.
 */
export function ScorecardPanel({ scorecard, summaries }) {
  const [selectedInnings, setSelectedInnings] = useState(null);

  if (!scorecard || scorecard.innings.length === 0) {
    return (
      <div className="glass-inset rounded-2xl p-6 text-center">
        <p className="text-sm font-semibold text-ink">Scorecard not ready yet</p>
        <p className="mt-1 text-xs text-grey">Batting and bowling tables appear after ball 1.</p>
      </div>
    );
  }

  const activeNum = selectedInnings ?? scorecard.currentInnings;
  const inn = scorecard.innings.find((i) => i.number === activeNum) ?? scorecard.innings[0];
  const summary = summaries?.find((s) => s.innings === inn.number);

  return (
    <div className="space-y-4">
      {scorecard.innings.length > 1 && (
        <div className="flex gap-2" role="group" aria-label="Select innings">
          {scorecard.innings.map((item) => {
            const selected = item.number === inn.number;
            return (
              <button
                key={item.number}
                type="button"
                aria-pressed={selected}
                onClick={() => setSelectedInnings(item.number)}
                className={`glass-control min-h-[44px] flex-1 rounded-2xl border px-3 py-2 text-left text-sm font-semibold ${
                  selected
                    ? 'border-blue bg-sky text-ink'
                    : 'border-line bg-white/65 text-grey hover:text-ink'
                }`}
              >
                <span className="font-score text-base font-bold">{item.team?.name}</span>{' '}
                <span className="tabular-nums">
                  {item.runs}/{item.wickets} ({item.overs})
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* G2 Innings Summary */}
      {summary && summary.lines?.length > 0 && (
        <section
          aria-label={`Innings ${inn.number} summary`}
          className="glass-inset rounded-2xl border-l-4 border-l-blue p-3.5"
        >
          <div className="mb-2 flex items-center justify-between gap-2">
            <h2 className="font-score text-lg font-bold text-ink">
              Innings {inn.number} summary
            </h2>
            <span className="text-xs font-medium text-grey">
              {summary.source === 'llm' ? 'Verified notes' : 'Key facts'}
            </span>
          </div>
          <ul className="space-y-1.5 text-sm text-ink">
            {summary.lines.map((line, idx) => (
              <li key={idx} className="leading-snug">
                {line}
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Batting Table */}
      <div
        tabIndex={0}
        role="region"
        aria-labelledby={`bat-caption-${inn.number}`}
        className="table-wrapper glass-inset rounded-2xl"
      >
        <table className="w-full min-w-[21rem] border-collapse text-left text-sm">
          <caption
            id={`bat-caption-${inn.number}`}
            className="border-b border-line px-3.5 py-2.5 text-left font-score text-lg font-bold text-ink"
          >
            {inn.team?.name} batting
          </caption>
          <thead>
            <tr className="border-b border-line text-xs font-semibold text-grey">
              <th scope="col" className="px-3.5 py-2">
                Batter
              </th>
              <th scope="col" className="px-2 py-2 text-right">
                R
              </th>
              <th scope="col" className="px-2 py-2 text-right">
                B
              </th>
              <th scope="col" className="px-2 py-2 text-right">
                4s
              </th>
              <th scope="col" className="px-2 py-2 text-right">
                6s
              </th>
              <th scope="col" className="px-3.5 py-2 text-right">
                SR
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line/70">
            {inn.batters.map((b) => (
              <tr key={b.name} className={b.isStriker ? 'bg-sky/50' : ''}>
                <th scope="row" className="px-3.5 py-2.5 font-normal">
                  <div className="font-semibold text-ink">
                    {b.name}
                    {b.isStriker ? '*' : ''}
                  </div>
                  <div className="text-xs text-grey">{b.dismissal}</div>
                </th>
                <td className="px-2 py-2.5 text-right font-score text-base font-bold text-ink tabular-nums">
                  {b.runs}
                </td>
                <td className="px-2 py-2.5 text-right text-grey tabular-nums">{b.balls}</td>
                <td className="px-2 py-2.5 text-right text-grey tabular-nums">{b.fours}</td>
                <td className="px-2 py-2.5 text-right text-grey tabular-nums">{b.sixes}</td>
                <td className="px-3.5 py-2.5 text-right text-grey tabular-nums">
                  {b.strikeRate}
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-3.5 py-2.5 text-xs text-grey tabular-nums">
          <span>
            Extras: <strong className="text-ink">{inn.extras.total}</strong> (w {inn.extras.wide},
            nb {inn.extras.noball}, b {inn.extras.bye}, lb {inn.extras.legbye})
          </span>
          <span className="font-semibold text-ink">
            Total {inn.runs}/{inn.wickets} ({inn.overs} ov)
          </span>
        </div>
      </div>

      {/* Bowling Table */}
      <div
        tabIndex={0}
        role="region"
        aria-labelledby={`bowl-caption-${inn.number}`}
        className="table-wrapper glass-inset rounded-2xl"
      >
        <table className="w-full min-w-[21rem] border-collapse text-left text-sm">
          <caption
            id={`bowl-caption-${inn.number}`}
            className="border-b border-line px-3.5 py-2.5 text-left font-score text-lg font-bold text-ink"
          >
            {inn.bowlingTeam?.name} bowling
          </caption>
          <thead>
            <tr className="border-b border-line text-xs font-semibold text-grey">
              <th scope="col" className="px-3.5 py-2">
                Bowler
              </th>
              <th scope="col" className="px-2 py-2 text-right">
                O
              </th>
              <th scope="col" className="px-2 py-2 text-right">
                M
              </th>
              <th scope="col" className="px-2 py-2 text-right">
                R
              </th>
              <th scope="col" className="px-2 py-2 text-right">
                W
              </th>
              <th scope="col" className="px-3.5 py-2 text-right">
                Econ
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line/70">
            {inn.bowlers.map((bw) => (
              <tr key={bw.name} className={bw.isCurrent ? 'bg-sky/50' : ''}>
                <th scope="row" className="px-3.5 py-2.5 font-semibold text-ink">
                  {bw.name}
                  {bw.isCurrent ? ' *' : ''}
                </th>
                <td className="px-2 py-2.5 text-right text-grey tabular-nums">{bw.overs}</td>
                <td className="px-2 py-2.5 text-right text-grey tabular-nums">{bw.maidens}</td>
                <td className="px-2 py-2.5 text-right text-grey tabular-nums">{bw.runs}</td>
                <td className="px-2 py-2.5 text-right font-score text-base font-bold text-ink tabular-nums">
                  {bw.wickets}
                </td>
                <td className="px-3.5 py-2.5 text-right text-grey tabular-nums">{bw.economy}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Fall of wickets */}
      {inn.fallOfWickets?.length > 0 && (
        <section className="glass-inset rounded-2xl p-3.5">
          <h2 className="mb-2 font-score text-lg font-bold text-ink">Fall of wickets</h2>
          <p className="text-xs leading-relaxed text-grey tabular-nums">
            {inn.fallOfWickets
              .map((f) => `${f.wicket}-${f.runs} (${f.batter}, ${f.overs})`)
              .join('  ·  ')}
          </p>
        </section>
      )}
    </div>
  );
}
