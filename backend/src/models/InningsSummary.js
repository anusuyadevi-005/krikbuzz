import mongoose from 'mongoose';

/**
 * Persistent innings summary (G2 requirement: concise summary + exactly 3 highlights).
 * Unique per (matchId, matchCycle, innings) so duplicates are impossible and
 * previous match-cycle summaries remain preserved.
 */
const inningsSummaryRecordSchema = new mongoose.Schema(
  {
    matchId: { type: String, required: true, trim: true },
    matchCycle: { type: Number, required: true, min: 1 },
    innings: { type: Number, enum: [1, 2], required: true },
    finalSeq: { type: Number, required: true, min: 1 },
    battingTeam: { type: String, required: true },
    bowlingTeam: { type: String, required: true },
    finalScore: {
      runs: { type: Number, required: true, min: 0 },
      wickets: { type: Number, required: true, min: 0, max: 10 },
      overs: { type: String, required: true },
      legalBalls: { type: Number, required: true, min: 0, max: 120 },
    },
    topBatter: {
      name: { type: String, default: null },
      runs: { type: Number, default: 0 },
      balls: { type: Number, default: 0 },
    },
    topBowler: {
      name: { type: String, default: null },
      wickets: { type: Number, default: 0 },
      runsConceded: { type: Number, default: 0 },
      overs: { type: String, default: '0.0' },
    },
    summary: { type: String, default: '' },
    highlights: {
      type: [String],
      default: [],
    },
    status: {
      type: String,
      enum: ['pending', 'processing', 'generated', 'failed'],
      default: 'pending',
      required: true,
    },
    source: {
      type: String,
      enum: ['ai', 'deterministic'],
      default: 'deterministic',
      required: true,
    },
    aiModel: { type: String, default: null },
    aiLatencyMs: { type: Number, default: null },
    attempts: { type: Number, default: 0, min: 0 },
    processingLeaseUntil: { type: Date, default: null },
    nextRetryAt: { type: Date, default: null },
    lastError: { type: String, default: null },
    generatedAt: { type: Date, default: null },
  },
  {
    collection: 'innings_summaries',
    timestamps: true,
    versionKey: false,
  }
);

inningsSummaryRecordSchema.index(
  { matchId: 1, matchCycle: 1, innings: 1 },
  { unique: true }
);
inningsSummaryRecordSchema.index({ matchId: 1, status: 1, nextRetryAt: 1 });

const InningsSummary = mongoose.model('InningsSummary', inningsSummaryRecordSchema);

export default InningsSummary;
