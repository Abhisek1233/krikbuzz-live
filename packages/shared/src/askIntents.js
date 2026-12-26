import { UNSUPPORTED_ANSWER } from './constants.js';
import { computeRequiredRate, computeRunRate, formatOvers } from './applyBall.js';

/**
 * Flattens squad map into a deduplicated list of player names.
 * @param {Record<string, string[]>} squads
 * @returns {string[]}
 */
export function getAllSquadPlayers(squads) {
  return Array.from(new Set(Object.values(squads ?? {}).flat()));
}

/**
 * Finds a squad player matching a name or unique surname token.
 * @param {string | null | undefined} query
 * @param {string[]} allPlayers
 * @returns {string | null}
 */
export function resolveSquadPlayer(query, allPlayers) {
  if (!query || typeof query !== 'string') return null;
  const normalized = query.trim().toLowerCase();
  if (!normalized) return null;

  const exact = allPlayers.find((p) => p.toLowerCase() === normalized);
  if (exact) return exact;

  const bySurname = allPlayers.filter((p) => p.split(' ').at(-1).toLowerCase() === normalized);
  if (bySurname.length === 1) return bySurname[0];

  const bySubstring = allPlayers.filter((p) => p.toLowerCase().includes(normalized));
  if (bySubstring.length === 1) return bySubstring[0];

  return null;
}

/**
 * Deterministic keyword fallback intent parser when LLM is unavailable or fails.
 * Never lets unsupported questions (weather, fake claims, unknown players) slip through.
 *
 * @param {string} question
 * @param {Record<string, string[]>} squads
 * @returns {{ intent: string, player: string | null, innings: number | null }}
 */
export function keywordParseIntent(question, squads) {
  const q = String(question ?? '')
    .trim()
    .toLowerCase();
  const allPlayers = getAllSquadPlayers(squads);

  // Detect explicit innings reference
  let innings = null;
  if (/\b(1st|first)\s+innings\b/.test(q)) innings = 1;
  else if (/\b(2nd|second)\s+innings\b/.test(q)) innings = 2;

  // Reject questions outside match ball data (weather, pitch, fake confirmations, politics, etc.)
  if (
    /\b(weather|rain|temperature|forecast|wind|humidity|ticket|stadium price|who will win|predict winner|salary|captaincy history|world cup|ipl|confirm he scored|prove)\b/.test(
      q
    )
  ) {
    return { intent: 'unsupported', player: null, innings };
  }

  // Try matching a squad player mentioned in the question
  let mentionedPlayer = null;
  for (const player of allPlayers) {
    const surname = player.split(' ').at(-1).toLowerCase();
    if (q.includes(player.toLowerCase()) || (surname.length >= 4 && wordMatch(q, surname))) {
      mentionedPlayer = player;
      break;
    }
  }

  if (/\brequired\s+(run\s+)?rate\b|\brrr\b/.test(q)) {
    return { intent: 'required_rate', player: null, innings };
  }
  if (/\b(top|highest|leading|most)\s+(run|scorer|batting|runs)\b/.test(q)) {
    return { intent: 'top_scorer', player: null, innings };
  }
  if (/\b(top|most|leading|highest)\s+(wicket|wickets|bowler|wicket taker)\b/.test(q)) {
    return { intent: 'top_wicket_taker', player: null, innings };
  }
  if (/\bpartnership\b/.test(q)) {
    return { intent: 'partnership', player: null, innings };
  }
  if (/\blast\s+over\b|\bprevious\s+over\b/.test(q)) {
    return { intent: 'last_over', player: null, innings };
  }
  if (/\bboundar(y|ies)\b|\bfours\b|\bsixes\b|\b4s\b|\b6s\b/.test(q)) {
    return { intent: 'boundaries', player: mentionedPlayer, innings };
  }
  if (/\brun\s+rate\b|\bcrr\b|\bscoring\s+rate\b/.test(q)) {
    return { intent: 'run_rate', player: null, innings };
  }
  if (mentionedPlayer && /\b(wicket|wickets|bowling|figures|conceded)\b/.test(q)) {
    return { intent: 'player_wickets', player: mentionedPlayer, innings };
  }
  if (mentionedPlayer && /\b(run|runs|score|scored|batting|strike|balls)\b/.test(q)) {
    return { intent: 'player_runs', player: mentionedPlayer, innings };
  }
  // Reject queries targeting a specific unknown player rather than answering team score
  const rawQuestion = String(question ?? '').trim();
  const asksAboutUnknownPerson =
    /\bdid\s+[a-z][a-z.'\s]{1,30}\s+(score|take|hit|make|get|bowl)\b/i.test(rawQuestion) ||
    /\bhow\s+many\s+(runs|wickets|fours|sixes)\s+(did|has|for)\b/i.test(rawQuestion) ||
    /\b[A-Z][a-z]+'s\s+(runs|wickets|score|figures|batting|bowling)\b/.test(rawQuestion);
  if (asksAboutUnknownPerson && !mentionedPlayer) {
    return { intent: 'unsupported', player: null, innings };
  }
  if (/\b(score|total|target|how many runs|match status|leading)\b/.test(q)) {
    return { intent: 'score', player: null, innings };
  }

  // If the question asks about a specific unknown player name like "how many runs did Kohli score"
  return { intent: 'unsupported', player: null, innings };
}

function wordMatch(text, word) {
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`\\b${escaped}\\b`, 'i').test(text);
}

