import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import mongoose from 'mongoose';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';

let app;
let mongoServer;
let PushSubscription;
let NotificationJob;
let dispatchWicketNotifications;
let buildWicketNotificationPayload;
let userA;
let tokenA;
let userB;
let tokenB;

beforeAll(async () => {
  process.env.NODE_ENV = 'test';
  process.env.JWT_SECRET = 'phase9-push-test-jwt-secret-must-be-32-chars-min';
  process.env.PUSH_NOTIFICATIONS_ENABLED = 'false';

  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());

  const appMod = await import('../src/app.js');
  app = appMod.createApp();
  PushSubscription = (await import('../src/models/PushSubscription.js')).default;
  NotificationJob = (await import('../src/models/NotificationJob.js')).default;
  const pushMod = await import('../src/services/pushService.js');
  dispatchWicketNotifications = pushMod.dispatchWicketNotifications;
  buildWicketNotificationPayload = pushMod.buildWicketNotificationPayload;
});

beforeEach(async () => {
  await Promise.all([
    PushSubscription.deleteMany({}),
    NotificationJob.deleteMany({}),
    mongoose.connection.collection('users').deleteMany({}),
  ]);

  const resA = await request(app).post('/api/auth/signup').send({
    name: 'Fan Alpha',
    email: 'alpha-push@example.com',
    password: 'StrongPassword123!',
  });
  userA = resA.body.user;
  tokenA = resA.body.token;

  const resB = await request(app).post('/api/auth/signup').send({
    name: 'Fan Beta',
    email: 'beta-push@example.com',
    password: 'StrongPassword123!',
  });
  userB = resB.body.user;
  tokenB = resB.body.token;
});

afterAll(async () => {
  await mongoose.disconnect();
  if (mongoServer) {
    await mongoServer.stop();
  }
});

const SAMPLE_SUB_A = {
  endpoint: 'https://push.example.com/sub/alpha-1',
  keys: {
    p256dh: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM',
    auth: 'tBHItJI5svbpez7KI4CCXg',
  },
};

const SAMPLE_BALL_WICKET = {
  matchId: 'demo',
  matchCycle: 1,
  seq: 42,
  innings: 1,
  displayOver: '6.4',
  isWicket: true,
  dismissedPlayer: 'Virat Kohli',
  cumulativeRuns: 58,
  cumulativeWickets: 2,
};

