import { Router } from 'express';
import { z } from 'zod';
import { env } from '../config/env.js';
import { authenticate } from '../middleware/auth.js';
import { createAuthRateLimiter } from '../middleware/rateLimiters.js';
import PushSubscription from '../models/PushSubscription.js';
import { isPushConfigured } from '../services/pushService.js';
import { formatZodErrors } from '../utils/validators.js';

const subscribeSchema = z
  .object({
    matchId: z.string().trim().min(1).max(64).default('demo'),
    subscription: z.object({
      endpoint: z.string().url().max(2048),
      keys: z.object({
        p256dh: z.string().min(10).max(512),
        auth: z.string().min(8).max(256),
      }),
    }),
  })
  .strict();

const unsubscribeSchema = z
  .object({
    endpoint: z.string().url().max(2048),
  })
  .strict();

export function createNotificationRouter() {
  const router = Router();
  const limiter = createAuthRateLimiter({ windowMs: 60_000, max: 30 });

  // Public VAPID public key (never exposes private key!).
  router.get('/public-key', (_req, res) => {
    const configured = isPushConfigured();
    return res.status(200).json({
      enabled: env.PUSH_NOTIFICATIONS_ENABLED && configured,
      configured,
      publicKey: configured ? env.VAPID_PUBLIC_KEY : null,
    });
  });

  // Subscribe authenticated user to wicket alerts for a match.
  router.post('/subscribe', limiter, authenticate, async (req, res, next) => {
    try {
      const parsed = subscribeSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          error: 'Validation Error',
          message: 'Invalid push subscription payload',
          details: formatZodErrors(parsed.error),
        });
      }

      const { matchId, subscription } = parsed.data;
      const existing = await PushSubscription.findOne({ endpoint: subscription.endpoint });
      if (existing && existing.userId.toString() !== req.user.id) {
        return res.status(403).json({
          error: 'Forbidden',
          message: 'This subscription belongs to another user.',
        });
      }

      const doc = await PushSubscription.findOneAndUpdate(
        { endpoint: subscription.endpoint },
        {
          $set: {
            userId: req.user.id,
            matchId,
            keys: subscription.keys,
            enabled: true,
          },
        },
        { upsert: true, new: true }
      );

      return res.status(201).json({
        subscription: {
          id: doc._id.toString(),
          matchId: doc.matchId,
          enabled: doc.enabled,
          createdAt: doc.createdAt,
        },
      });
    } catch (error) {
      return next(error);
    }
  });

  // Unsubscribe only if owned by the authenticated user.
  router.delete('/subscribe', limiter, authenticate, async (req, res, next) => {
    try {
      const parsed = unsubscribeSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          error: 'Validation Error',
          message: 'Invalid unsubscribe payload',
          details: formatZodErrors(parsed.error),
        });
      }

      const existing = await PushSubscription.findOne({ endpoint: parsed.data.endpoint });
      if (!existing) {
        return res.status(404).json({
          error: 'Not Found',
          message: 'Push subscription not found',
        });
      }

      if (existing.userId.toString() !== req.user.id) {
        return res.status(403).json({
          error: 'Forbidden',
          message: 'You cannot delete another user subscription.',
        });
      }

      await PushSubscription.deleteOne({ _id: existing._id });
      return res.status(200).json({ unsubscribed: true });
    } catch (error) {
      return next(error);
    }
  });

  // Return authenticated user's notification preferences (never exposes raw keys).
  router.get('/preferences', authenticate, async (req, res, next) => {
    try {
      const subs = await PushSubscription.find({ userId: req.user.id })
        .select('matchId enabled lastNotificationAt createdAt')
        .lean();

      return res.status(200).json({
        enabled: subs.some((s) => s.enabled),
        subscriptions: subs.map((s) => ({
          id: s._id.toString(),
          matchId: s.matchId,
          enabled: s.enabled,
          lastNotificationAt: s.lastNotificationAt,
          createdAt: s.createdAt,
        })),
      });
    } catch (error) {
      return next(error);
    }
  });

  return router;
}

export default createNotificationRouter();
