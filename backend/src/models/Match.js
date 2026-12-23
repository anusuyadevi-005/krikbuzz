import mongoose from 'mongoose';

const teamPlayerSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    role: { type: String, required: true, trim: true },
    canBowl: { type: Boolean, default: false },
  },
  { _id: false }
);

const teamSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    shortName: { type: String, required: true, trim: true },
    code: { type: String, required: true, trim: true },
    players: { type: [teamPlayerSchema], required: true },
  },
  { _id: false }
);

const inningsSummarySchema = new mongoose.Schema(
  {
    battingTeam: { type: String, required: true },
    bowlingTeam: { type: String, required: true },
    runs: { type: Number, required: true, min: 0 },
    wickets: { type: Number, required: true, min: 0, max: 10 },
    legalBalls: { type: Number, required: true, min: 0, max: 120 },
    overs: { type: String, required: true },
    runRate: { type: Number, required: true, min: 0 },
  },
  { _id: false }
);

const resultSchema = new mongoose.Schema(
  {
    winner: { type: String, default: null },
    margin: { type: String, required: true },
    summary: { type: String, required: true },
    isTie: { type: Boolean, default: false },
  },
  { _id: false }
);

/**
 * Single authoritative match snapshot document per public matchId (e.g. "demo").
 * Historical balls live in the separate `balls` collection and bounded per-innings
 * scorecards live in `innings_stats` so this document stays small forever.
 */
const matchSchema = new mongoose.Schema(
  {
    matchId: {
      type: String,
      required: true,
      unique: true,
      index: true,
      trim: true,
    },
    matchCycle: {
      type: Number,
      required: true,
      min: 1,
      default: 1,
    },
    title: {
      type: String,
      required: true,
      trim: true,
    },
    format: {
      type: String,
      required: true,
      enum: ['T20'],
      default: 'T20',
    },
    isSimulated: {
      type: Boolean,
      default: true,
      required: true,
    },
    maxOvers: {
      type: Number,
      default: 20,
      required: true,
    },
    maxWickets: {
      type: Number,
      default: 10,
      required: true,
    },
    maxLegalBalls: {
      type: Number,
      default: 120,
      required: true,
    },
    teams: {
      teamA: { type: teamSchema, required: true },
      teamB: { type: teamSchema, required: true },
    },
    status: {
      type: String,
      enum: ['live', 'completed'],
      default: 'live',
      required: true,
      index: true,
    },
    currentInnings: {
      type: Number,
      enum: [1, 2],
      default: 1,
      required: true,
    },
    currentBattingTeam: {
      type: String,
      required: true,
    },
    currentBowlingTeam: {
      type: String,
      required: true,
    },
    currentScore: {
      type: Number,
      default: 0,
      min: 0,
      required: true,
    },
    wickets: {
      type: Number,
      default: 0,
      min: 0,
      max: 10,
      required: true,
    },
    legalBalls: {
      type: Number,
      default: 0,
      min: 0,
      max: 120,
      required: true,
    },
    currentOver: {
      type: String,
      default: '0.0',
      required: true,
    },
    striker: {
      type: String,
      required: true,
    },
    nonStriker: {
      type: String,
      required: true,
    },
    currentBowler: {
      type: String,
      required: true,
    },
    lastOverBowler: {
      type: String,
      default: null,
    },
    nextBatterIndex: {
      type: Number,
      default: 2,
      min: 2,
      required: true,
    },
    isFreeHit: {
      type: Boolean,
      default: false,
      required: true,
    },
    target: {
      type: Number,
      default: null,
    },
    innings1Summary: {
      type: inningsSummarySchema,
      default: null,
    },
    result: {
      type: resultSchema,
      default: null,
    },
    // Strictly monotonic sequence counter — NEVER resets across innings or match cycles.
    lastSeq: {
      type: Number,
      default: 0,
      min: 0,
      required: true,
    },
    // Monotonic fencing token enforced on writes to reject stale simulator leaders.
    leaderFenceToken: {
      type: Number,
      default: 0,
      min: 0,
      required: true,
    },
    startedAt: {
      type: Date,
      default: Date.now,
      required: true,
    },
    completedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

const Match = mongoose.model('Match', matchSchema);

export default Match;
