import { DEFAULT_SQUADS, DEFAULT_TEAMS } from './constants.js';

/**
 * Formats legal balls as standard cricket overs string (e.g. 20 -> "3.2").
 * @param {number} legalBalls
 * @returns {string}
 */
export function formatOvers(legalBalls) {
  const safe = Math.max(0, Math.floor(legalBalls || 0));
  const completed = Math.floor(safe / 6);
  const remainder = safe % 6;
  return `${completed}.${remainder}`;
}

/**
 * Computes run rate as runs / (legalBalls / 6), formatted to 2 decimals.
 * Shows 0.00 before the first legal ball.
 * @param {number} runs
 * @param {number} legalBalls
 * @returns {string}
 */
export function computeRunRate(runs, legalBalls) {
  if (!legalBalls || legalBalls <= 0) return '0.00';
  return (runs / (legalBalls / 6)).toFixed(2);
}

/**
 * Computes required run rate for the 2nd innings, or null if not applicable.
 * @param {{ target: number | null, runs: number, legalBalls: number, maxOvers: number }} info
 * @returns {string | null}
 */
export function computeRequiredRate({ target, runs, legalBalls, maxOvers }) {
  if (target === null || target === undefined) return null;
  const remainingRuns = Math.max(0, target - runs);
  const remainingBalls = Math.max(0, maxOvers * 6 - legalBalls);
  if (remainingRuns === 0) return '0.00';
  if (remainingBalls === 0) return null;
  return (remainingRuns / (remainingBalls / 6)).toFixed(2);
}

/**
 * Creates a fresh innings state object.
 * @param {Object} params
 * @param {number} params.number
 * @param {string} params.battingTeamId
 * @param {string} params.bowlingTeamId
 * @param {string[]} params.battingSquad
 * @param {string[]} params.bowlingSquad
 * @param {number | null} [params.target]
 */
export function createInningsState({
  number,
  battingTeamId,
  bowlingTeamId,
  battingSquad,
  bowlingSquad,
  target = null,
}) {
  const striker = battingSquad[0];
  const nonStriker = battingSquad[1];
  const openingBowler = bowlingSquad[0];

  return {
    number,
    battingTeamId,
    bowlingTeamId,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    target,
    status: 'live',
    endReason: null,
    striker,
    nonStriker,
    nextBatterIdx: 2,
    currentBowler: openingBowler,
    bowlerIdx: 0,
    extras: { wide: 0, noball: 0, bye: 0, legbye: 0, total: 0 },
    batters: {
      [striker]: createBatterEntry(striker, 1),
      [nonStriker]: createBatterEntry(nonStriker, 2),
    },
    bowlers: {
      [openingBowler]: createBowlerEntry(openingBowler, 1),
    },
    fallOfWickets: [],
    overTotals: {}, // { "1": 8, "2": 11 }
    currentOverBalls: [],
    lastOverRuns: null,
    partnership: {
      runs: 0,
      balls: 0,
      batters: [striker, nonStriker],
    },
  };
}

function createBatterEntry(name, order) {
  return {
    name,
    order,
    runs: 0,
    balls: 0,
    fours: 0,
    sixes: 0,
    out: false,
    dismissal: 'not out',
  };
}

function createBowlerEntry(name, order) {
  return {
    name,
    order,
    legalBalls: 0,
    runs: 0,
    wickets: 0,
    wides: 0,
    noballs: 0,
    currentOverRuns: 0,
    maidens: 0,
  };
}

/**
 * Creates a clean initial match state ready for ball 1 of innings 1.
 * @param {Object} [config]
 * @param {string} [config.matchId]
 * @param {number} [config.cycle]
 * @param {number} [config.maxOvers]
 * @param {Array<{id: string, name: string, shortName: string, homeGround?: string}>} [config.teams]
 * @param {Record<string, string[]>} [config.squads]
 */
