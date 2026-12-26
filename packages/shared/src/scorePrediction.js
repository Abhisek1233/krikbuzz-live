import { PREDICTION_BUCKETS } from './constants.js';

/**
 * Maps an over's total runs to its scoring bucket.
 * @param {number} actualRuns
 * @returns {'0-5' | '6-10' | '11+'}
 */
export function bucketForRuns(actualRuns) {
  if (actualRuns <= 5) return '0-5';
  if (actualRuns <= 10) return '6-10';
  return '11+';
}

/**
 * Scores a fan prediction against the actual runs scored in the over.
 * Choice recorded in README & BUILD.md: 10 for exact, 3 for adjacent
 * (so actual 6-10 awards 3 to both 0-5 and 11+), 0 otherwise.
 * @param {'0-5' | '6-10' | '11+'} bucket
 * @param {number} actualRuns
 * @returns {number}
 */
export function scorePrediction(bucket, actualRuns) {
  const actual = bucketForRuns(actualRuns);
  if (bucket === actual) return 10;

  const pickedIdx = PREDICTION_BUCKETS.indexOf(bucket);
  const actualIdx = PREDICTION_BUCKETS.indexOf(actual);
  if (pickedIdx === -1 || actualIdx === -1) return 0;

  return Math.abs(pickedIdx - actualIdx) === 1 ? 3 : 0;
}
