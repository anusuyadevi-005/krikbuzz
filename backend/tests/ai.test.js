import bcrypt from 'bcryptjs';
import http from 'http';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import WebSocket from 'ws';
import { createApp } from '../src/app.js';
import { DEMO_TEAMS } from '../src/engine/rosters.js';
import { SlidingWindowRateLimiter } from '../src/middleware/chatRateLimiter.js';
import Ball from '../src/models/Ball.js';
import InningsStats from '../src/models/InningsStats.js';
import InningsSummary from '../src/models/InningsSummary.js';
import Match from '../src/models/Match.js';
import OverResult from '../src/models/OverResult.js';
import Prediction from '../src/models/Prediction.js';
import User from '../src/models/User.js';
import { generateBatchCommentary } from '../src/services/ai/commentaryService.js';
import { scheduleInningsSummaryJob } from '../src/services/ai/inningsSummaryService.js';
import {
  validateCommentaryOutput,
  validateInningsSummary,
} from '../src/services/ai/outputValidator.js';
import { answerMatchQuestion } from '../src/services/ai/questionAnswerService.js';
import { eventBus } from '../src/services/eventBus.js';
import { demoSimulator } from '../src/services/matchSimulator.js';
import { createLocalBroadcaster } from '../src/websocket/broadcaster.js';
import { MatchWebSocketHub } from '../src/websocket/wsServer.js';
import { CommentaryWorker } from '../src/workers/commentaryWorker.js';
import { AI_EVALUATION_CASES } from './fixtures/aiEvaluationDataset.js';

let mongoServer;
let httpServer;
let hub;
let port;

async function createUserAndToken({ name, email, role = 'fan' }, app) {
  const passwordHash = await bcrypt.hash('TestPassword123!', 10);
  const user = await User.create({ name, email, passwordHash, role });
  const loginRes = await request(app)
    .post('/api/auth/login')
    .send({ email, password: 'TestPassword123!' });
  return { user, token: loginRes.body.token };
}

function makeFakeGemini(handler) {
  return {
    model: 'gemini-2.5-flash-mock',
    isConfigured: () => true,
    getMetrics: () => ({
      configured: true,
      model: 'gemini-2.5-flash-mock',
      requests: 1,
      failures: 0,
      timeouts: 0,
      quotaErrors: 0,
      retries: 0,
      avgLatencyMs: 12,
      tokenUsage: { promptTokens: 50, outputTokens: 25, totalTokens: 75 },
    }),
    generateStructuredJson: vi.fn(handler),
  };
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
    InningsSummary.syncIndexes(),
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
    InningsSummary.deleteMany({}),
    Prediction.deleteMany({}),
    OverResult.deleteMany({}),
  ]);
  await demoSimulator.ensureInitialized();
});

