export const MATCH_FORMAT = 'T20';
export const MAX_OVERS = 20;
export const MAX_WICKETS = 10;
export const BALLS_PER_OVER = 6;
export const MAX_LEGAL_BALLS = MAX_OVERS * BALLS_PER_OVER; // 120
export const MAX_OVERS_PER_BOWLER = 4;
export const MAX_LEGAL_BALLS_PER_BOWLER = MAX_OVERS_PER_BOWLER * BALLS_PER_OVER; // 24

/**
 * Realistic weighted outcome distribution for simulated T20 cricket deliveries.
 * Sum of weights = 1000.
 */
export const DELIVERY_WEIGHTS = Object.freeze([
  { kind: 'dot', weight: 300 },
  { kind: 'single', weight: 310 },
  { kind: 'double', weight: 95 },
  { kind: 'triple', weight: 10 },
  { kind: 'four', weight: 105 },
  { kind: 'six', weight: 52 },
  { kind: 'wicket', weight: 46 },
  { kind: 'wide', weight: 32 },
  { kind: 'no-ball', weight: 14 },
  { kind: 'bye', weight: 14 },
  { kind: 'leg-bye', weight: 22 },
]);

export const WICKET_TYPE_WEIGHTS = Object.freeze([
  { type: 'caught', weight: 56 },
  { type: 'bowled', weight: 24 },
  { type: 'lbw', weight: 12 },
  { type: 'run-out', weight: 8 },
]);
