/**
 * Invented teams and squads for the live demo match.
 * No real-world players or trademarked leagues are used.
 */

export const PREDICTION_BUCKETS = /** @type {const} */ (['0-5', '6-10', '11+']);

export const ALLOWED_EXTRA_TYPES = /** @type {const} */ (['wide', 'noball', 'bye', 'legbye']);

export const WICKET_KINDS = /** @type {const} */ (['bowled', 'caught', 'lbw', 'stumped', 'runout']);

export const ASK_INTENTS = /** @type {const} */ ([
  'score',
  'run_rate',
  'required_rate',
  'top_scorer',
  'top_wicket_taker',
  'player_runs',
  'player_wickets',
  'partnership',
  'last_over',
  'boundaries',
  'unsupported',
]);

export const UNSUPPORTED_ANSWER =
  "I can only answer from this match's ball data, and it does not cover that.";

export const MAX_COMMENTARY_LENGTH = 140;

export const DEFAULT_TEAMS = [
  { id: 'CK', name: 'Coastal Kites', shortName: 'CK', homeGround: 'Marina Ground' },
  { id: 'DF', name: 'Deccan Falcons', shortName: 'DF', homeGround: 'Ridge Oval' },
];

export const DEFAULT_SQUADS = {
  CK: [
    'R. Sethi',
    'A. Menon',
    'N. Deshmukh',
    'P. Chawla',
    'D. Pillai',
    'S. Rathore',
    'V. Kulkarni',
    'M. Qureshi',
    'T. Gokhale',
    'H. Bhandari',
    'J. Salvi',
  ],
  DF: [
    'K. Nair',
    'S. Reddy',
    'I. Tiwari',
    'B. Gowda',
    'R. Verma',
    'A. Joshi',
    'F. Siddiqui',
    'L. Naidu',
    'C. Shetty',
    'G. Patwardhan',
    'E. Dsouza',
  ],
};