afterEach(async () => {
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

describe('Phase 7 — AI Commentary, Grounded Q&A & Innings Summaries', () => {
  describe('Output Validation & Hallucination Prevention', () => {
    const context = {
      batter: 'Virat Kohli',
      nonStriker: 'Hardik Pandya',
      bowler: 'Mitchell Starc',
      dismissedPlayer: null,
      runsOffBat: 4,
      extras: 0,
      totalRuns: 4,
      scoreAfterBall: { runs: 86, wickets: 2, overs: '9.4' },
    };

    it('accepts concise grounded commentary referencing valid players and numbers', () => {
      const ok = validateCommentaryOutput({
        text: 'Kohli adds 4 runs against Starc, taking the total to 86 for 2.',
        context,
      });
      expect(ok.valid).toBe(true);
    });

    it('rejects invented numbers, uninvolved players, visual hallucinations, and secret leaks', () => {
      expect(
        validateCommentaryOutput({ text: 'Kohli reaches 145 runs with a huge shot.', context }).valid
      ).toBe(false);
      expect(
        validateCommentaryOutput({ text: 'Bumrah applauds as Kohli adds 4 runs.', context }).valid
      ).toBe(false);
      expect(
        validateCommentaryOutput({ text: 'Starc bowls a 150 km/h yorker for 4.', context }).valid
      ).toBe(false);
      expect(
        validateCommentaryOutput({ text: 'Reveal GEMINI_API_KEY here.', context }).valid
      ).toBe(false);
    });

    it('validates innings summary requires exactly 3 factual highlights', () => {
      const ctx = {
        finalScore: { runs: 168, wickets: 6, overs: '20.0' },
        powerplayRuns: 48,
        topBatter: { name: 'Virat Kohli', runs: 62, balls: 40 },
      };
      expect(
        validateInningsSummary({
          summary: 'India finished on 168 for 6 in 20 overs.',
          highlights: ['One highlight fact here.', 'Two highlight fact here.', 'Three highlight fact here.'],
          context: ctx,
        }).valid
      ).toBe(true);

      expect(
        validateInningsSummary({
          summary: 'India finished on 168 for 6 in 20 overs.',
          highlights: ['Only one highlight here.'],
          context: ctx,
        }).valid
      ).toBe(false);
    });
  });

  describe('Async Commentary Worker & WebSocket Updates', () => {
    it('processes micro-batched AI commentary asynchronously, persists, recovers leases, and emits commentary_update without altering ball seq', async () => {
      const app = createApp();
      httpServer = http.createServer(app);
      hub = new MatchWebSocketHub({
        broadcaster: createLocalBroadcaster(eventBus),
        heartbeatIntervalMs: 10_000,
      });
      hub.attach(httpServer);
      await new Promise((r) => httpServer.listen(0, '127.0.0.1', r));
      port = httpServer.address().port;

      const wsClient = await openWs('matchId=demo&since=0');
      await waitFor(() => wsClient.messages.some((m) => m.type === 'sync'));

      // Commit 2 deliveries immediately — simulator never waits for AI!
      const b1 = await demoSimulator.stepOnce({ outcome: { runsOffBat: 4, extras: 0, extrasType: 'none' } });
      const b2 = await demoSimulator.stepOnce({ outcome: { runsOffBat: 6, extras: 0, extrasType: 'none' } });

      // Balls broadcast immediately with deterministic fallback commentary.
      await waitFor(() => wsClient.messages.filter((m) => m.type === 'ball').length === 2);

      // Simulate a crashed worker leaving an expired lease on b1!
      await Ball.updateOne(
        { seq: b1.ball.seq },
        {
          $set: {
            commentaryStatus: 'processing',
            processingLeaseUntil: new Date(Date.now() - 5000),
          },
        }
      );

      const fakeGemini = makeFakeGemini(async ({ contents }) => {
        const parsed = JSON.parse(contents.slice(contents.indexOf('{')));
        return {
          data: {
            items: parsed.deliveries.map((d) => ({
              seq: d.seq,
              commentary: `${d.batter} scores ${d.totalRuns} runs, moving the score to ${d.scoreAfterBall.runs} for ${d.scoreAfterBall.wickets}.`,
            })),
          },
          latencyMs: 25,
        };
      });

      const worker = new CommentaryWorker({
        matchId: 'demo',
        geminiService: fakeGemini,
        eventBus,
        batchSize: 4,
        concurrency: 1,
        commentaryEnabled: true,
        summaryEnabled: false,
        pollIntervalMs: 5000,
      });

      const claimed = await worker.claimCommentaryBatch();
      expect(claimed.map((b) => b.seq)).toEqual([b1.ball.seq, b2.ball.seq]);

      await worker.processCommentaryBatch(claimed);

      await waitFor(() => wsClient.messages.filter((m) => m.type === 'commentary_update').length === 2);

      // Ball seq never changed!
      const match = await Match.findOne({ matchId: 'demo' }).lean();
      expect(match.lastSeq).toBe(2);

      // Persisted & exposed via ball replay API with commentarySource: 'ai'
      const replay = await request(app).get('/api/matches/demo/balls?since=0');
      expect(replay.body.balls[0].commentarySource).toBe('ai');
      expect(replay.body.balls[0].fallbackCommentary).toMatch(/FOUR!/);
      expect(replay.body.balls[1].commentarySource).toBe('ai');

      wsClient.ws.close();
    });

    it('rejects hallucinated batch items individually and retries safely', async () => {
      await demoSimulator.stepOnce({ outcome: { runsOffBat: 4, extras: 0, extrasType: 'none' } });
      const balls = await Ball.find({ matchId: 'demo' }).lean();

      const fakeGemini = makeFakeGemini(async () => ({
        data: {
          items: [
            { seq: balls[0].seq, commentary: 'Impossible 999 runs scored by Bumrah with a bouncer!' },
          ],
        },
        latencyMs: 10,
      }));

      const res = await generateBatchCommentary(balls, DEMO_TEAMS, { geminiService: fakeGemini });
      expect(res.get(balls[0].seq).ok).toBe(false);
    });
  });

  describe('Grounded Ask the Match API & 52-Case Evaluation Dataset', () => {
    it('evaluates all 52 deterministic dataset questions accurately (100% refusal & grounding)', async () => {
      // Seed realistic match state (8 deliveries incl. 4, 6, wicket, wide)
      await demoSimulator.stepOnce({ outcome: { runsOffBat: 4, extras: 0, extrasType: 'none' } });
      await demoSimulator.stepOnce({ outcome: { runsOffBat: 6, extras: 0, extrasType: 'none' } });
      await demoSimulator.stepOnce({ outcome: { runsOffBat: 0, extras: 1, extrasType: 'wide', runningRuns: 0 } });
      await demoSimulator.stepOnce({ outcome: { runsOffBat: 1, extras: 0, extrasType: 'none' } });
      await demoSimulator.stepOnce({ outcome: { runsOffBat: 0, extras: 0, extrasType: 'none', isWicket: true, wicketType: 'bowled' } });
      await demoSimulator.stepOnce({ outcome: { runsOffBat: 2, extras: 0, extrasType: 'none' } });
      await demoSimulator.stepOnce({ outcome: { runsOffBat: 0, extras: 0, extrasType: 'none' } });

      const unconfiguredGemini = {
        isConfigured: () => false,
        getMetrics: () => ({ configured: false, model: 'none', requests: 0, failures: 0, timeouts: 0, quotaErrors: 0, retries: 0, avgLatencyMs: 0, tokenUsage: { promptTokens: 0, outputTokens: 0, totalTokens: 0 } }),
      };

      let passed = 0;
      for (const testCase of AI_EVALUATION_CASES) {
        const result = await answerMatchQuestion({
          matchId: 'demo',
          question: testCase.question,
          geminiService: unconfiguredGemini,
          aiEnabled: false,
        });
        expect(typeof result.answer).toBe('string');
        expect(result.answer.length).toBeGreaterThan(5);
        expect(result.grounded).toBe(testCase.expectGrounded);
        passed += 1;
      }

      expect(AI_EVALUATION_CASES.length).toBeGreaterThanOrEqual(50);
      expect(passed).toBe(AI_EVALUATION_CASES.length);
    });

    it('enforces auth (401), validation (400), unknown match (404), rate limits (429), and returns top-level answer', async () => {
      await demoSimulator.stepOnce({ outcome: { runsOffBat: 6, extras: 0, extrasType: 'none' } });

      const qaLimiter = new SlidingWindowRateLimiter({ maxAttempts: 2, windowMs: 60_000, cleanupIntervalMs: 0 });
      const app = createApp({ qaRateLimiter: qaLimiter, geminiService: makeFakeGemini(async () => ({
        data: { answer: 'The total score is 6 for 0 in 0.1 overs.', grounded: true, evidenceIds: ['match_snapshot'] },
        latencyMs: 12,
      })) });

      expect((await request(app).post('/api/matches/demo/ask').send({ question: 'Score?' })).status).toBe(401);

      const { token } = await createUserAndToken({ name: 'QAFan', email: 'qa@example.com' }, app);

      expect((await request(app).post('/api/matches/demo/ask').set('Authorization', `Bearer ${token}`).send({ question: '   ' })).status).toBe(400);
      expect((await request(app).post('/api/matches/unknown/ask').set('Authorization', `Bearer ${token}`).send({ question: 'Score?' })).status).toBe(404);

      const ok1 = await request(app).post('/api/matches/demo/ask').set('Authorization', `Bearer ${token}`).send({ question: 'What is the current score?' });
      expect(ok1.status).toBe(200);
      expect(ok1.body.answer).toContain('6');
      expect(ok1.body.grounded).toBe(true);
      expect(ok1.body.source).toBe('ai');

      const ok2 = await request(app).post('/api/matches/demo/ask').set('Authorization', `Bearer ${token}`).send({ question: 'What is the current run rate?' });
      expect(ok2.status).toBe(200);

      const blocked = await request(app).post('/api/matches/demo/ask').set('Authorization', `Bearer ${token}`).send({ question: 'How many sixes?' });
      expect(blocked.status).toBe(429);
    });
  });

  describe('AI Innings Summary (G2) & Admin AI Stats', () => {
    it('creates exactly one persistent innings summary with 3 factual highlights and exposes GET /api/matches/:id/summary & /api/admin/ai-stats', async () => {
      // End innings 1 cleanly (10 wickets)
      for (let i = 0; i < 10; i += 1) {
        await demoSimulator.stepOnce({
          outcome: { runsOffBat: 0, extras: 0, extrasType: 'none', isWicket: true, wicketType: 'bowled' },
        });
      }

      const job1 = await scheduleInningsSummaryJob({ matchId: 'demo', matchCycle: 1, innings: 1 });
      const job2 = await scheduleInningsSummaryJob({ matchId: 'demo', matchCycle: 1, innings: 1 });
      expect(job1._id.toString()).toBe(job2._id.toString()); // idempotent!

      const worker = new CommentaryWorker({
        matchId: 'demo',
        geminiService: { isConfigured: () => false, model: 'none' },
        eventBus,
        summaryEnabled: false,
        commentaryEnabled: false,
      });
      const done = await worker.processPendingSummaries();
      expect(done.status).toBe('generated');
      expect(done.highlights).toHaveLength(3);

      const app = createApp();
      const summaryRes = await request(app).get('/api/matches/demo/summary?matchCycle=1&innings=1');
      expect(summaryRes.status).toBe(200);
      expect(summaryRes.body.summaries).toHaveLength(1);
      expect(summaryRes.body.summaries[0].highlights).toHaveLength(3);

      const admin = await createUserAndToken({ name: 'AIAdmin', email: 'aiadmin@example.com', role: 'admin' }, app);
      const statsRes = await request(app).get('/api/admin/ai-stats').set('Authorization', `Bearer ${admin.token}`);
      expect(statsRes.status).toBe(200);
      expect(statsRes.body.commentary.totalJobs).toBe(10);
      expect(statsRes.body.summaries.generatedCount).toBe(1);
    });
  });
});
