/**
 * Generates realistic T20-tempo cricket ball outcomes using weighted probabilities.
 * Also supports an explicit `forcedOutcome` for admin/testing calls.
 */

const OUTCOME_WEIGHTS = [
  { outcome: 'dot', weight: 28 },
  { outcome: '1', weight: 32 },
  { outcome: '2', weight: 10 },
  { outcome: '3', weight: 2 },
  { outcome: '4', weight: 12 },
  { outcome: '6', weight: 6 },
  { outcome: 'wide', weight: 3 },
  { outcome: 'noball', weight: 1 },
  { outcome: 'bye', weight: 1 },
  { outcome: 'legbye', weight: 2 },
  { outcome: 'wicket', weight: 3 },
];

const TOTAL_WEIGHT = OUTCOME_WEIGHTS.reduce((sum, entry) => sum + entry.weight, 0);

function pickWeightedOutcome(rng = Math.random) {
  let roll = rng() * TOTAL_WEIGHT;
  for (const entry of OUTCOME_WEIGHTS) {
    roll -= entry.weight;
    if (roll <= 0) return entry.outcome;
  }
  return '1';
}

function pickFielder(bowlingSquad, bowlerName, rng = Math.random) {
  const candidates = bowlingSquad.filter((p) => p !== bowlerName);
  const idx = Math.floor(rng() * candidates.length);
  return candidates[idx] ?? bowlingSquad[0];
}

/**
 * Generates the raw delivery payload (without seq/score/ts yet) for the current match state.
 * @param {Object} state
 * @param {string | undefined} [forcedOutcome]
 * @param {() => number} [rng]
 */
export function generateDelivery(state, forcedOutcome, rng = Math.random) {
  const inningsNum = state.status === 'innings_break' ? 2 : state.currentInnings;
  const inn = state.innings[inningsNum];

  // If transitioning into innings 2 before state.innings[2] is instantiated
  const battingTeamId =
    inningsNum === 2 && !inn ? state.innings[1].bowlingTeamId : inn.battingTeamId;
  const bowlingTeamId =
    inningsNum === 2 && !inn ? state.innings[1].battingTeamId : inn.bowlingTeamId;
  const battingSquad = state.squads[battingTeamId];
  const bowlingSquad = state.squads[bowlingTeamId];

  const batter = inn ? inn.striker : battingSquad[0];
  const bowler = inn ? inn.currentBowler : bowlingSquad[0];
  const legalBallsBefore = inn ? inn.legalBalls : 0;

  const outcome = forcedOutcome ?? pickWeightedOutcome(rng);
  let bat = 0;
  let extra = 0;
  let extraType = null;
  let wicket = null;

  switch (outcome) {
    case 'dot':
      break;
    case '1':
      bat = 1;
      break;
    case '2':
      bat = 2;
      break;
    case '3':
      bat = 3;
      break;
    case '4':
      bat = 4;
      break;
    case '6':
      bat = 6;
      break;
    case 'wide':
      extraType = 'wide';
      extra = 1;
      break;
    case 'noball':
      extraType = 'noball';
      extra = 1;
      bat = rng() > 0.65 ? 1 : 0;
      break;
    case 'bye':
      extraType = 'bye';
      extra = rng() > 0.7 ? 2 : 1;
      break;
    case 'legbye':
      extraType = 'legbye';
      extra = rng() > 0.75 ? 4 : 1;
      break;
    case 'runout':
      extraType = null;
      wicket = {
        kind: 'runout',
        batter,
        fielder: pickFielder(bowlingSquad, bowler, rng),
      };
      break;
    case 'wicket': {
      const kinds = ['bowled', 'caught', 'caught', 'lbw', 'stumped', 'runout'];
      const kind = kinds[Math.floor(rng() * kinds.length)];
      wicket = {
        kind,
        batter,
        fielder:
          kind === 'caught' || kind === 'stumped' || kind === 'runout'
            ? pickFielder(bowlingSquad, bowler, rng)
            : null,
      };
      break;
    }
    default:
      bat = 1;
  }

  const isLegal = extraType !== 'wide' && extraType !== 'noball';
  const over = Math.floor(legalBallsBefore / 6) + 1;
  const ball = isLegal ? (legalBallsBefore % 6) + 1 : legalBallsBefore % 6;

  return {
    innings: inningsNum,
    over,
    ball,
    isLegal,
    batter,
    bowler,
    runs: { bat, extra },
    extraType,
    wicket,
  };
}
