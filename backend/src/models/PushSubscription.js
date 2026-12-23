import mongoose from 'mongoose';

/**
 * Browser Web Push subscription tied to an authenticated user & match.
 * Endpoints and encryption keys are sensitive operational data and MUST NEVER
 * be exposed through public APIs.
 */
const pushSubscriptionSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    matchId: {
      type: String,
      required: true,
      trim: true,
    },
    endpoint: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    keys: {
      p256dh: { type: String, required: true },
      auth: { type: String, required: true },
    },
    enabled: {
      type: Boolean,
      default: true,
      required: true,
    },
    lastNotificationAt: {
      type: Date,
      default: null,
    },
  },
  {
    collection: 'push_subscriptions',
    timestamps: true,
    versionKey: false,
  }
);

pushSubscriptionSchema.index({ matchId: 1, enabled: 1 });
pushSubscriptionSchema.index({ userId: 1, matchId: 1 });

const PushSubscription = mongoose.model('PushSubscription', pushSubscriptionSchema);

export default PushSubscription;