describe('Phase 9 — Wicket Web Push Notifications', () => {
  it('returns public VAPID config without exposing private keys', async () => {
    const res = await request(app).get('/api/notifications/public-key');
    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('enabled');
    expect(res.body).toHaveProperty('configured');
    expect(res.body).toHaveProperty('publicKey');
    expect(res.body).not.toHaveProperty('privateKey');
    expect(JSON.stringify(res.body)).not.toContain('VAPID_PRIVATE');
  });

  it('requires auth for subscribe, unsubscribe, and preferences', async () => {
    const s1 = await request(app).post('/api/notifications/subscribe').send({
      matchId: 'demo',
      subscription: SAMPLE_SUB_A,
    });
    expect(s1.status).toBe(401);

    const s2 = await request(app).delete('/api/notifications/subscribe').send({
      endpoint: SAMPLE_SUB_A.endpoint,
    });
    expect(s2.status).toBe(401);

    const s3 = await request(app).get('/api/notifications/preferences');
    expect(s3.status).toBe(401);
  });

  it('subscribes user A, hides raw keys in preferences, and enforces ownership (403)', async () => {
    const subRes = await request(app)
      .post('/api/notifications/subscribe')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ matchId: 'demo', subscription: SAMPLE_SUB_A });

    expect(subRes.status).toBe(201);
    expect(subRes.body.subscription.enabled).toBe(true);
    expect(subRes.body.subscription.matchId).toBe('demo');
    expect(subRes.body.subscription).not.toHaveProperty('keys');

    const prefsRes = await request(app)
      .get('/api/notifications/preferences')
      .set('Authorization', `Bearer ${tokenA}`);

    expect(prefsRes.status).toBe(200);
    expect(prefsRes.body.enabled).toBe(true);
    expect(prefsRes.body.subscriptions).toHaveLength(1);
    expect(prefsRes.body.subscriptions[0]).not.toHaveProperty('keys');
    expect(prefsRes.body.subscriptions[0]).not.toHaveProperty('endpoint');

    // User B cannot hijack or delete User A's subscription
    const hijack = await request(app)
      .post('/api/notifications/subscribe')
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ matchId: 'demo', subscription: SAMPLE_SUB_A });
    expect(hijack.status).toBe(403);

    const unauthorizedDel = await request(app)
      .delete('/api/notifications/subscribe')
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ endpoint: SAMPLE_SUB_A.endpoint });
    expect(unauthorizedDel.status).toBe(403);

    // Owner can unsubscribe
    const delRes = await request(app)
      .delete('/api/notifications/subscribe')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ endpoint: SAMPLE_SUB_A.endpoint });
    expect(delRes.status).toBe(200);
    expect(delRes.body.unsubscribed).toBe(true);
  });

  it('builds accurate wicket notification payload from committed ball data', () => {
    const payload = buildWicketNotificationPayload(SAMPLE_BALL_WICKET);
    expect(payload.title).toBe('WICKET!');
    expect(payload.body).toContain('India');
    expect(payload.body).toContain('Virat Kohli');
    expect(payload.body).toContain('58/2');
    expect(payload.body).toContain('6.4');
    expect(payload.ballSeq).toBe(42);
    expect(payload.url).toBe('/live-match');
  });

  it('dispatches wicket notifications idempotently using NotificationJob unique index', async () => {
    await PushSubscription.create({
      userId: userA.id,
      matchId: 'demo',
      endpoint: SAMPLE_SUB_A.endpoint,
      keys: SAMPLE_SUB_A.keys,
      enabled: true,
    });

    const sender = vi.fn().mockResolvedValue({});

    const first = await dispatchWicketNotifications(SAMPLE_BALL_WICKET, {
      sender,
      forceEnabled: true,
    });
    expect(first).toEqual({ queued: 1, sent: 1, removed: 0 });
    expect(sender).toHaveBeenCalledTimes(1);

    // Second dispatch for the same ballSeq must NOT resend
    const second = await dispatchWicketNotifications(SAMPLE_BALL_WICKET, {
      sender,
      forceEnabled: true,
    });
    expect(second).toEqual({ queued: 0, sent: 0, removed: 0 });
    expect(sender).toHaveBeenCalledTimes(1);

    const jobs = await NotificationJob.find({ matchId: 'demo', ballSeq: 42 }).lean();
    expect(jobs).toHaveLength(1);
    expect(jobs[0].status).toBe('sent');
  });

  it('automatically removes expired push subscriptions returning HTTP 410 or 404', async () => {
    const sub410 = await PushSubscription.create({
      userId: userA.id,
      matchId: 'demo',
      endpoint: 'https://push.example.com/sub/expired-410',
      keys: SAMPLE_SUB_A.keys,
      enabled: true,
    });
    const sub404 = await PushSubscription.create({
      userId: userB.id,
      matchId: 'demo',
      endpoint: 'https://push.example.com/sub/expired-404',
      keys: SAMPLE_SUB_A.keys,
      enabled: true,
    });

    const sender = vi.fn().mockImplementation(async (sub) => {
      const err = new Error('Gone');
      err.statusCode = sub.endpoint.endsWith('410') ? 410 : 404;
      throw err;
    });

    const result = await dispatchWicketNotifications(SAMPLE_BALL_WICKET, {
      sender,
      forceEnabled: true,
    });
    expect(result).toEqual({ queued: 2, sent: 0, removed: 2 });

    const remaining = await PushSubscription.find({
      _id: { $in: [sub410._id, sub404._id] },
    }).lean();
    expect(remaining).toHaveLength(0);

    const jobs = await NotificationJob.find({ matchId: 'demo', ballSeq: 42 }).lean();
    expect(jobs.every((j) => j.status === 'expired')).toBe(true);
  });

  it('ignores non-wicket deliveries completely', async () => {
    const sender = vi.fn();
    const res = await dispatchWicketNotifications(
      { ...SAMPLE_BALL_WICKET, isWicket: false },
      { sender, forceEnabled: true }
    );
    expect(res).toEqual({ queued: 0, sent: 0, removed: 0 });
    expect(sender).not.toHaveBeenCalled();
  });
});
