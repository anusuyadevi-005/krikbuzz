import mongoose from 'mongoose';

const batterStatSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    order: { type: Number, required: true, min: 0, max: 10 },
    status: {
      type: String,
      enum: ['yet-to-bat', 'not-out', 'out'],
      default: 'yet-to-bat',
      required: true,
    },
    runs: { type: Number, default: 0, min: 0 },
    balls: { type: Number, default: 0, min: 0 },
    fours: { type: Number, default: 0, min: 0 },
    sixes: { type: Number, default: 0, min: 0 },
    strikeRate: { type: Number, default: 0, min: 0 },
    dismissal: { type: String, default: '' },
  },
  { _id: false }
);

const bowlerStatSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    order: { type: Number, required: true, min: 0, max: 10 },
    canBowl: { type: Boolean, default: false },
    legalBalls: { type: Number, default: 0, min: 0, max: 24 },
    overs: { type: String, default: '0.0' },
    maidens: { type: Number, default: 0, min: 0 },
    runsConceded: { type: Number, default: 0, min: 0 },
    wickets: { type: Number, default: 0, min: 0 },
    wides: { type: Number, default: 0, min: 0 },
    noBalls: { type: Number, default: 0, min: 0 },
    economy: { type: Number, default: 0, min: 0 },
  },
  { _id: false }
);

const fallOfWicketSchema = new mongoose.Schema(
  {
    wicketNumber: { type: Number, required: true, min: 1, max: 10 },
    batter: { type: String, required: true },
    runs: { type: Number, required: true, min: 0 },
    legalBalls: { type: Number, required: true, min: 0, max: 120 },
    overs: { type: String, required: true },
    wicketType: { type: String, required: true },
  },
  { _id: false }
);

const extrasSchema = new mongoose.Schema(
  {
    wides: { type: Number, default: 0, min: 0 },
    noBalls: { type: Number, default: 0, min: 0 },
    byes: { type: Number, default: 0, min: 0 },
    legByes: { type: Number, default: 0, min: 0 },
    total: { type: Number, default: 0, min: 0 },
  },
  { _id: false }
);

const partnershipSchema = new mongoose.Schema(
  {
    runs: { type: Number, default: 0, min: 0 },
    balls: { type: Number, default: 0, min: 0 },
    batter1: { type: String, required: true },
    batter2: { type: String, required: true },
  },
  { _id: false }
);

/**
 * Bounded per-innings scorecard document (at most 11 batters, 11 bowlers, 10 FOW).
 * Keeps GET /api/matches/:id O(1) without scanning all historical deliveries.
 */
const inningsStatsSchema = new mongoose.Schema(
  {
    matchId: { type: String, required: true, trim: true },
    matchCycle: { type: Number, required: true, min: 1 },
    innings: { type: Number, enum: [1, 2], required: true },
    battingTeam: { type: String, required: true },
    bowlingTeam: { type: String, required: true },
    runs: { type: Number, default: 0, min: 0 },
    wickets: { type: Number, default: 0, min: 0, max: 10 },
    legalBalls: { type: Number, default: 0, min: 0, max: 120 },
    overs: { type: String, default: '0.0' },
    runRate: { type: Number, default: 0, min: 0 },
    extras: { type: extrasSchema, default: () => ({}) },
    batting: { type: [batterStatSchema], required: true },
    bowling: { type: [bowlerStatSchema], required: true },
    fallOfWickets: { type: [fallOfWicketSchema], default: () => [] },
    partnership: { type: partnershipSchema, required: true },
    // Tracks bowler-conceded runs in the active over for exact maiden detection.
    currentOverBowlerRuns: { type: Number, default: 0, min: 0 },
    status: {
      type: String,
      enum: ['in-progress', 'completed'],
      default: 'in-progress',
      required: true,
    },
  },
  {
    collection: 'innings_stats',
    timestamps: true,
    versionKey: false,
  }
);

inningsStatsSchema.index(
  { matchId: 1, matchCycle: 1, innings: 1 },
  { unique: true }
);

const InningsStats = mongoose.model('InningsStats', inningsStatsSchema);

export default InningsStats;
