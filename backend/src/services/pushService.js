import { sendNotification, setVapidDetails } from 'web-push';
import { env } from '../config/env.js';
import NotificationJob from '../models/NotificationJob.js';
import PushSubscription from '../models/PushSubscription.js';
import { eventBus as defaultEventBus } from './eventBus.js';

let vapidConfigured = false;

export function isPushConfigured() {
  return Boolean(
    env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY && env.VAPID_SUBJECT
  );
}

function ensureVapid() {
  if (!isPushConfigured()) return false;
  if (!vapidConfigured) {
    setVapidDetails(
      env.VAPID_SUBJECT,
      env.VAPID_PUBLIC_KEY,
      env.VAPID_PRIVATE_KEY
    );
    vapidConfigured = true;
  }
  return true;
}

/**
 * Formats an accurate wicket push payload from committed ball data.
 */
export function buildWicketNotificationPayload(ball) {
  const battingLabel =
    ball.matchCycle % 2 === 1
      ? ball.innings === 1 ? 'India' : 'Australia'
      : ball.innings === 1 ? 'Australia' : 'India';

  return {
    title: 'WICKET!',
    body: `${battingLabel} loses wicket #${ball.cumulativeWickets} (${ball.dismissedPlayer || 'batter'}). Score: ${ball.cumulativeRuns}/${ball.cumulativeWickets} (${ball.displayOver}).`,
    matchId: ball.matchId,
    ballSeq: ball.seq,
    url: '/live-match',
  };
}

/**
 * Non-blocking wicket push dispatch worker.
 * - Never blocks cricket scoring or WebSocket ball broadcasts.
 * - Uses unique (matchId, ballSeq, subscriptionId) index to avoid duplicate sends.
 * - Automatically removes expired (404 / 410) push subscriptions.
 * - Bounded concurrency (batches of 10).
 *
 * NOTE: External browser push services do not guarantee strict exactly-once delivery.
 */
export async function dispatchWicketNotifications(
  ball,
  {
    sender = (sub, payload) => sendNotification(sub, JSON.stringify(payload)),
    forceEnabled = false,
  } = {}
) {
  if (!ball?.isWicket) return { queued: 0, sent: 0, removed: 0 };
  if (!forceEnabled && (!env.PUSH_NOTIFICATIONS_ENABLED || !ensureVapid())) {
    return { queued: 0, sent: 0, removed: 0, skipped: 'disabled_or_unconfigured' };
  }

  const subscriptions = await PushSubscription.find({
    matchId: ball.matchId,
    enabled: true,
  }).lean();

  if (subscriptions.length === 0) return { queued: 0, sent: 0, removed: 0 };

  const payload = buildWicketNotificationPayload(ball);
  let queued = 0;
  let sent = 0;
  let removed = 0;
  const concurrency = 10;

  for (let i = 0; i < subscriptions.length; i += concurrency) {
    const chunk = subscriptions.slice(i, i + concurrency);
    await Promise.all(
      chunk.map(async (sub) => {
        let job;
        try {
          job = await NotificationJob.create({
            matchId: ball.matchId,
            ballSeq: ball.seq,
            subscriptionId: sub._id,
            title: payload.title,
            body: payload.body,
            status: 'pending',
          });
          queued += 1;
        } catch (err) {
          if (err?.code === 11000) return; // Already created by another instance!
          return;
        }

        try {
          await sender(
            {
              endpoint: sub.endpoint,
              keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth },
            },
            payload
          );
          sent += 1;
          await Promise.all([
            NotificationJob.updateOne(
              { _id: job._id },
              { $set: { status: 'sent', sentAt: new Date() } }
            ),
            PushSubscription.updateOne(
              { _id: sub._id },
              { $set: { lastNotificationAt: new Date() } }
            ),
          ]);
        } catch (err) {
          const status = err?.statusCode || err?.status;
          if (status === 404 || status === 410) {
            removed += 1;
            await PushSubscription.deleteOne({ _id: sub._id });
            await NotificationJob.updateOne(
              { _id: job._id },
              { $set: { status: 'expired', error: `Push service returned ${status}` } }
            );
          } else {
            await NotificationJob.updateOne(
              { _id: job._id },
              { $set: { status: 'failed', error: String(err?.message || 'Send failed').slice(0, 200) } }
            );
          }
        }
      })
    );
  }

  return { queued, sent, removed };
}

export function attachPushNotificationListener(eventBus = defaultEventBus) {
  const onBallCreated = (payload) => {
    const ball = payload?.ball;
    if (!ball?.isWicket) return;
    setImmediate(() => {
      dispatchWicketNotifications(ball).catch((err) => {
        console.error('[Push] Dispatch failed:', err?.message || err);
      });
    });
  };
  eventBus.on('ball:created', onBallCreated);
  return () => eventBus.off('ball:created', onBallCreated);
}
