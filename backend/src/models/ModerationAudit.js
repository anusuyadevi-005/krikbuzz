import mongoose from 'mongoose';

export const MODERATION_CATEGORIES = Object.freeze([
  'safe',
  'harassment',
  'hate_speech',
  'threat',
  'sexual_harassment',
  'severe_profanity',
  'spam_scam',
  'pii',
  'prompt_injection',
  'error',
]);

/**
 * Privacy-preserving moderation audit log stored separately from public chat history.
 * Uses a SHA-256 text hash (not raw abusive content) and a 30-day TTL retention policy.
 */
const moderationAuditSchema = new mongoose.Schema(
  {
    matchId: {
      type: String,
      required: true,
      trim: true,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    decision: {
      type: String,
      enum: ['approved', 'rejected', 'error'],
      required: true,
    },
    source: {
      type: String,
      enum: ['deterministic', 'gemini'],
      required: true,
    },
    category: {
      type: String,
      enum: MODERATION_CATEGORIES,
      required: true,
    },
    reason: {
      type: String,
      required: true,
      maxlength: 240,
    },
    textHash: {
      type: String,
      required: true,
    },
    latencyMs: {
      type: Number,
      default: 0,
      min: 0,
    },
    createdAt: {
      type: Date,
      default: Date.now,
      expires: 60 * 60 * 24 * 30, // 30-day automatic retention
    },
  },
  {
    collection: 'moderation_audits',
    versionKey: false,
  }
);

moderationAuditSchema.index({ matchId: 1, decision: 1, createdAt: -1 });
moderationAuditSchema.index({ matchId: 1, category: 1 });
moderationAuditSchema.index({ userId: 1, createdAt: -1 });

const ModerationAudit = mongoose.model('ModerationAudit', moderationAuditSchema);

export default ModerationAudit;
