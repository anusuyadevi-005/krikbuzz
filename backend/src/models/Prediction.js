import mongoose from 'mongoose';
import { PREDICTION_BUCKETS } from '../engine/predictionScoring.js';

/**
 * Persistent fan next-over prediction.
 * Uses 1-based public over numbers (1..20) and isolates predictions by matchCycle.
 */
const predictionSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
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
    innings: {
      type: Number,
      enum: [1, 2],
      required: true,
    },
    over: {
      type: Number,
      required: true,
      min: 1,
      max: 20,
      validate: {
        validator: Number.isInteger,
        message: 'over must be an integer between 1 and 20',
      },
    },
    bucket: {
      type: String,
      enum: PREDICTION_BUCKETS,
      required: true,
    },
    status: {
      type: String,
      enum: ['pending', 'locked', 'scored', 'cancelled'],
      default: 'pending',
      required: true,
    },
    actualRuns: {
      type: Number,
      default: null,
      min: 0,
    },
    actualBucket: {
      type: String,
      enum: [...PREDICTION_BUCKETS, null],
      default: null,
    },
    points: {
      type: Number,
      default: null,
      min: 0,
    },
    outcome: {
      type: String,
      enum: ['correct', 'adjacent', 'incorrect', null],
      default: null,
    },
    lockedAt: {
      type: Date,
      default: null,
    },
    scoredAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

// Enforces strictly ONE prediction per user, match, cycle, innings, and over (even under concurrency).
predictionSchema.index(
  { userId: 1, matchId: 1, matchCycle: 1, innings: 1, over: 1 },
  { unique: true }
);

// User prediction history queries.
predictionSchema.index({ userId: 1, matchId: 1, createdAt: -1 });

// Locking and settlement lookups.
predictionSchema.index({ matchId: 1, matchCycle: 1, innings: 1, over: 1, status: 1 });

// Leaderboard aggregations.
predictionSchema.index({ matchId: 1, matchCycle: 1, status: 1, userId: 1 });

predictionSchema.methods.toPublicJSON = function toPublicJSON() {
  return {
    id: this._id.toString(),
    matchId: this.matchId,
    matchCycle: this.matchCycle,
    innings: this.innings,
    over: this.over,
    bucket: this.bucket,
    status: this.status,
    actualRuns: this.actualRuns,
    actualBucket: this.actualBucket,
    points: this.points,
    outcome: this.outcome,
    lockedAt: this.lockedAt,
    scoredAt: this.scoredAt,
    createdAt: this.createdAt,
  };
};

const Prediction = mongoose.model('Prediction', predictionSchema);

export default Prediction;