export function createInitialMatchState(config = {}) {
  const teams = config.teams ?? DEFAULT_TEAMS;
  const squads = config.squads ?? DEFAULT_SQUADS;
  const maxOvers = config.maxOvers ?? 5;
  const cycle = config.cycle ?? 1;
  const matchId = config.matchId ?? 'demo';

  // Alternate who bats first across demo cycles so fans see variety
  const swapOrder = cycle % 2 === 0;
  const firstTeam = swapOrder ? teams[1] : teams[0];
  const secondTeam = swapOrder ? teams[0] : teams[1];

  return {
    matchId,
    cycle,
    maxOvers,
    teams,
    squads,
    currentInnings: 1,
    status: 'live',
    result: null,
    lastSeq: 0,
    lastUpdatedAt: null,
    innings: {
      1: createInningsState({
        number: 1,
        battingTeamId: firstTeam.id,
        bowlingTeamId: secondTeam.id,
        battingSquad: squads[firstTeam.id],
        bowlingSquad: squads[secondTeam.id],
        target: null,
      }),
      2: null,
    },
  };
}

/**
 * Picks the next bowler who did not bowl the immediately preceding over.
 * @param {string[]} bowlingSquad
 * @param {number} prevBowlerIdx
 * @returns {{ name: string, idx: number }}
 */
export function pickNextBowler(bowlingSquad, prevBowlerIdx) {
  const count = Math.min(5, bowlingSquad.length);
  const nextIdx = (prevBowlerIdx + 1) % count;
  return { name: bowlingSquad[nextIdx], idx: nextIdx };
}

/**
 * Pure scoring engine: applies one ball event to a match state and returns a NEW state.
 * Never mutates the incoming state object.
 *
 * Cricket rules enforced:
 * - Only legal balls advance the over & legalBalls. Wides/no-balls add runs & are re-bowled.
 * - A batter does NOT face a wide, DOES face a no-ball.
 * - Byes and leg byes do NOT count against the bowler.
 * - Run outs do NOT count as the bowler's wicket.
 * - Strike changes on odd runs run AND at the end of an over.
 * - Innings ends at all out, over limit, or chased target.
 *
 * @param {Object} prevState
 * @param {Object} ball
 * @returns {Object}
 */
