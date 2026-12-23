import bcrypt from 'bcryptjs';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import request from 'supertest';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { createApp } from '../src/app.js';
import { createSeededRng } from '../src/engine/rng.js';
import { replayScoreFromBalls } from '../src/engine/scoringEngine.js';
import Ball from '../src/models/Ball.js';
import InningsStats from '../src/models/InningsStats.js';
import Match from '../src/models/Match.js';
import User from '../src/models/User.js';
import { MatchEventBus } from '../src/services/eventBus.js';
import { MatchSimulator, demoSimulator } from '../src/services/matchSimulator.js';

let mongoServer;
let app;

async function createTokenForRole(role = 'fan') {
  const email = `${role}-${Date.now()}-${Math.random()}@example.com`;
  const passwordHash = await bcrypt.hash('TestPassword123!', 10);
  await User.create({ name: `Test ${role}`, email, passwordHash, role });

  const loginRes = await request(app)
    .post('/api/auth/login')
    .send({ email, password: 'TestPassword123!' });
  return loginRes.body.token;
}

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
  await Promise.all([
    Match.syncIndexes(),
    Ball.syncIndexes(),
    InningsStats.syncIndexes(),
    User.syncIndexes(),
  ]);
});

beforeEach(async () => {
  await Promise.all([
    Match.deleteMany({}),
    Ball.deleteMany({}),
    InningsStats.deleteMany({}),
    User.deleteMany({}),
  ]);
  app = createApp();
});

afterEach(async () => {
  await demoSimulator.stop();
  vi.restoreAllMocks();
});

afterAll(async () => {
  await mongoose.disconnect();
  if (mongoServer) {
    await mongoServer.stop();
  }
});

