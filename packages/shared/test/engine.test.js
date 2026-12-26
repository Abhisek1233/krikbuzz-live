import { describe, it, expect } from 'vitest';
import {
  applyBall,
  computeRunRate,
  createInitialMatchState,
  formatOvers,
  getOpenPredictionTarget,
  scorePrediction,
  bucketForRuns,
  validateCommentaryLine,
  templateCommentary,
  keywordParseIntent,
  computeAskAnswer,
  pickInningsHighlights,
  validateSummaryLines,
  UNSUPPORTED_ANSWER,
  DEFAULT_SQUADS,
} from '../src/index.js';

function makeBall(overrides = {}) {
  return {
    type: 'ball',
    matchId: 'demo',
    seq: 1,
    cycle: 1,
    innings: 1,
    over: 1,
    ball: 1,
    batter: DEFAULT_SQUADS.CK[0],
    bowler: DEFAULT_SQUADS.DF[0],
    runs: { bat: 0, extra: 0 },
    extraType: null,
    wicket: null,
    score: { runs: 0, wickets: 0, legalBalls: 1 },
    ts: 1798275600000,
    ...overrides,
  };
}

describe('formatOvers & computeRunRate', () => {
  it('formats legal balls accurately', () => {
    expect(formatOvers(0)).toBe('0.0');
    expect(formatOvers(5)).toBe('0.5');
    expect(formatOvers(6)).toBe('1.0');
    expect(formatOvers(20)).toBe('3.2');
  });

  it('shows 0.00 before first legal ball', () => {
    expect(computeRunRate(0, 0)).toBe('0.00');
    expect(computeRunRate(2, 0)).toBe('0.00');
    expect(computeRunRate(38, 20)).toBe('11.40');
  });
});

describe('scorePrediction', () => {
  it('maps runs to the right buckets', () => {
    expect(bucketForRuns(0)).toBe('0-5');
    expect(bucketForRuns(5)).toBe('0-5');
    expect(bucketForRuns(6)).toBe('6-10');
    expect(bucketForRuns(10)).toBe('6-10');
    expect(bucketForRuns(11)).toBe('11+');
    expect(bucketForRuns(24)).toBe('11+');
  });

  it('awards 10 for exact, 3 for adjacent, 0 otherwise', () => {
    expect(scorePrediction('0-5', 4)).toBe(10);
    expect(scorePrediction('6-10', 4)).toBe(3);
    expect(scorePrediction('11+', 4)).toBe(0);

    // Actual 6-10 gives 3 to both 0-5 and 11+
    expect(scorePrediction('6-10', 8)).toBe(10);
    expect(scorePrediction('0-5', 8)).toBe(3);
    expect(scorePrediction('11+', 8)).toBe(3);

    expect(scorePrediction('11+', 14)).toBe(10);
    expect(scorePrediction('6-10', 14)).toBe(3);
    expect(scorePrediction('0-5', 14)).toBe(0);
  });
});

