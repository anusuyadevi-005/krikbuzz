import bcrypt from 'bcryptjs';
import http from 'http';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { createApp } from '../src/app.js';
import {
  calculateAccuracy,
  getRunBucket,
  scorePrediction,
} from '../src/engine/predictionScoring.js';
import Ball from '../src/models/Ball.js';
import InningsStats from '../src/models/InningsStats.js';
import Match from '../src/models/Match.js';
import OverResult from '../src/models/OverResult.js';
import Prediction from '../src/models/Prediction.js';
import User from '../src/models/User.js';
import { eventBus } from '../src/services/eventBus.js';
import { demoSimulator } from '../src/services/matchSimulator.js';
import {
  attachPredictionEventListeners,
  cancelUnplayedOversForInnings,
  lockOverOnFirstDelivery,
  recoverUnsettledOvers,
  settleCompletedOver,
} from '../src/services/predictionService.js';
import { createLocalBroadcaster } from '../src/websocket/broadcaster.js';
import { MatchWebSocketHub } from '../src/websocket/wsServer.js';

let mongoServer;
let app;
let httpServer;
let hub;
let port;
let detachListeners;

async function createUserAndToken({ name, email, role = 'fan' }) {
  const passwordHash = await bcrypt.hash('TestPassword123!', 10);
  const user = await User.create({ name, email, passwordHash, role });
  const loginRes = await request(app)
    .post('/api/auth/login')
    .send({ email, password: 'TestPassword123!' });
  return { user, token: loginRes.body.token };
}

