import mongoose from 'mongoose';
import { PREDICTION_BUCKETS } from '../engine/predictionScoring.js';

/**
 * Persistent record of completed (or incomplete) overs so prediction settlement
 * is idempotent and fully recoverable across server restarts.
 */
const overResultSchema = new mongoose.Schema(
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
    innings: {
      type: Number,
      enum: [1, 2],
      required: true,
    },
    // 1-based public over number (1..20).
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
    firstSeq: {
      type: Number,
      required: true,
      min: 1,
    },
    lastSeq: {
      type: Number,
      required: true,
      min: 1,
    },
    totalRuns: {
      type: Number,
      required: true,
      min: 0,
    },
    legalBalls: {
      type: Number,
      required: true,
      min: 0,
      max: 6,
    },
    actualBucket: {
      type: String,
      enum: PREDICTION_BUCKETS,
      required: true,
    },
    completionStatus: {
      type: String,
      enum: ['completed', 'incomplete'],
      required: true,
    },
    completedAt: {
      type: Date,
      required: true,
    },
    settlementStatus: {
      type: String,
      enum: ['pending', 'settled', 'failed'],
      default: 'pending',
      required: true,
    },
    settlementError: {
      type: String,
      default: null,
    },
    retryCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    settledAt: {
      type: Date,
      default: null,
    },
  },
  {
    collection: 'over_results',
    timestamps: true,
    versionKey: false,
  }
);

overResultSchema.index(
  { matchId: 1, matchCycle: 1, innings: 1, over: 1 },
  { unique: true }
);

overResultSchema.index({ settlementStatus: 1, updatedAt: 1 });

const OverResult = mongoose.model('OverResult', overResultSchema);

export default OverResult;
