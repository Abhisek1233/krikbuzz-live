import { formatOvers } from './applyBall.js';

/**
 * Picks 3 factual highlights from a completed (or in-progress) innings strictly in code.
 * @param {Object} inn
 * @param {Array<{id: string, name: string}>} teams
 * @returns {Array<{ key: string, value: string, numbers: string[] }>}
 */
export function pickInningsHighlights(inn, teams) {
  const team = teams.find((t) => t.id === inn.battingTeamId);
  const overs = formatOvers(inn.legalBalls);
  const highlights = [
    {
      key: 'total',
      value: `${team.name} finished on ${inn.runs}/${inn.wickets} in ${overs} overs.`,
      numbers: [String(inn.runs), String(inn.wickets), overs],
    },
  ];

  const batters = Object.values(inn.batters).sort((a, b) => b.runs - a.runs || a.balls - b.balls);
  if (batters[0] && batters[0].runs > 0) {
    const top = batters[0];
    highlights.push({
      key: 'batting',
      value: `${top.name} top-scored with ${top.runs} off ${top.balls} balls (${top.fours} fours, ${top.sixes} sixes).`,
      numbers: [String(top.runs), String(top.balls), String(top.fours), String(top.sixes)],
    });
  } else {
    highlights.push({
      key: 'extras',
      value: `Extras contributed ${inn.extras.total} runs to the innings total.`,
      numbers: [String(inn.extras.total)],
    });
  }

  const bowlers = Object.values(inn.bowlers).sort((a, b) => b.wickets - a.wickets || a.runs - b.runs);
  if (bowlers[0] && bowlers[0].wickets > 0) {
    const best = bowlers[0];
    highlights.push({
      key: 'bowling',
      value: `${best.name} led the attack with ${best.wickets}/${best.runs}.`,
      numbers: [String(best.wickets), String(best.runs)],
    });
  } else {
    const overEntries = Object.entries(inn.overTotals).sort((a, b) => b[1] - a[1]);
    if (overEntries[0]) {
      highlights.push({
        key: 'best_over',
        value: `Most productive over was over ${overEntries[0][0]} with ${overEntries[0][1]} runs.`,
        numbers: [String(overEntries[0][0]), String(overEntries[0][1])],
      });
    }
  }

  return highlights.slice(0, 3);
}

/**
 * Verifies that LLM-reworded summary lines do not invent any number outside the highlights.
 * @param {string[]} lines
 * @param {Array<{ key: string, value: string, numbers: string[] }>} highlights
 * @returns {boolean}
 */
export function validateSummaryLines(lines, highlights) {
  if (!Array.isArray(lines) || lines.length !== highlights.length) return false;
  const allowed = new Set(highlights.flatMap((h) => h.numbers));
  for (const line of lines) {
    if (typeof line !== 'string' || line.trim().length < 8 || line.length > 180) return false;
    const nums = line.match(/\d+(?:\.\d+)?/g) ?? [];
    for (const num of nums) {
      if (!allowed.has(num)) return false;
    }
  }
  return true;
}