/**
 * Computes the exact deterministic answer from stored match balls & state.
 * Every number in the returned sentence comes straight from code.
 *
 * @param {{ intent: string, player?: string | null, innings?: number | null }} parsed
 * @param {Object} state
 * @param {import('./schemas.js').BallMessage[]} balls
 * @returns {{ answer: string, intent: string, facts: Record<string, any>, balls: import('./schemas.js').BallMessage[] }}
 */
export function computeAskAnswer(parsed, state, balls) {
  const allPlayers = getAllSquadPlayers(state.squads);
  const inningsNum = parsed.innings ?? state.currentInnings;
  const inn = state.innings[inningsNum] ?? state.innings[state.currentInnings];

  if (!inn) {
    return {
      answer: UNSUPPORTED_ANSWER,
      intent: 'unsupported',
      facts: {},
      balls: [],
    };
  }

  const inningsBalls = balls.filter(
    (b) => b.cycle === state.cycle && b.innings === inn.number
  );
  const team = state.teams.find((t) => t.id === inn.battingTeamId);
  const oversText = formatOvers(inn.legalBalls);

  switch (parsed.intent) {
    case 'score': {
      const targetPart =
        inn.target !== null
          ? ` Target is ${inn.target} (${Math.max(0, inn.target - inn.runs)} needed from ${Math.max(0, state.maxOvers * 6 - inn.legalBalls)} balls).`
          : '';
      return {
        answer: `${team.name} are ${inn.runs}/${inn.wickets} after ${oversText} overs.${targetPart}`,
        intent: 'score',
        facts: {
          team: team.name,
          runs: inn.runs,
          wickets: inn.wickets,
          overs: oversText,
          target: inn.target,
        },
        balls: inningsBalls.slice(-6),
      };
    }

    case 'run_rate': {
      const rr = computeRunRate(inn.runs, inn.legalBalls);
      return {
        answer: `${team.name}'s current run rate in innings ${inn.number} is ${rr} (${inn.runs} runs from ${oversText} overs).`,
        intent: 'run_rate',
        facts: { runRate: Number(rr), runs: inn.runs, overs: oversText },
        balls: inningsBalls.slice(-6),
      };
    }

    case 'required_rate': {
      if (inn.target === null) {
        return {
          answer: `There is no required run rate in the 1st innings. ${team.name} are scoring at ${computeRunRate(inn.runs, inn.legalBalls)}.`,
          intent: 'required_rate',
          facts: { requiredRate: null, currentRate: Number(computeRunRate(inn.runs, inn.legalBalls)) },
          balls: [],
        };
      }
      const rrr = computeRequiredRate({
        target: inn.target,
        runs: inn.runs,
        legalBalls: inn.legalBalls,
        maxOvers: state.maxOvers,
      });
      const needed = Math.max(0, inn.target - inn.runs);
      const ballsLeft = Math.max(0, state.maxOvers * 6 - inn.legalBalls);
      return {
        answer:
          needed === 0
            ? `${team.name} have chased the target of ${inn.target}.`
            : `${team.name} need ${needed} runs from ${ballsLeft} balls (required rate ${rrr ?? 'N/A'}).`,
        intent: 'required_rate',
        facts: { target: inn.target, needed, ballsLeft, requiredRate: rrr ? Number(rrr) : null },
        balls: inningsBalls.slice(-6),
      };
    }

    case 'top_scorer': {
      const batters = Object.values(inn.batters).filter((b) => b.runs > 0 || b.balls > 0);
      if (batters.length === 0) {
        return {
          answer: 'No batting runs have been recorded in this innings yet.',
          intent: 'top_scorer',
          facts: { leaders: [] },
          balls: [],
        };
      }
      const maxRuns = Math.max(...batters.map((b) => b.runs));
      const leaders = batters.filter((b) => b.runs === maxRuns);
      const leaderNames = new Set(leaders.map((l) => l.name));
      const supporting = inningsBalls.filter((b) => leaderNames.has(b.batter) && b.runs.bat > 0);

      if (leaders.length > 1) {
        const list = leaders.map((l) => `${l.name} (${l.runs} off ${l.balls})`).join(' and ');
        return {
          answer: `Top scorer is tied between ${list}.`,
          intent: 'top_scorer',
          facts: { tied: true, runs: maxRuns, leaders: leaders.map((l) => l.name) },
          balls: supporting,
        };
      }
      const top = leaders[0];
      const fLabel = top.fours === 1 ? 'four' : 'fours';
      const sLabel = top.sixes === 1 ? 'six' : 'sixes';
      return {
        answer: `${top.name} is the top scorer with ${top.runs} ${top.runs === 1 ? 'run' : 'runs'} off ${top.balls} ${top.balls === 1 ? 'ball' : 'balls'} (${top.fours} ${fLabel}, ${top.sixes} ${sLabel}).`,
        intent: 'top_scorer',
        facts: { player: top.name, runs: top.runs, balls: top.balls, fours: top.fours, sixes: top.sixes },
        balls: supporting,
      };
    }

    case 'top_wicket_taker': {
      const bowlers = Object.values(inn.bowlers).filter((bw) => bw.wickets > 0);
      if (bowlers.length === 0) {
        return {
          answer: 'No bowler wickets have fallen in this innings yet.',
          intent: 'top_wicket_taker',
          facts: { leaders: [] },
          balls: [],
        };
      }
      const maxWickets = Math.max(...bowlers.map((bw) => bw.wickets));
      const leaders = bowlers.filter((bw) => bw.wickets === maxWickets);
      const leaderNames = new Set(leaders.map((l) => l.name));
      const supporting = inningsBalls.filter(
        (b) => leaderNames.has(b.bowler) && b.wicket && b.wicket.kind !== 'runout'
      );

      if (leaders.length > 1) {
        const list = leaders
          .map((l) => `${l.name} (${l.wickets}/${l.runs})`)
          .join(' and ');
        return {
          answer: `Top wicket-taker is tied between ${list}.`,
          intent: 'top_wicket_taker',
          facts: { tied: true, wickets: maxWickets, leaders: leaders.map((l) => l.name) },
          balls: supporting,
        };
      }
      const top = leaders[0];
      return {
        answer: `${top.name} leads the wickets with ${top.wickets}/${top.runs} in ${formatOvers(top.legalBalls)} overs.`,
        intent: 'top_wicket_taker',
        facts: { player: top.name, wickets: top.wickets, runsConceded: top.runs },
        balls: supporting,
      };
    }

    case 'player_runs': {
      const player = resolveSquadPlayer(parsed.player, allPlayers);
      if (!player) {
        return { answer: UNSUPPORTED_ANSWER, intent: 'unsupported', facts: {}, balls: [] };
      }
      const batter = inn.batters[player];
      const playerBalls = inningsBalls.filter((b) => b.batter === player && b.extraType !== 'wide');
      if (!batter) {
        return {
          answer: `${player} has not batted in innings ${inn.number} yet.`,
          intent: 'player_runs',
          facts: { player, runs: 0, balls: 0, batted: false },
          balls: [],
        };
      }
      const statusText = batter.out ? batter.dismissal : 'not out';
      const fLabel = batter.fours === 1 ? 'four' : 'fours';
      const sLabel = batter.sixes === 1 ? 'six' : 'sixes';
      return {
        answer: `${player} has ${batter.runs} ${batter.runs === 1 ? 'run' : 'runs'} off ${batter.balls} ${batter.balls === 1 ? 'ball' : 'balls'} (${batter.fours} ${fLabel}, ${batter.sixes} ${sLabel}) — ${statusText}.`,
        intent: 'player_runs',
        facts: {
          player,
          runs: batter.runs,
          balls: batter.balls,
          fours: batter.fours,
          sixes: batter.sixes,
          out: batter.out,
        },
        balls: playerBalls,
      };
    }

    case 'player_wickets': {
      const player = resolveSquadPlayer(parsed.player, allPlayers);
      if (!player) {
        return { answer: UNSUPPORTED_ANSWER, intent: 'unsupported', facts: {}, balls: [] };
      }
      const bowler = inn.bowlers[player];
      const wicketBalls = inningsBalls.filter(
        (b) => b.bowler === player && b.wicket && b.wicket.kind !== 'runout'
      );
      if (!bowler) {
        return {
          answer: `${player} has not bowled in innings ${inn.number} yet.`,
          intent: 'player_wickets',
          facts: { player, wickets: 0, bowled: false },
          balls: [],
        };
      }
      return {
        answer: `${player} has taken ${bowler.wickets} ${bowler.wickets === 1 ? 'wicket' : 'wickets'} for ${bowler.runs} runs in ${formatOvers(bowler.legalBalls)} overs.`,
        intent: 'player_wickets',
        facts: {
          player,
          wickets: bowler.wickets,
          runsConceded: bowler.runs,
          overs: formatOvers(bowler.legalBalls),
        },
        balls: wicketBalls,
      };
    }

    case 'partnership': {
      const p = inn.partnership;
      const pBalls = inningsBalls.slice(-Math.max(1, p.balls));
      return {
        answer: `Current partnership between ${p.batters[0]} and ${p.batters[1]} is ${p.runs} runs off ${p.balls} balls.`,
        intent: 'partnership',
        facts: { batters: p.batters, runs: p.runs, balls: p.balls },
        balls: inningsBalls.length > 0 ? pBalls : [],
      };
    }

    case 'last_over': {
      const completedOvers = Math.floor(inn.legalBalls / 6);
      const targetOver = completedOvers >= 1 ? completedOvers : 1;
      const overBalls = inningsBalls.filter((b) => b.over === targetOver);
      if (overBalls.length === 0) {
        return {
          answer: 'No deliveries have been bowled in this innings yet.',
          intent: 'last_over',
          facts: { over: targetOver, runs: 0, wickets: 0 },
          balls: [],
        };
      }
      const runs = overBalls.reduce((sum, b) => sum + b.runs.bat + b.runs.extra, 0);
      const wickets = overBalls.filter((b) => b.wicket !== null).length;
      const label = completedOvers >= 1 ? `Last completed over (over ${targetOver})` : `Current over (over 1)`;
      return {
        answer: `${label} went for ${runs} runs and ${wickets} ${wickets === 1 ? 'wicket' : 'wickets'}.`,
        intent: 'last_over',
        facts: { over: targetOver, runs, wickets },
        balls: overBalls,
      };
    }

    case 'boundaries': {
      const filtered = parsed.player
        ? (() => {
            const resolved = resolveSquadPlayer(parsed.player, allPlayers);
            if (!resolved) return null;
            return {
              player: resolved,
              balls: inningsBalls.filter(
                (b) => b.batter === resolved && (b.runs.bat === 4 || b.runs.bat === 6)
              ),
            };
          })()
        : {
            player: null,
            balls: inningsBalls.filter((b) => b.runs.bat === 4 || b.runs.bat === 6),
          };

      if (!filtered) {
        return { answer: UNSUPPORTED_ANSWER, intent: 'unsupported', facts: {}, balls: [] };
      }

      const fours = filtered.balls.filter((b) => b.runs.bat === 4).length;
      const sixes = filtered.balls.filter((b) => b.runs.bat === 6).length;
      const subject = filtered.player ? filtered.player : team.name;
      return {
        answer: `${subject} hit ${fours} ${fours === 1 ? 'four' : 'fours'} and ${sixes} ${sixes === 1 ? 'six' : 'sixes'} (${fours + sixes} total ${fours + sixes === 1 ? 'boundary' : 'boundaries'}).`,
        intent: 'boundaries',
        facts: { subject, fours, sixes, total: fours + sixes },
        balls: filtered.balls,
      };
    }

    default:
      return {
        answer: UNSUPPORTED_ANSWER,
        intent: 'unsupported',
        facts: {},
        balls: [],
      };
  }
}
