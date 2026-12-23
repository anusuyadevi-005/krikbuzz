import mongoose from 'mongoose';

/**
 * Idempotent wicket push notification job log.
 * Unique compound index on (matchId, ballSeq, subscriptionId) prevents duplicate
 * notifications across multiple backend instances.
 */
const notificationJobSchema = new mongoose.Schema(
  {
    matchId: { type: String, required: true },
    ballSeq: { type: Number, required: true, min: 1 },
    subscriptionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'PushSubscription',
      required: true,
    },
    status: {
      type: String,
      enum: ['pending', 'sent', 'failed', 'expired'],
      default: 'pending',
      required: true,
    },
    title: { type: String, required: true },
    body: { type: String, required: true },
    error: { type: String, default: null },
    sentAt: { type: Date, default: null },
    createdAt: {
      type: Date,
      default: Date.now,
      expires: 60 * 60 * 24 * 14, // 14-day retention
    },
  },
  {
    collection: 'notification_jobs',
    versionKey: false,
  }
);

notificationJobSchema.index(
  { matchId: 1, ballSeq: 1, subscriptionId: 1 },
  { unique: true }
);

const NotificationJob = mongoose.model('NotificationJob', notificationJobSchema);

export default NotificationJob;