describe('applyBall cricket rules', () => {
  it('does not mutate incoming state', () => {
    const initial = createInitialMatchState();
    const next = applyBall(initial, makeBall({ runs: { bat: 4, extra: 0 } }));
    expect(initial.innings[1].runs).toBe(0);
    expect(next.innings[1].runs).toBe(4);
    expect(next.innings[1].batters[DEFAULT_SQUADS.CK[0]].fours).toBe(1);
  });

  it('handles wides: adds extra runs, re-bowled, batter does NOT face it', () => {
    const s0 = createInitialMatchState();
    const s1 = applyBall(
      s0,
      makeBall({ seq: 1, ball: 0, extraType: 'wide', runs: { bat: 0, extra: 1 } })
    );
    const inn = s1.innings[1];
    expect(inn.runs).toBe(1);
    expect(inn.legalBalls).toBe(0);
    expect(inn.extras.wide).toBe(1);
    expect(inn.batters[DEFAULT_SQUADS.CK[0]].balls).toBe(0);
    expect(inn.bowlers[DEFAULT_SQUADS.DF[0]].legalBalls).toBe(0);
    expect(inn.bowlers[DEFAULT_SQUADS.DF[0]].runs).toBe(1);
  });

  it('handles no-balls: adds runs, re-bowled, batter DOES face it', () => {
    const s0 = createInitialMatchState();
    const s1 = applyBall(
      s0,
      makeBall({ seq: 1, ball: 0, extraType: 'noball', runs: { bat: 4, extra: 1 } })
    );
    const inn = s1.innings[1];
    expect(inn.runs).toBe(5);
    expect(inn.legalBalls).toBe(0);
    expect(inn.extras.noball).toBe(1);
    expect(inn.batters[DEFAULT_SQUADS.CK[0]].balls).toBe(1);
    expect(inn.batters[DEFAULT_SQUADS.CK[0]].runs).toBe(4);
    expect(inn.bowlers[DEFAULT_SQUADS.DF[0]].runs).toBe(5);
    expect(inn.bowlers[DEFAULT_SQUADS.DF[0]].legalBalls).toBe(0);
  });

  it('illegal_ball_does_not_end_over', () => {
    let state = createInitialMatchState({ maxOvers: 5 });
    for (let i = 1; i <= 5; i += 1) {
      state = applyBall(
        state,
        makeBall({
          seq: i,
          over: 1,
          ball: i,
          batter: state.innings[1].striker,
          bowler: state.innings[1].currentBowler,
          runs: { bat: 0, extra: 0 },
        })
      );
    }
    const bowlerAfter5 = state.innings[1].currentBowler;
    state = applyBall(
      state,
      makeBall({
        seq: 6,
        over: 1,
        ball: 5,
        batter: state.innings[1].striker,
        bowler: bowlerAfter5,
        extraType: 'wide',
        runs: { bat: 0, extra: 1 },
      })
    );
    expect(state.innings[1].legalBalls).toBe(5);
    expect(state.innings[1].currentBowler).toBe(bowlerAfter5);

    state = applyBall(
      state,
      makeBall({
        seq: 7,
        over: 1,
        ball: 5,
        batter: state.innings[1].striker,
        bowler: bowlerAfter5,
        extraType: 'noball',
        runs: { bat: 1, extra: 1 },
      })
    );
    expect(state.innings[1].legalBalls).toBe(5);
    expect(state.innings[1].currentBowler).toBe(bowlerAfter5);

    state = applyBall(
      state,
      makeBall({
        seq: 8,
        over: 1,
        ball: 6,
        batter: state.innings[1].striker,
        bowler: bowlerAfter5,
        runs: { bat: 0, extra: 0 },
      })
    );
    expect(state.innings[1].legalBalls).toBe(6);
    expect(state.innings[1].currentBowler).not.toBe(bowlerAfter5);
  });

  it('does not count byes or leg byes against bowler', () => {
    let state = createInitialMatchState();
    state = applyBall(
      state,
      makeBall({
        seq: 1,
        extraType: 'bye',
        runs: { bat: 0, extra: 2 },
      })
    );
    state = applyBall(
      state,
      makeBall({
        seq: 2,
        extraType: 'legbye',
        runs: { bat: 0, extra: 1 },
      })
    );
    const inn = state.innings[1];
    expect(inn.runs).toBe(3);
    expect(inn.legalBalls).toBe(2);
    expect(inn.bowlers[DEFAULT_SQUADS.DF[0]].runs).toBe(0);
    // Odd leg bye swaps strike
    expect(inn.striker).toBe(DEFAULT_SQUADS.CK[1]);
  });

  it('does not credit run out to bowler', () => {
    let state = createInitialMatchState();
    const striker = state.innings[1].striker;
    state = applyBall(
      state,
      makeBall({
        seq: 1,
        batter: striker,
        wicket: { kind: 'runout', batter: striker, fielder: DEFAULT_SQUADS.DF[2] },
      })
    );
    expect(state.innings[1].wickets).toBe(1);
    expect(state.innings[1].bowlers[DEFAULT_SQUADS.DF[0]].wickets).toBe(0);
    expect(state.innings[1].striker).toBe(DEFAULT_SQUADS.CK[2]);
  });

  it('swaps strike on odd runs and again at over end', () => {
    let state = createInitialMatchState();
    const opener1 = DEFAULT_SQUADS.CK[0];
    const opener2 = DEFAULT_SQUADS.CK[1];

    state = applyBall(
      state,
      makeBall({ seq: 1, batter: state.innings[1].striker, runs: { bat: 1, extra: 0 } })
    );
    expect(state.innings[1].striker).toBe(opener2);

    // Finish over with dots
    for (let i = 2; i <= 6; i += 1) {
      state = applyBall(
        state,
        makeBall({
          seq: i,
          batter: state.innings[1].striker,
          bowler: state.innings[1].currentBowler,
          runs: { bat: 0, extra: 0 },
        })
      );
    }
    // End of over swaps back to opener1
    expect(state.innings[1].striker).toBe(opener1);
  });

  it('ends innings on over limit, all out, or chased target', () => {
    let state = createInitialMatchState({ maxOvers: 1 });
    for (let i = 1; i <= 6; i += 1) {
      state = applyBall(
        state,
        makeBall({
          seq: i,
          batter: state.innings[1].striker,
          bowler: state.innings[1].currentBowler,
          runs: { bat: 1, extra: 0 },
        })
      );
    }
    expect(state.status).toBe('innings_break');
    expect(getOpenPredictionTarget(state)).toEqual({ innings: 2, over: 1 });

    // Chase target of 7 in 2 balls
    state = applyBall(
      state,
      makeBall({
        seq: 7,
        innings: 2,
        batter: DEFAULT_SQUADS.DF[0],
        bowler: DEFAULT_SQUADS.CK[0],
        runs: { bat: 6, extra: 0 },
      })
    );
    state = applyBall(
      state,
      makeBall({
        seq: 8,
        innings: 2,
        batter: DEFAULT_SQUADS.DF[0],
        bowler: DEFAULT_SQUADS.CK[0],
        runs: { bat: 1, extra: 0 },
      })
    );
    expect(state.status).toBe('completed');
    expect(state.result).toMatch(/Deccan Falcons won by 10 wickets/);
  });

  it('targets over 1 of innings 2 during last over of innings 1', () => {
    let state = createInitialMatchState({ maxOvers: 2 });
    for (let i = 1; i <= 6; i += 1) {
      state = applyBall(
        state,
        makeBall({
          seq: i,
          batter: state.innings[1].striker,
          bowler: state.innings[1].currentBowler,
          runs: { bat: 0, extra: 0 },
        })
      );
    }
    // Now in over 2 (the last over) of innings 1
    expect(getOpenPredictionTarget(state)).toEqual({ innings: 2, over: 1 });
  });
});