describe('Phase 3 — Persistence, Simulator & Match APIs', () => {
  describe('Database & Simulator Guarantees', () => {
    it('21–23. persists every delivery with strictly increasing unique seq numbers', async () => {
      const bus = new MatchEventBus();
      const sim = new MatchSimulator({
        matchId: 'demo',
        intervalMs: 1000,
        rng: createSeededRng(101),
        eventBus: bus,
        autoLog: false,
      });

      await sim.ensureInitialized();
      for (let i = 0; i < 10; i += 1) {
        await sim.stepOnce();
      }

      const balls = await Ball.find({ matchId: 'demo' }).sort({ seq: 1 }).lean();
      expect(balls).toHaveLength(10);
      expect(balls.map((b) => b.seq)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);

      // Unique compound index rejects duplicate (matchId, seq).
      await expect(
        Ball.create({
          ...balls[0],
          _id: new mongoose.Types.ObjectId(),
        })
      ).rejects.toMatchObject({ code: 11000 });
    });

    it('24. sequence numbers survive simulator restart', async () => {
      const sim1 = new MatchSimulator({
        matchId: 'demo',
        rng: createSeededRng(202),
        autoLog: false,
      });
      await sim1.ensureInitialized();
      await sim1.stepOnce();
      await sim1.stepOnce();
      await sim1.stepOnce();
      await sim1.stop();

      // Simulate backend restart with a brand-new simulator instance.
      const sim2 = new MatchSimulator({
        matchId: 'demo',
        rng: createSeededRng(203),
        autoLog: false,
      });
      await sim2.ensureInitialized();
      const fourth = await sim2.stepOnce();

      expect(fourth.ball.seq).toBe(4);
    });

    it('25. sequence numbers continue across innings and new match cycles without resetting', async () => {
      const sim = new MatchSimulator({
        matchId: 'demo',
        rng: createSeededRng(303),
        autoLog: false,
      });
      const events = { cycleStarted: 0, inningsCompleted: 0, matchCompleted: 0 };
      sim.eventBus = new MatchEventBus();
      sim.eventBus.on('cycle:started', () => {
        events.cycleStarted += 1;
      });
      sim.eventBus.on('innings:completed', () => {
        events.inningsCompleted += 1;
      });
      sim.eventBus.on('match:completed', () => {
        events.matchCompleted += 1;
      });

      await sim.ensureInitialized();

      // 10 wickets end innings 1 -> seq 1..10
      for (let i = 0; i < 10; i += 1) {
        await sim.stepOnce({
          outcome: { runsOffBat: 0, extras: 0, extrasType: 'none', isWicket: true, wicketType: 'bowled' },
        });
      }
      // 1 single in innings 2 wins chase (target = 1) -> seq 11 (match completed!)
      const winning = await sim.stepOnce({
        outcome: { runsOffBat: 1, extras: 0, extrasType: 'none', isWicket: false },
      });
      expect(winning.match.status).toBe('completed');
      expect(winning.ball.seq).toBe(11);

      // Next delivery seamlessly starts cycle 2 with seq 12!
      const nextCycleFirstBall = await sim.stepOnce({
        outcome: { runsOffBat: 4, extras: 0, extrasType: 'none', isWicket: false },
      });
      expect(nextCycleFirstBall.match.matchId).toBe('demo');
      expect(nextCycleFirstBall.match.matchCycle).toBe(2);
      expect(nextCycleFirstBall.ball.seq).toBe(12);
      expect(events.inningsCompleted).toBeGreaterThanOrEqual(1);
      expect(events.matchCompleted).toBe(1);
      expect(events.cycleStarted).toBe(1);
    });

    it('26. serializes concurrent simulation requests without corrupting seq or scoreboard', async () => {
      const sim = new MatchSimulator({
        matchId: 'demo',
        rng: createSeededRng(404),
        autoLog: false,
      });
      await sim.ensureInitialized();

      const results = await Promise.all(
        Array.from({ length: 12 }, () => sim.stepOnce())
      );

      const seqs = results.map((r) => r.ball.seq).sort((a, b) => a - b);
      expect(seqs).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);

      const storedBalls = await Ball.find({ matchId: 'demo' }).sort({ seq: 1 }).lean();
      expect(storedBalls).toHaveLength(12);
    });

    it('27. failed database write does not emit committed-ball event or corrupt scoreboard', async () => {
      const bus = new MatchEventBus();
      const emitted = [];
      bus.on('ball:created', (payload) => emitted.push(payload));

      const sim = new MatchSimulator({
        matchId: 'demo',
        rng: createSeededRng(505),
        eventBus: bus,
        autoLog: false,
      });
      await sim.ensureInitialized();

      const matchSpy = vi
        .spyOn(Match, 'findOneAndUpdate')
        .mockRejectedValueOnce(new Error('Simulated DB write failure'));

      await expect(sim.stepOnce()).rejects.toThrow(/Simulated DB write failure/);
      matchSpy.mockRestore();

      expect(emitted).toHaveLength(0);
      expect(await Ball.countDocuments({ matchId: 'demo' })).toBe(0);
      const match = await Match.findOne({ matchId: 'demo' }).lean();
      expect(match.lastSeq).toBe(0);
    });

    it('27b. listener errors on eventBus never corrupt committed match data', async () => {
      const bus = new MatchEventBus();
      bus.on('ball:created', () => {
        throw new Error('Listener crashed!');
      });

      const sim = new MatchSimulator({
        matchId: 'demo',
        rng: createSeededRng(506),
        eventBus: bus,
        autoLog: false,
      });
      await sim.ensureInitialized();

      const res = await sim.stepOnce();
      expect(res.ball.seq).toBe(1);
      expect(await Ball.countDocuments({ matchId: 'demo' })).toBe(1);
    });

    it('28. does not create duplicate timers when start() is called multiple times', async () => {
      const sim = new MatchSimulator({
        matchId: 'demo',
        intervalMs: 80,
        rng: createSeededRng(606),
        autoLog: false,
      });

      await sim.start();
      const firstTimer = sim._timer;
      await sim.start();
      expect(sim._timer).toBe(firstTimer);

      await new Promise((r) => setTimeout(r, 220));
      await sim.stop();

      const count = await Ball.countDocuments({ matchId: 'demo' });
      expect(count).toBeGreaterThanOrEqual(1);
      expect(sim.getStatus().running).toBe(false);
    });

    it('29. stored ball history exactly reproduces the current match scoreboard', async () => {
      const sim = new MatchSimulator({
        matchId: 'demo',
        rng: createSeededRng(707),
        autoLog: false,
      });
      await sim.ensureInitialized();

      for (let i = 0; i < 30; i += 1) {
        await sim.stepOnce();
      }

      const match = await Match.findOne({ matchId: 'demo' }).lean();
      const inningsBalls = await Ball.find({
        matchId: 'demo',
        matchCycle: match.matchCycle,
        innings: match.currentInnings,
      })
        .sort({ seq: 1 })
        .lean();

      const replayed = replayScoreFromBalls(inningsBalls);
      expect(replayed.runs).toBe(match.currentScore);
      expect(replayed.wickets).toBe(match.wickets);
      expect(replayed.legalBalls).toBe(match.legalBalls);
      expect(replayed.overs).toBe(match.currentOver);
    });
  });

  describe('Match REST APIs', () => {
    it('30. GET /api/matches includes demo match with consistent scoreboard summary', async () => {
      await demoSimulator.ensureInitialized();
      await demoSimulator.stepOnce({
        outcome: { runsOffBat: 4, extras: 0, extrasType: 'none' },
      });

      const response = await request(app).get('/api/matches');
      expect(response.status).toBe(200);
      expect(response.body.matches).toHaveLength(1);
      expect(response.body.matches[0]).toMatchObject({
        id: 'demo',
        format: 'T20',
        status: 'live',
        innings: 1,
        score: { runs: 4, wickets: 0, overs: '0.1', legalBalls: 1 },
        lastSeq: 1,
      });
    });

    it('31. GET /api/matches/demo returns full consistent snapshot', async () => {
      await demoSimulator.ensureInitialized();
      await demoSimulator.stepOnce({
        outcome: { runsOffBat: 6, extras: 0, extrasType: 'none' },
      });

      const response = await request(app).get('/api/matches/demo');
      expect(response.status).toBe(200);
      expect(response.body.match.id).toBe('demo');
      expect(response.body.match.score.runs).toBe(6);
      expect(response.body.lastSeq).toBe(1);
      expect(response.body.recentBalls).toHaveLength(1);
      expect(response.body.inningsStats.batting).toHaveLength(11);
      expect(response.body.inningsStats.bowling).toHaveLength(11);
      expect(response.body.simulator.totalStoredBalls).toBe(1);
    });

    it('32–34. GET /api/matches/demo/balls?since=seq returns ordered, duplicate-free replay after since', async () => {
      await demoSimulator.ensureInitialized();
      for (let i = 0; i < 6; i += 1) {
        await demoSimulator.stepOnce();
      }

      const replayRes = await request(app).get('/api/matches/demo/balls?since=3');
      expect(replayRes.status).toBe(200);
      expect(replayRes.body.balls.map((b) => b.seq)).toEqual([4, 5, 6]);

      const allRes = await request(app).get('/api/matches/demo/balls');
      expect(allRes.status).toBe(200);
      expect(allRes.body.balls.map((b) => b.seq)).toEqual([1, 2, 3, 4, 5, 6]);

      const emptyRes = await request(app).get('/api/matches/demo/balls?since=100');
      expect(emptyRes.status).toBe(200);
      expect(emptyRes.body).toEqual({ balls: [] });
    });

    it('35. returns HTTP 400 for invalid since parameter values', async () => {
      await demoSimulator.ensureInitialized();

      for (const bad of ['-1', 'abc', '1.5', '1e2', '9999999999999999999999']) {
        const res = await request(app).get(`/api/matches/demo/balls?since=${bad}`);
        expect(res.status).toBe(400);
      }
    });

    it('36. returns HTTP 404 for unknown match IDs across endpoints', async () => {
      const snapshotRes = await request(app).get('/api/matches/unknown-match');
      const ballsRes = await request(app).get('/api/matches/unknown-match/balls?since=0');
      const adminToken = await createTokenForRole('admin');
      const simRes = await request(app)
        .post('/api/matches/unknown-match/simulate')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(snapshotRes.status).toBe(404);
      expect(ballsRes.status).toBe(404);
      expect(simRes.status).toBe(404);
    });

    it('37–39. enforces auth/RBAC on POST /api/matches/demo/simulate and persists delivery for admin', async () => {
      await demoSimulator.ensureInitialized();

      const unauth = await request(app).post('/api/matches/demo/simulate');
      expect(unauth.status).toBe(401);

      const fanToken = await createTokenForRole('fan');
      const fanRes = await request(app)
        .post('/api/matches/demo/simulate')
        .set('Authorization', `Bearer ${fanToken}`);
      expect(fanRes.status).toBe(403);

      const adminToken = await createTokenForRole('admin');
      const adminRes = await request(app)
        .post('/api/matches/demo/simulate')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(adminRes.status).toBe(201);
      expect(adminRes.body.ball.seq).toBe(1);
      expect(adminRes.body.match.lastSeq).toBe(1);
      expect(await Ball.countDocuments({ matchId: 'demo' })).toBe(1);
    });
  });
});
