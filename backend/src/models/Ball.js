import mongoose from 'mongoose';

/**
 * Immutable append-only delivery event stored permanently for replay and audit.
 * Uses integer `seq`, `over`, and `ballNumber` (never floating-point over math).
 */
const ballSchema = new mongoose.Schema(
  {
    matchId: {
      type: String,
      required: true,
      trim: true,
    },
    matchCycle: {
      type: Number,
      required: true,
      min: 1,
    },
    seq: {
      type: Number,
      required: true,
      min: 1,
      validate: {
        validator: Number.isSafeInteger,
        message: 'seq must be a safe integer',
      },
    },
    innings: {
      type: Number,
      enum: [1, 2],
      required: true,
    },
    // Zero-based integer over index (e.g., 0 for deliveries in the 1st over: 0.1..0.6).
    over: {
      type: Number,
      required: true,
      min: 0,
      max: 20,
      validate: {
        validator: Number.isInteger,
        message: 'over must be an integer',
      },
    },
    // 1-based integer ball position within the over after this delivery.
    ballNumber: {
      type: Number,
      required: true,
      min: 1,
      max: 6,
      validate: {
        validator: Number.isInteger,
        message: 'ballNumber must be an integer between 1 and 6',
      },
    },
    displayOver: {
      type: String,
      required: true,
    },
    batter: {
      type: String,
      required: true,
      trim: true,
    },
    nonStriker: {
      type: String,
      required: true,
      trim: true,
    },
    bowler: {
      type: String,
      required: true,
      trim: true,
    },
    runsOffBat: {
      type: Number,
      required: true,
      min: 0,
    },
    extras: {
      type: Number,
      required: true,
      min: 0,
    },
    extrasType: {
      type: String,
      enum: ['none', 'wide', 'no-ball', 'bye', 'leg-bye'],
      default: 'none',
      required: true,
    },
    totalRuns: {
      type: Number,
      required: true,
      min: 0,
    },
    isLegal: {
      type: Boolean,
      required: true,
    },
    isFreeHit: {
      type: Boolean,
      default: false,
      required: true,
    },
    isWicket: {
      type: Boolean,
      default: false,
      required: true,
    },
    wicketType: {
      type: String,
      enum: ['none', 'bowled', 'caught', 'lbw', 'run-out'],
      default: 'none',
      required: true,
    },
    dismissedPlayer: {
      type: String,
      default: null,
    },
    bowlerCreditedWicket: {
      type: Boolean,
      default: false,
      required: true,
    },
    cumulativeRuns: {
      type: Number,
      required: true,
      min: 0,
    },
    cumulativeWickets: {
      type: Number,
      required: true,
      min: 0,
      max: 10,
    },
    cumulativeLegalBalls: {
      type: Number,
      required: true,
      min: 0,
      max: 120,
    },
    runRate: {
      type: Number,
      required: true,
      min: 0,
    },
    timestamp: {
      type: Date,
      default: Date.now,
      required: true,
    },
    commentaryStatus: {
      type: String,
      enum: ['pending', 'processing', 'generated', 'failed'],
      default: 'pending',
      required: true,
    },
    commentarySource: {
      type: String,
      enum: ['deterministic', 'ai'],
      default: 'deterministic',
      required: true,
    },
    // Deterministic fact-only fallback preserved even when AI commentary is generated.
    fallbackCommentary: {
      type: String,
      default: null,
    },
    // Active display commentary (starts deterministic, updated asynchronously by AI worker).
    commentary: {
      type: String,
      required: true,
    },
    commentaryAttempts: {
      type: Number,
      default: 0,
      min: 0,
    },
    commentaryGeneratedAt: {
      type: Date,
      default: null,
    },
    processingLeaseUntil: {
      type: Date,
      default: null,
    },
    nextRetryAt: {
      type: Date,
      default: null,
    },
    aiModel: {
      type: String,
      default: null,
    },
    aiLatencyMs: {
      type: Number,
      default: null,
      min: 0,
    },
  },
  {
    versionKey: false,
  }
);

// Guarantees strictly unique sequence numbers per match across all innings and cycles.
ballSchema.index({ matchId: 1, seq: 1 }, { unique: true });

// Supports fast reverse lookup for recent deliveries and restart sequence reconciliation.
ballSchema.index({ matchId: 1, seq: -1 });

// Supports efficient per-cycle, per-innings historical reads & replay verification.
ballSchema.index({ matchId: 1, matchCycle: 1, innings: 1, seq: 1 });

// Durable background commentary job queue index.
ballSchema.index({ matchId: 1, commentaryStatus: 1, nextRetryAt: 1, seq: 1 });

const Ball = mongoose.model('Ball', ballSchema);

export default Ball;