function openWs(query = 'matchId=demo&since=0') {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?${query}`);
    const messages = [];
    ws.on('message', (raw) => messages.push(JSON.parse(raw.toString('utf8'))));
    ws.once('open', () => resolve({ ws, messages }));
    ws.once('error', reject);
  });
}

function waitFor(predicate, timeoutMs = 4000) {
  return new Promise((resolve, reject) => {
    const deadline = Date.now() + timeoutMs;
    const t = setInterval(() => {
      if (predicate()) {
        clearInterval(t);
        resolve();
      } else if (Date.now() > deadline) {
        clearInterval(t);
        reject(new Error('Timed out waiting for condition'));
      }
    }, 15);
  });
}

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
  await Promise.all([
    User.syncIndexes(),
    Match.syncIndexes(),
    Ball.syncIndexes(),
    InningsStats.syncIndexes(),
    Prediction.syncIndexes(),
    OverResult.syncIndexes(),
  ]);
});

beforeEach(async () => {
  await Promise.all([
    User.deleteMany({}),
    Match.deleteMany({}),
    Ball.deleteMany({}),
    InningsStats.deleteMany({}),
    Prediction.deleteMany({}),
    OverResult.deleteMany({}),
  ]);
  app = createApp();
  await demoSimulator.ensureInitialized();
  detachListeners = attachPredictionEventListeners(eventBus);
});

afterEach(async () => {
  if (detachListeners) {
    detachListeners();
    detachListeners = null;
  }
  await demoSimulator.stop();
  if (hub) {
    await hub.close();
    hub = null;
  }
  if (httpServer) {
    await new Promise((r) => httpServer.close(() => r()));
    httpServer = null;
  }
});

afterAll(async () => {
  await mongoose.disconnect();
  if (mongoServer) await mongoServer.stop();
});

describe('Phase 5 — Predictions & Live Leaderboard', () => {
  describe('Pure scoring engine & matrix', () => {
    it('maps bucket boundary values accurately (0, 5, 6, 10, 11, high)', () => {
      expect(getRunBucket(0)).toBe('0-5');
      expect(getRunBucket(5)).toBe('0-5');
      expect(getRunBucket(6)).toBe('6-10');
      expect(getRunBucket(10)).toBe('6-10');
      expect(getRunBucket(11)).toBe('11+');
      expect(getRunBucket(36)).toBe('11+');
      expect(() => getRunBucket(-1)).toThrow();
    });

    it('matches all 9 combinations of the mandatory scoring matrix', () => {
      const matrix = [
        ['0-5', '0-5', 10, 'correct'],
        ['6-10', '0-5', 3, 'adjacent'],
        ['11+', '0-5', 0, 'incorrect'],
        ['0-5', '6-10', 3, 'adjacent'],
        ['6-10', '6-10', 10, 'correct'],
        ['11+', '6-10', 3, 'adjacent'],
        ['0-5', '11+', 0, 'incorrect'],
        ['6-10', '11+', 3, 'adjacent'],
        ['11+', '11+', 10, 'correct'],
      ];

      for (const [predicted, actual, expectedPoints, expectedOutcome] of matrix) {
        expect(scorePrediction(predicted, actual)).toEqual({
          points: expectedPoints,
          outcome: expectedOutcome,
        });
      }

      expect(() => scorePrediction('12+', '0-5')).toThrow();
      expect(() => scorePrediction('0-5', 'invalid')).toThrow();
    });

    it('calculates accuracy excluding non-scored predictions', () => {
      expect(calculateAccuracy(0, 0)).toBe(0);
      expect(calculateAccuracy(4, 6)).toBe(66.67);
    });
  });

  describe('Prediction API & Validation', () => {
    it('allows authenticated fan to submit valid pre-over prediction for Over 1 (HTTP 201)', async () => {
      const { user, token } = await createUserAndToken({
        name: 'Alice',
        email: 'alice@example.com',
      });

      const winRes = await request(app).get('/api/matches/demo/prediction-window');
      expect(winRes.status).toBe(200);
      expect(winRes.body).toEqual({
        matchId: 'demo',
        matchCycle: 1,
        innings: 1,
        over: 1,
        status: 'open',
        buckets: ['0-5', '6-10', '11+'],
      });

      const res = await request(app)
        .post('/api/matches/demo/predictions')
        .set('Authorization', `Bearer ${token}`)
        .send({
          innings: 1,
          over: 1,
          bucket: '6-10',
          // Spoofed fields must be ignored!
          userId: '000000000000000000000000',
          points: 999,
          status: 'scored',
        });

      expect(res.status).toBe(201);
      expect(res.body.prediction).toMatchObject({
        matchId: 'demo',
        matchCycle: 1,
        innings: 1,
        over: 1,
        bucket: '6-10',
        status: 'pending',
        points: null,
      });

      const saved = await Prediction.findById(res.body.prediction.id).lean();
      expect(saved.userId.toString()).toBe(user._id.toString());
      expect(saved.points).toBeNull();
    });

    it('rejects unauthenticated (401), invalid input (400), and unknown match (404)', async () => {
      const unauth = await request(app)
        .post('/api/matches/demo/predictions')
        .send({ innings: 1, over: 1, bucket: '0-5' });
      expect(unauth.status).toBe(401);

      const { token } = await createUserAndToken({ name: 'Bob', email: 'bob@example.com' });

      const badBucket = await request(app)
        .post('/api/matches/demo/predictions')
        .set('Authorization', `Bearer ${token}`)
        .send({ innings: 1, over: 1, bucket: '99+' });
      expect(badBucket.status).toBe(400);

      const badOver = await request(app)
        .post('/api/matches/demo/predictions')
        .set('Authorization', `Bearer ${token}`)
        .send({ innings: 1, over: 21, bucket: '0-5' });
      expect(badOver.status).toBe(400);

      const unknownMatch = await request(app)
        .post('/api/matches/missing/predictions')
        .set('Authorization', `Bearer ${token}`)
        .send({ innings: 1, over: 1, bucket: '0-5' });
      expect(unknownMatch.status).toBe(404);
    });

    it('rejects duplicate, started, completed, future, and stale-cycle predictions with HTTP 409', async () => {
      const { token } = await createUserAndToken({ name: 'Carol', email: 'carol@example.com' });

      // Valid submission for Over 1
      const first = await request(app)
        .post('/api/matches/demo/predictions')
        .set('Authorization', `Bearer ${token}`)
        .send({ innings: 1, over: 1, bucket: '0-5' });
      expect(first.status).toBe(201);

      // Duplicate for Over 1
      const dup = await request(app)
        .post('/api/matches/demo/predictions')
        .set('Authorization', `Bearer ${token}`)
        .send({ innings: 1, over: 1, bucket: '6-10' });
      expect(dup.status).toBe(409);

      // Unavailable future over (Over 2 isn't open before Over 1 starts)
      const future = await request(app)
        .post('/api/matches/demo/predictions')
        .set('Authorization', `Bearer ${token}`)
        .send({ innings: 1, over: 2, bucket: '6-10' });
      expect(future.status).toBe(409);

      // Stale cycle header
      const staleCycle = await request(app)
        .post('/api/matches/demo/predictions')
        .set('Authorization', `Bearer ${token}`)
        .set('x-match-cycle', '99')
        .send({ innings: 1, over: 1, bucket: '0-5' });
      expect(staleCycle.status).toBe(409);

      // First delivery locks Over 1 immediately
      await demoSimulator.stepOnce({
        outcome: { runsOffBat: 1, extras: 0, extrasType: 'none' },
      });

      const { token: token2 } = await createUserAndToken({
        name: 'Dave',
        email: 'dave@example.com',
      });
      const started = await request(app)
        .post('/api/matches/demo/predictions')
        .set('Authorization', `Bearer ${token2}`)
        .send({ innings: 1, over: 1, bucket: '0-5' });
      expect(started.status).toBe(409);
    });

    it('returns only the authenticated user prediction history', async () => {
      const f1 = await createUserAndToken({ name: 'Fan1', email: 'fan1@example.com' });
      const f2 = await createUserAndToken({ name: 'Fan2', email: 'fan2@example.com' });

      await request(app)
        .post('/api/matches/demo/predictions')
        .set('Authorization', `Bearer ${f1.token}`)
        .send({ innings: 1, over: 1, bucket: '0-5' });
      await request(app)
        .post('/api/matches/demo/predictions')
        .set('Authorization', `Bearer ${f2.token}`)
        .send({ innings: 1, over: 1, bucket: '11+' });

      const mine = await request(app)
        .get('/api/matches/demo/predictions/me')
        .set('Authorization', `Bearer ${f1.token}`);

      expect(mine.status).toBe(200);
      expect(mine.body.predictions).toHaveLength(1);
      expect(mine.body.predictions[0].bucket).toBe('0-5');
    });
  });

  describe('Concurrency & Locking', () => {
    it('prevents duplicate predictions under simultaneous identical requests', async () => {
      const { token } = await createUserAndToken({ name: 'Race Fan', email: 'race@example.com' });

      const responses = await Promise.all(
        Array.from({ length: 5 }, () =>
          request(app)
            .post('/api/matches/demo/predictions')
            .set('Authorization', `Bearer ${token}`)
            .send({ innings: 1, over: 1, bucket: '6-10' })
        )
      );

      const statuses = responses.map((r) => r.status).sort((a, b) => a - b);
      expect(statuses).toEqual([201, 409, 409, 409, 409]);
      expect(await Prediction.countDocuments({ matchId: 'demo' })).toBe(1);
    });

    it('locks predictions immediately when first delivery is a wide or no-ball', async () => {
      const f1 = await createUserAndToken({ name: 'Early', email: 'early@example.com' });
      const f2 = await createUserAndToken({ name: 'Late', email: 'late@example.com' });

      await request(app)
        .post('/api/matches/demo/predictions')
        .set('Authorization', `Bearer ${f1.token}`)
        .send({ innings: 1, over: 1, bucket: '6-10' });

      // Wide delivery (illegal!) starts Over 1 and MUST lock Over 1 predictions.
      const wideRes = await demoSimulator.stepOnce({
        outcome: { runsOffBat: 0, extras: 1, extrasType: 'wide', runningRuns: 0 },
      });
      await lockOverOnFirstDelivery(wideRes.ball, eventBus);

      const lockedPred = await Prediction.findOne({ userId: f1.user._id }).lean();
      expect(lockedPred.status).toBe('locked');

      const lateRes = await request(app)
        .post('/api/matches/demo/predictions')
        .set('Authorization', `Bearer ${f2.token}`)
        .send({ innings: 1, over: 1, bucket: '6-10' });
      expect(lateRes.status).toBe(409);

      // Over 2 is now open while Over 1 is in progress.
      const win = await request(app).get('/api/matches/demo/prediction-window');
      expect(win.body.over).toBe(2);
      expect(win.body.status).toBe('open');
    });

    it('serializes prediction submission against simultaneous admin simulation', async () => {
      const fan = await createUserAndToken({ name: 'FanR', email: 'fanr@example.com' });
      const admin = await createUserAndToken({
        name: 'AdminR',
        email: 'adminr@example.com',
        role: 'admin',
      });

      const [predRes, simRes] = await Promise.all([
        request(app)
          .post('/api/matches/demo/predictions')
          .set('Authorization', `Bearer ${fan.token}`)
          .send({ innings: 1, over: 1, bucket: '6-10' }),
        request(app)
          .post('/api/matches/demo/simulate')
          .set('Authorization', `Bearer ${admin.token}`),
      ]);

      expect(simRes.status).toBe(201);
      // Either prediction arrived strictly BEFORE first ball (201) or strictly AFTER (409).
      expect([201, 409]).toContain(predRes.status);
    });
  });

  describe('Settlement, Extras, Recovery, Cancellation & Leaderboard', () => {
    it('includes extras in over total, settles idempotently, and computes exact leaderboard ranking & tie-breaks', async () => {
      const alice = await createUserAndToken({ name: 'Alice', email: 'alice@example.com' });
      const bob = await createUserAndToken({ name: 'Bob', email: 'bob@example.com' });
      const charlie = await createUserAndToken({ name: 'Charlie', email: 'charlie@example.com' });

      // Over 1 predictions: Alice -> 6-10 (exact: 10), Bob -> 0-5 (adj: 3), Charlie -> 11+ (adj: 3)
      await request(app)
        .post('/api/matches/demo/predictions')
        .set('Authorization', `Bearer ${alice.token}`)
        .send({ innings: 1, over: 1, bucket: '6-10' });
      await request(app)
        .post('/api/matches/demo/predictions')
        .set('Authorization', `Bearer ${bob.token}`)
        .send({ innings: 1, over: 1, bucket: '0-5' });
      await request(app)
        .post('/api/matches/demo/predictions')
        .set('Authorization', `Bearer ${charlie.token}`)
        .send({ innings: 1, over: 1, bucket: '11+' });

      // Bowl Over 1: 4 off bat + 1 wide + 1 bye + 2 leg-byes + 3 dots = 8 total runs (bucket 6-10!)
      await demoSimulator.stepOnce({ outcome: { runsOffBat: 4, extras: 0, extrasType: 'none' } });
      await demoSimulator.stepOnce({ outcome: { runsOffBat: 0, extras: 1, extrasType: 'wide', runningRuns: 0 } });
      await demoSimulator.stepOnce({ outcome: { runsOffBat: 0, extras: 1, extrasType: 'bye', runningRuns: 1 } });
      await demoSimulator.stepOnce({ outcome: { runsOffBat: 0, extras: 2, extrasType: 'leg-bye', runningRuns: 2 } });
      await demoSimulator.stepOnce({ outcome: { runsOffBat: 0, extras: 0, extrasType: 'none' } });
      await demoSimulator.stepOnce({ outcome: { runsOffBat: 0, extras: 0, extrasType: 'none' } });
      await demoSimulator.stepOnce({ outcome: { runsOffBat: 0, extras: 0, extrasType: 'none' } });

      // Wait for async listener settlement, then explicitly re-run settlement twice to prove idempotency.
      await waitFor(
        async () => (await Prediction.countDocuments({ status: 'scored' })) === 3
      ).catch(() => {});

      await settleCompletedOver({ matchId: 'demo', matchCycle: 1, innings: 1, over: 1 }, eventBus);
      const rerun = await settleCompletedOver(
        { matchId: 'demo', matchCycle: 1, innings: 1, over: 1 },
        eventBus
      );
      expect(rerun.alreadySettled).toBe(true);

      const lbRes = await request(app).get('/api/matches/demo/leaderboard');
      expect(lbRes.status).toBe(200);
      expect(lbRes.body.leaderboard).toHaveLength(3);
      expect(lbRes.body.leaderboard[0]).toMatchObject({
        rank: 1,
        name: 'Alice',
        points: 10,
        totalPredictions: 1,
        correctPredictions: 1,
        adjacentPredictions: 0,
        accuracy: 100,
      });
      // Ensure NO private fields (email / passwordHash) are exposed!
      for (const row of lbRes.body.leaderboard) {
        expect(row.email).toBeUndefined();
        expect(row.passwordHash).toBeUndefined();
      }
      // Deterministic tie-breaker between Bob & Charlie (both 3 pts, 0 exact -> sorted by userId ASC)
      const [second, third] = lbRes.body.leaderboard.slice(1);
      expect(second.points).toBe(3);
      expect(third.points).toBe(3);
      expect(second.userId.localeCompare(third.userId)).toBeLessThan(0);
    });

    it('recovers unsettled completed overs on restart', async () => {
      detachListeners();
      detachListeners = null;

      const alice = await createUserAndToken({ name: 'Alice', email: 'alice2@example.com' });
      await request(app)
        .post('/api/matches/demo/predictions')
        .set('Authorization', `Bearer ${alice.token}`)
        .send({ innings: 1, over: 1, bucket: '0-5' });

      // Complete Over 1 without listeners attached (simulates crash before settlement).
      for (let i = 0; i < 6; i += 1) {
        await demoSimulator.stepOnce({
          outcome: { runsOffBat: 0, extras: 0, extrasType: 'none' },
        });
      }

      expect((await Prediction.findOne({ userId: alice.user._id }).lean()).status).toBe('pending');

      const recovered = await recoverUnsettledOvers('demo', eventBus);
      expect(recovered.recoveredCount).toBe(1);

      const settled = await Prediction.findOne({ userId: alice.user._id }).lean();
      expect(settled.status).toBe('scored');
      expect(settled.points).toBe(10);
    });

    it('cancels incomplete-over and unplayed future-over predictions with 0 points', async () => {
      const fan = await createUserAndToken({ name: 'CancelFan', email: 'cancel@example.com' });
      await Prediction.create([
        {
          userId: fan.user._id,
          matchId: 'demo',
          matchCycle: 1,
          innings: 1,
          over: 2,
          bucket: '6-10',
          status: 'locked',
        },
        {
          userId: fan.user._id,
          matchId: 'demo',
          matchCycle: 1,
          innings: 1,
          over: 5,
          bucket: '0-5',
          status: 'pending',
        },
      ]);

      // Bowl 6 dots (Over 1) then 10 wickets (ends innings 1 inside Over 2/3 incomplete!)
      for (let i = 0; i < 6; i += 1) {
        await demoSimulator.stepOnce({ outcome: { runsOffBat: 0, extras: 0, extrasType: 'none' } });
      }
      await demoSimulator.stepOnce({
        outcome: { runsOffBat: 0, extras: 0, extrasType: 'none', isWicket: true, wicketType: 'bowled' },
      });

      await cancelUnplayedOversForInnings({ matchId: 'demo', matchCycle: 1, innings: 1 }, eventBus);

      const cancelled = await Prediction.find({ userId: fan.user._id }).sort({ over: 1 }).lean();
      expect(cancelled.every((p) => p.status === 'cancelled' && p.points === 0)).toBe(true);

      // Cancelled predictions never contribute to leaderboard or accuracy!
      const lb = await request(app).get('/api/matches/demo/leaderboard');
      expect(lb.body.leaderboard).toEqual([]);
    });

    it('exposes real prediction metrics to admins via GET /api/admin/prediction-stats', async () => {
      const fan = await createUserAndToken({ name: 'MetricFan', email: 'mf@example.com' });
      const admin = await createUserAndToken({
        name: 'MetricAdmin',
        email: 'ma@example.com',
        role: 'admin',
      });

      await request(app)
        .post('/api/matches/demo/predictions')
        .set('Authorization', `Bearer ${fan.token}`)
        .send({ innings: 1, over: 1, bucket: '6-10' });

      const fanDenied = await request(app)
        .get('/api/admin/prediction-stats')
        .set('Authorization', `Bearer ${fan.token}`);
      expect(fanDenied.status).toBe(403);

      const res = await request(app)
        .get('/api/admin/prediction-stats')
        .set('Authorization', `Bearer ${admin.token}`);
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({
        matchId: 'demo',
        totalPredictions: 1,
        pendingPredictions: 1,
        mostPopularBucket: '6-10',
      });
    });
  });

  describe('WebSocket prediction & leaderboard events', () => {
    it('broadcasts prediction_window, over_result, and leaderboard_update without disrupting ball seq', async () => {
      httpServer = http.createServer(app);
      hub = new MatchWebSocketHub({
        broadcaster: createLocalBroadcaster(eventBus),
        heartbeatIntervalMs: 10000,
      });
      hub.attach(httpServer);
      await new Promise((r) => httpServer.listen(0, '127.0.0.1', r));
      port = httpServer.address().port;

      const client = await openWs('matchId=demo&since=0');
      await waitFor(() => client.messages.some((m) => m.type === 'sync'));

      for (let i = 0; i < 6; i += 1) {
        await demoSimulator.stepOnce({
          outcome: { runsOffBat: 1, extras: 0, extrasType: 'none' },
        });
      }

      await waitFor(
        () =>
          client.messages.some((m) => m.type === 'prediction_window' && m.status === 'locked') &&
          client.messages.some((m) => m.type === 'over_result' && m.actualRuns === 6) &&
          client.messages.some((m) => m.type === 'leaderboard_update')
      );

      // Existing ball messages remain strictly untouched with top-level integer seq 1..6.
      const ballSeqs = client.messages.filter((m) => m.type === 'ball').map((m) => m.seq);
      expect(ballSeqs).toEqual([1, 2, 3, 4, 5, 6]);

      // Non-ball events must NOT carry ball sequence numbers.
      const overResult = client.messages.find((m) => m.type === 'over_result');
      expect(overResult.seq).toBeUndefined();
      expect(overResult.actualBucket).toBe('6-10');

      client.ws.close();
    });
  });
});