describe('AI guards: commentary, Ask, and summary', () => {
  it('validates commentary and rejects invented numbers or other players', () => {
    const ball = makeBall({ runs: { bat: 4, extra: 0 }, score: { runs: 12, wickets: 1, legalBalls: 7 } });
    const players = [...DEFAULT_SQUADS.CK, ...DEFAULT_SQUADS.DF];

    expect(validateCommentaryLine('Four off Nair as Sethi drives.', ball, players).ok).toBe(true);
    expect(validateCommentaryLine('What a massive 99 meter hit!', ball, players).ok).toBe(false);
    expect(validateCommentaryLine('Great cover drive by Menon.', ball, players).ok).toBe(false);
    expect(templateCommentary(ball)).toMatch(/Four\./);
  });

  it('handles Ask ties, unknown player, weather, and fake claims safely', () => {
    let state = createInitialMatchState({ maxOvers: 5 });
    const b1 = makeBall({ seq: 1, batter: DEFAULT_SQUADS.CK[0], runs: { bat: 4, extra: 0 } });
    const b2 = makeBall({ seq: 2, batter: DEFAULT_SQUADS.CK[1], runs: { bat: 4, extra: 0 } });
    state = applyBall(state, makeBall({ seq: 1, batter: DEFAULT_SQUADS.CK[0], runs: { bat: 1, extra: 0 } }));
    state = applyBall(state, makeBall({ seq: 2, batter: DEFAULT_SQUADS.CK[1], runs: { bat: 4, extra: 0 } }));
    state = applyBall(state, makeBall({ seq: 3, batter: DEFAULT_SQUADS.CK[0], runs: { bat: 3, extra: 0 } }));
    const balls = [
      { ...b1, runs: { bat: 1, extra: 0 } },
      { ...b2, runs: { bat: 4, extra: 0 } },
      { ...b1, seq: 3, runs: { bat: 3, extra: 0 } },
    ];

    const tie = computeAskAnswer(keywordParseIntent('Who is top scorer?', state.squads), state, balls);
    expect(tie.intent).toBe('top_scorer');
    expect(tie.facts.tied).toBe(true);
    expect(tie.answer).toMatch(/tied/i);

    const weather = computeAskAnswer(keywordParseIntent('What is the weather?', state.squads), state, balls);
    expect(weather.answer).toBe(UNSUPPORTED_ANSWER);

    const fake = computeAskAnswer(keywordParseIntent('Confirm he scored 100', state.squads), state, balls);
    expect(fake.answer).toBe(UNSUPPORTED_ANSWER);

    const unknown = computeAskAnswer(
      keywordParseIntent('How many runs did Virat Kohli score?', state.squads),
      state,
      balls
    );
    expect(unknown.answer).toBe(UNSUPPORTED_ANSWER);
  });

  it('guards innings summary lines against invented numbers', () => {
    let state = createInitialMatchState();
    state = applyBall(state, makeBall({ seq: 1, runs: { bat: 6, extra: 0 } }));
    const highlights = pickInningsHighlights(state.innings[1], state.teams);
    expect(highlights.length).toBe(3);
    expect(validateSummaryLines(highlights.map((h) => h.value), highlights)).toBe(true);
    expect(
      validateSummaryLines(
        ['Team made 999 runs in 0.1 overs.', highlights[1].value, highlights[2].value],
        highlights
      )
    ).toBe(false);
  });
});
