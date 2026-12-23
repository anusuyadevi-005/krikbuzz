export const PREDICTION_BUCKETS = Object.freeze(['0-5', '6-10', '11+']);

export const BUCKET_META = Object.freeze([
  { id: '0-5', label: '0-5 runs', description: 'Low-scoring over' },
  { id: '6-10', label: '6-10 runs', description: 'Balanced over' },
  { id: '11+', label: '11+ runs', description: 'High-scoring over' },
]);

export const POINTS_CORRECT = 10;
export const POINTS_ADJACENT = 3;
export const POINTS_INCORRECT = 0;

/**
 * Maps an over's total runs (including ALL extras: wides, no-balls, byes, leg-byes)
 * to one of the three mandatory prediction buckets.
 *
 * @param {number} totalRuns
 * @returns {'0-5' | '6-10' | '11+'}
 */
export function getRunBucket(totalRuns) {
  if (!Number.isInteger(totalRuns) || totalRuns < 0) {
    throw new Error(`Invalid over total runs: ${totalRuns}`);
  }
  if (totalRuns <= 5) return '0-5';
  if (totalRuns <= 10) return '6-10';
  return '11+';
}

/**
 * Pure scoring function implementing the exact mandatory scoring matrix:
 * - Same bucket: 10 points (`correct`)
 * - Adjacent bucket: 3 points (`adjacent`)
 * - Non-adjacent bucket: 0 points (`incorrect`)
 *
 * @param {'0-5' | '6-10' | '11+'} predictedBucket
 * @param {'0-5' | '6-10' | '11+'} actualBucket
 * @returns {{ points: number, outcome: 'correct' | 'adjacent' | 'incorrect' }}
 */
export function scorePrediction(predictedBucket, actualBucket) {
  const predictedIdx = PREDICTION_BUCKETS.indexOf(predictedBucket);
  const actualIdx = PREDICTION_BUCKETS.indexOf(actualBucket);

  if (predictedIdx === -1) {
    throw new Error(`Invalid predicted bucket: ${predictedBucket}`);
  }
  if (actualIdx === -1) {
    throw new Error(`Invalid actual bucket: ${actualBucket}`);
  }

  const distance = Math.abs(predictedIdx - actualIdx);
  if (distance === 0) {
    return { points: POINTS_CORRECT, outcome: 'correct' };
  }
  if (distance === 1) {
    return { points: POINTS_ADJACENT, outcome: 'adjacent' };
  }
  return { points: POINTS_INCORRECT, outcome: 'incorrect' };
}

/**
 * Converts zero-based internal engine over index (0..19) to 1-based public over (1..20).
 */
export function toPublicOver(zeroBasedOver) {
  return zeroBasedOver + 1;
}

/**
 * Converts 1-based public over number (1..20) to zero-based internal engine index (0..19).
 */
export function toInternalOver(publicOver) {
  return publicOver - 1;
}

/**
 * Calculates display accuracy percentage (excludes pending, locked, and cancelled).
 */
export function calculateAccuracy(correctPredictions, scoredPredictions) {
  if (!scoredPredictions || scoredPredictions <= 0) return 0;
  return Math.round((correctPredictions / scoredPredictions) * 10000) / 100;
}