export function applyBall(prevState, ball) {
  const state = structuredClone(prevState);
  const inningsNum = ball.innings;

  // Ensure innings 2 exists when transitioning from innings 1
  if (inningsNum === 2 && !state.innings[2]) {
    const first = state.innings[1];
    state.innings[2] = createInningsState({
      number: 2,
      battingTeamId: first.bowlingTeamId,
      bowlingTeamId: first.battingTeamId,
      battingSquad: state.squads[first.bowlingTeamId],
      bowlingSquad: state.squads[first.battingTeamId],
      target: first.runs + 1,
    });
    state.currentInnings = 2;
    state.status = 'live';
  }

  const inn = state.innings[inningsNum];
  const battingSquad = state.squads[inn.battingTeamId];
  const bowlingSquad = state.squads[inn.bowlingTeamId];
  const maxWickets = battingSquad.length - 1;

  const extraType = ball.extraType ?? null;
  const isWide = extraType === 'wide';
  const isNoBall = extraType === 'noball';
  const isBye = extraType === 'bye';
  const isLegBye = extraType === 'legbye';
  const isLegal = !isWide && !isNoBall;

  const batRuns = Number(ball.runs?.bat ?? 0);
  const extraRuns = Number(ball.runs?.extra ?? 0);
  const totalBallRuns = batRuns + extraRuns;
  const overNumber = Math.floor(inn.legalBalls / 6) + 1;

  // Initialize batter/bowler records if not yet present
  if (!inn.batters[ball.batter]) {
    inn.batters[ball.batter] = createBatterEntry(
      ball.batter,
      Object.keys(inn.batters).length + 1
    );
  }
  if (!inn.bowlers[ball.bowler]) {
    inn.bowlers[ball.bowler] = createBowlerEntry(
      ball.bowler,
      Object.keys(inn.bowlers).length + 1
    );
  }

  const batter = inn.batters[ball.batter];
  const bowler = inn.bowlers[ball.bowler];

  // Clear previous over display strip when first delivery of a new over starts
  if (inn.legalBalls % 6 === 0 && inn.currentOverBalls.length > 0 && isNewOverDisplay(inn)) {
    inn.currentOverBalls = [];
  }

  // Team totals
  inn.runs += totalBallRuns;
  inn.overTotals[String(overNumber)] = (inn.overTotals[String(overNumber)] ?? 0) + totalBallRuns;
  if (isLegal) {
    inn.legalBalls += 1;
  }

  // Extras bookkeeping
  if (extraType) {
    inn.extras[extraType] = (inn.extras[extraType] ?? 0) + extraRuns;
    inn.extras.total += extraRuns;
  }

  // Batter stats: does NOT face a wide, DOES face a no-ball
  if (!isWide) {
    batter.balls += 1;
  }
  batter.runs += batRuns;
  if (batRuns === 4) batter.fours += 1;
  if (batRuns === 6) batter.sixes += 1;

  // Bowler stats: byes and leg byes do NOT count against the bowler
  if (isLegal) {
    bowler.legalBalls += 1;
  }
  if (isWide) bowler.wides += 1;
  if (isNoBall) bowler.noballs += 1;

  const runsAgainstBowler = isBye || isLegBye ? 0 : isWide ? extraRuns : batRuns + extraRuns;
  bowler.runs += runsAgainstBowler;
  bowler.currentOverRuns += runsAgainstBowler;

  // Partnership tracking
  inn.partnership.runs += totalBallRuns;
  if (!isWide) {
    inn.partnership.balls += 1;
  }

  // Wicket bookkeeping
  let wicketOccurred = false;
  let dismissedName = null;
  if (ball.wicket) {
    wicketOccurred = true;
    inn.wickets += 1;
    dismissedName = ball.wicket.batter || ball.batter;

    if (!inn.batters[dismissedName]) {
      inn.batters[dismissedName] = createBatterEntry(
        dismissedName,
        Object.keys(inn.batters).length + 1
      );
    }
    const dismissed = inn.batters[dismissedName];
    dismissed.out = true;
    dismissed.dismissal = formatDismissal(ball.wicket, ball.bowler);

    // Run outs are NOT the bowler's wicket
    if (ball.wicket.kind !== 'runout') {
      bowler.wickets += 1;
    }

    inn.fallOfWickets.push({
      wicket: inn.wickets,
      runs: inn.runs,
      overs: formatOvers(inn.legalBalls),
      batter: dismissedName,
      kind: ball.wicket.kind,
    });
  }

  // Record delivery chip in current over strip
  inn.currentOverBalls.push({
    seq: ball.seq,
    over: overNumber,
    ball: isLegal ? ((inn.legalBalls - 1) % 6) + 1 : inn.legalBalls % 6,
    label: ballBadgeLabel(ball),
    runs: totalBallRuns,
    extraType,
    isLegal,
    isWicket: wicketOccurred,
    batRuns,
  });

  // Strike rotation on odd runs run:
  // For normal/noball: odd bat runs; for bye/legbye: odd extra runs; for wide: odd runs physically run (extra - 1)
  const runsRun = isWide ? Math.max(0, extraRuns - 1) : isBye || isLegBye ? extraRuns : batRuns;
  if (runsRun % 2 === 1) {
    const tmp = inn.striker;
    inn.striker = inn.nonStriker;
    inn.nonStriker = tmp;
  }

  // Check if innings ended before replacing batter / rotating over
  const isAllOut = inn.wickets >= maxWickets;
  const isOverLimit = inn.legalBalls >= state.maxOvers * 6;
  const isChased = inn.target !== null && inn.runs >= inn.target;

  // Bring in new batter if wicket fell and not all out
  if (wicketOccurred && !isAllOut && inn.nextBatterIdx < battingSquad.length) {
    const incoming = battingSquad[inn.nextBatterIdx];
    inn.nextBatterIdx += 1;
    inn.batters[incoming] = createBatterEntry(incoming, Object.keys(inn.batters).length + 1);

    if (inn.striker === dismissedName) {
      inn.striker = incoming;
    } else if (inn.nonStriker === dismissedName) {
      inn.nonStriker = incoming;
    } else {
      inn.striker = incoming;
    }

    inn.partnership = {
      runs: 0,
      balls: 0,
      batters: [inn.striker, inn.nonStriker],
    };
  }

  // End-of-over logic (only triggered on a legal 6th ball)
  const endedOver = isLegal && inn.legalBalls > 0 && inn.legalBalls % 6 === 0;
  if (endedOver) {
    inn.lastOverRuns = inn.overTotals[String(overNumber)] ?? 0;
    if (bowler.currentOverRuns === 0) {
      bowler.maidens += 1;
    }
    bowler.currentOverRuns = 0;

    if (!isAllOut && !isOverLimit && !isChased) {
      // Swap strike at end of over
      const tmp = inn.striker;
      inn.striker = inn.nonStriker;
      inn.nonStriker = tmp;

      // Rotate bowler
      const nextBowler = pickNextBowler(bowlingSquad, inn.bowlerIdx);
      inn.currentBowler = nextBowler.name;
      inn.bowlerIdx = nextBowler.idx;
      if (!inn.bowlers[nextBowler.name]) {
        inn.bowlers[nextBowler.name] = createBowlerEntry(
          nextBowler.name,
          Object.keys(inn.bowlers).length + 1
        );
      }
    }
  }

  // Innings / Match completion transitions
  if (isAllOut || isOverLimit || isChased) {
    inn.status = 'completed';
    inn.endReason = isChased ? 'target_chased' : isAllOut ? 'all_out' : 'overs_complete';

    if (inningsNum === 1) {
      state.status = 'innings_break';
    } else {
      state.status = 'completed';
      const first = state.innings[1];
      const team1 = state.teams.find((t) => t.id === first.battingTeamId);
      const team2 = state.teams.find((t) => t.id === inn.battingTeamId);
      if (inn.runs >= inn.target) {
        const wicketsLeft = maxWickets - inn.wickets;
        state.result = `${team2.name} won by ${wicketsLeft} wicket${wicketsLeft === 1 ? '' : 's'}`;
      } else if (inn.runs === first.runs) {
        state.result = 'Match tied';
      } else {
        const margin = first.runs - inn.runs;
        state.result = `${team1.name} won by ${margin} run${margin === 1 ? '' : 's'}`;
      }
    }
  } else {
    state.status = 'live';
  }

  state.currentInnings = inningsNum;
  state.lastSeq = Math.max(state.lastSeq ?? 0, ball.seq ?? 0);
  state.lastUpdatedAt = ball.ts ?? Date.now();
  return state;
}

