import mongoose from 'mongoose';

/**
 * Durable event outbox ensuring committed match events can be reconciled and
 * published even if Redis Pub/Sub disconnects temporarily or a process crashes
 * between MongoDB commit and Redis publish.
 */
const outboxEventSchema = new mongoose.Schema(
  {
    matchId: { type: String, required: true, trim: true },
    eventName: { type: String, required: true },
    seq: { type: Number, default: null },
    payload: { type: mongoose.Schema.Types.Mixed, required: true },
    published: { type: Boolean, default: false, index: true },
    publishedAt: { type: Date, default: null },
    createdAt: {
      type: Date,
      default: Date.now,
      expires: 60 * 60 * 24 * 7, // 7-day retention
    },
  },
  {
    collection: 'outbox_events',
    versionKey: false,
  }
);

outboxEventSchema.index({ published: 1, createdAt: 1 });
outboxEventSchema.index({ matchId: 1, seq: 1 });

const OutboxEvent = mongoose.model('OutboxEvent', outboxEventSchema);

export default OutboxEvent;