function isNewOverDisplay(inn) {
  return inn.currentOverBalls.filter((b) => b.isLegal).length >= 6;
}

/**
 * Formats a concise human-readable dismissal string.
 * @param {{ kind: string, batter: string, fielder?: string | null }} wicket
 * @param {string} bowlerName
 * @returns {string}
 */
export function formatDismissal(wicket, bowlerName) {
  switch (wicket.kind) {
    case 'bowled':
      return `b ${bowlerName}`;
    case 'caught':
      return wicket.fielder ? `c ${wicket.fielder} b ${bowlerName}` : `c & b ${bowlerName}`;
    case 'lbw':
      return `lbw b ${bowlerName}`;
    case 'stumped':
      return wicket.fielder ? `st ${wicket.fielder} b ${bowlerName}` : `st b ${bowlerName}`;
    case 'runout':
      return wicket.fielder ? `run out (${wicket.fielder})` : 'run out';
    default:
      return `out b ${bowlerName}`;
  }
}

/**
 * Computes the short text label shown inside over-strip circles and feed badges.
 * @param {Object} ball
 * @returns {string}
 */
export function ballBadgeLabel(ball) {
  if (ball.wicket) {
    if (ball.extraType === 'noball') return 'NB+W';
    if (ball.extraType === 'wide') return 'WD+W';
    return 'W';
  }
  if (ball.extraType === 'wide') {
    return ball.runs.extra > 1 ? `${ball.runs.extra}WD` : 'WD';
  }
  if (ball.extraType === 'noball') {
    const total = (ball.runs.bat ?? 0) + (ball.runs.extra ?? 0);
    return total > 1 ? `${total}NB` : 'NB';
  }
  if (ball.extraType === 'bye') return `${ball.runs.extra}B`;
  if (ball.extraType === 'legbye') return `${ball.runs.extra}LB`;
  if (ball.runs.bat === 0) return '0';
  return String(ball.runs.bat);
}

/**
 * Determines which innings and 1-based over are currently open for prediction.
 * During the last over of innings 1, the open target is over 1 of innings 2.
 * Returns null if match is completed or no future over remains.
 * @param {Object} state
 * @returns {{ innings: number, over: number } | null}
 */
export function getOpenPredictionTarget(state) {
  if (!state || state.status === 'completed') return null;

  if (state.status === 'innings_break') {
    return { innings: 2, over: 1 };
  }

  const inn = state.innings[state.currentInnings];
  if (!inn) return null;

  const currentOver = Math.floor(inn.legalBalls / 6) + 1;
  if (currentOver < state.maxOvers) {
    return { innings: state.currentInnings, over: currentOver + 1 };
  }

  // Last over of innings 1: target over 1 of innings 2
  if (state.currentInnings === 1) {
    return { innings: 2, over: 1 };
  }

  // Last over of innings 2: no future over to predict
  return null;
}

/**
 * Formats a UI-ready scorecard projection from a match state.
 * @param {Object} state
 */
export function buildScorecard(state) {
  const formatInnings = (inn) => {
    if (!inn) return null;
    const team = state.teams.find((t) => t.id === inn.battingTeamId);
    const bowlingTeam = state.teams.find((t) => t.id === inn.bowlingTeamId);
    const batters = Object.values(inn.batters)
      .sort((a, b) => a.order - b.order)
      .map((b) => ({
        ...b,
        strikeRate: b.balls > 0 ? ((b.runs / b.balls) * 100).toFixed(1) : '0.0',
        isStriker: b.name === inn.striker && !b.out,
        isNonStriker: b.name === inn.nonStriker && !b.out,
      }));
    const bowlers = Object.values(inn.bowlers)
      .sort((a, b) => a.order - b.order)
      .map((bw) => ({
        ...bw,
        overs: formatOvers(bw.legalBalls),
        economy: bw.legalBalls > 0 ? (bw.runs / (bw.legalBalls / 6)).toFixed(2) : '0.00',
        isCurrent: bw.name === inn.currentBowler,
      }));

    return {
      number: inn.number,
      team,
      bowlingTeam,
      runs: inn.runs,
      wickets: inn.wickets,
      legalBalls: inn.legalBalls,
      overs: formatOvers(inn.legalBalls),
      runRate: computeRunRate(inn.runs, inn.legalBalls),
      requiredRate: computeRequiredRate({
        target: inn.target,
        runs: inn.runs,
        legalBalls: inn.legalBalls,
        maxOvers: state.maxOvers,
      }),
      target: inn.target,
      runsNeeded: inn.target !== null ? Math.max(0, inn.target - inn.runs) : null,
      ballsRemaining: Math.max(0, state.maxOvers * 6 - inn.legalBalls),
      status: inn.status,
      endReason: inn.endReason,
      extras: inn.extras,
      batters,
      bowlers,
      fallOfWickets: inn.fallOfWickets,
      overTotals: inn.overTotals,
      currentOverBalls: inn.currentOverBalls,
      currentOverNumber: Math.min(state.maxOvers, Math.floor(inn.legalBalls / 6) + 1),
      partnership: inn.partnership,
      striker: inn.striker,
      nonStriker: inn.nonStriker,
      currentBowler: inn.currentBowler,
    };
  };

  return {
    matchId: state.matchId,
    cycle: state.cycle,
    maxOvers: state.maxOvers,
    status: state.status,
    result: state.result,
    currentInnings: state.currentInnings,
    teams: state.teams,
    lastSeq: state.lastSeq,
    lastUpdatedAt: state.lastUpdatedAt,
    innings: [formatInnings(state.innings[1]), formatInnings(state.innings[2])].filter(Boolean),
  };
}
