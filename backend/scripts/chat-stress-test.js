import bcrypt from 'bcryptjs';
import fs from 'fs';
import http from 'http';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import path from 'path';
import { fileURLToPath } from 'url';
import request from 'supertest';
import WebSocket from 'ws';
import { createApp } from '../src/app.js';
import { SlidingWindowRateLimiter } from '../src/middleware/chatRateLimiter.js';
import Ball from '../src/models/Ball.js';
import ChatCounter from '../src/models/ChatCounter.js';
import ChatMessage from '../src/models/ChatMessage.js';
import InningsStats from '../src/models/InningsStats.js';
import Match from '../src/models/Match.js';
import ModerationAudit from '../src/models/ModerationAudit.js';
import OverResult from '../src/models/OverResult.js';
import Prediction from '../src/models/Prediction.js';
import User from '../src/models/User.js';
import { eventBus } from '../src/services/eventBus.js';
import { demoSimulator } from '../src/services/matchSimulator.js';
import { attachPredictionEventListeners } from '../src/services/predictionService.js';
import { createLocalBroadcaster } from '../src/websocket/broadcaster.js';
import { MatchWebSocketHub } from '../src/websocket/wsServer.js';

/**
 * Deterministic high-volume chat + 50-client WebSocket stress test.
 * Uses MOCKED AI moderation so no Gemini API quota is consumed.
 * Reports mocked moderation latency separately from WebSocket broadcast latency.
 */
async function run() {
  const ms = await MongoMemoryServer.create();
  await mongoose.connect(ms.getUri());
  await Promise.all([
    User.syncIndexes(),
    Match.syncIndexes(),
    Ball.syncIndexes(),
    InningsStats.syncIndexes(),
    Prediction.syncIndexes(),
    OverResult.syncIndexes(),
    ChatCounter.syncIndexes(),
    ChatMessage.syncIndexes(),
    ModerationAudit.syncIndexes(),
  ]);

  const moderationLatencies = [];
  const rateLimiter = new SlidingWindowRateLimiter({ maxAttempts: 5, windowMs: 10_000 });
  const mockModerator = async (text) => {
    const start = Date.now();
    await new Promise((r) => setTimeout(r, 15)); // simulated 15ms async moderation call
    moderationLatencies.push(Date.now() - start);
    if (text.includes('[ABUSE]')) {
      return { allowed: false, category: 'harassment', reason: 'Mock abuse', source: 'gemini', latencyMs: 15 };
    }
    return { allowed: true, category: 'safe', reason: 'Mock safe', source: 'gemini', latencyMs: 15 };
  };

  const app = createApp({ chatRateLimiter: rateLimiter, moderator: mockModerator });
  const httpServer = http.createServer(app);
  const hub = new MatchWebSocketHub({
    broadcaster: createLocalBroadcaster(eventBus),
    heartbeatIntervalMs: 30_000,
  });
  hub.attach(httpServer);
  const detachPred = attachPredictionEventListeners(eventBus);

  await new Promise((r) => httpServer.listen(0, '127.0.0.1', r));
  const port = httpServer.address().port;

  // Use shorter interval for fast stress test while testing real concurrency.
  demoSimulator.intervalMs = 1500;
  await demoSimulator.start();

  // Seed 4 authenticated fans
  const fans = [];
  const hash = await bcrypt.hash('StressPass123!', 10);
  for (let i = 1; i <= 4; i += 1) {
    const email = `stressfan${i}@example.com`;
    await User.create({ name: `Stress Fan ${i}`, email, passwordHash: hash, role: 'fan' });
    const login = await request(app).post('/api/auth/login').send({ email, password: 'StressPass123!' });
    fans.push({ name: `Stress Fan ${i}`, token: login.body.token });
  }

  // Connect 50 WebSocket clients
  const ballLatencies = [];
  const chatLatencies = [];
  const clients = await Promise.all(
    Array.from({ length: 50 }, () =>
      new Promise((resolve, reject) => {
        const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=demo&since=0`);
        const state = { ws, balls: new Set(), chats: new Set(), dupBalls: 0, dupChats: 0 };
        ws.on('message', (raw) => {
          const rx = Date.now();
          const m = JSON.parse(raw.toString('utf8'));
          if (m.type === 'ball') {
            if (state.balls.has(m.seq)) state.dupBalls += 1;
            state.balls.add(m.seq);
            const lat = rx - new Date(m.timestamp).getTime();
            if (lat >= 0) ballLatencies.push(lat);
          } else if (m.type === 'chat') {
            if (state.chats.has(m.chatSeq)) state.dupChats += 1;
            state.chats.add(m.chatSeq);
            const lat = rx - new Date(m.message.createdAt).getTime();
            if (lat >= 0) chatLatencies.push(lat);
          }
        });
        ws.once('open', () => resolve(state));
        ws.once('error', reject);
      })
    )
  );

  // Send mixed approved, abusive (422), and rate-limited (429) messages concurrently
  let approved = 0;
  let rejectedMod = 0;
  let rejectedRate = 0;
  let dbErrors = 0;

  const jobs = [];
  for (const fan of fans) {
    // 7 attempts per fan -> 5 processed (incl. 1 abusive -> 422), 2 rate-limited -> 429
    for (let i = 1; i <= 7; i += 1) {
      const text = i === 3 ? `[ABUSE] Bad comment ${i}` : `Go team! Shot #${i} from ${fan.name}`;
      jobs.push(
        request(app)
          .post('/api/matches/demo/chat')
          .set('Authorization', `Bearer ${fan.token}`)
          .send({ text })
          .then((res) => {
            if (res.status === 201) approved += 1;
            else if (res.status === 422) rejectedMod += 1;
            else if (res.status === 429) rejectedRate += 1;
            else dbErrors += 1;
          })
          .catch(() => {
            dbErrors += 1;
          })
      );
    }
  }

  await Promise.all(jobs);
  await new Promise((r) => setTimeout(r, 8000));
  await demoSimulator.stop();
  await new Promise((r) => setTimeout(r, 500));

  const expectedBalls = await Ball.find({ matchId: 'demo' }).select('seq').lean();
  const expectedChats = await ChatMessage.find({ matchId: 'demo', moderationStatus: 'approved' }).select('chatSeq').lean();

  let missingBalls = 0;
  let dupBalls = 0;
  let missingChats = 0;
  let dupChats = 0;

  for (const c of clients) {
    dupBalls += c.dupBalls;
    dupChats += c.dupChats;
    for (const b of expectedBalls) if (!c.balls.has(b.seq)) missingBalls += 1;
    for (const ch of expectedChats) if (!c.chats.has(ch.chatSeq)) missingChats += 1;
    c.ws.close(1000, 'Stress done');
  }

  const maxOf = (arr) => (arr.length ? Math.max(...arr) : 0);
  const avgOf = (arr) => (arr.length ? Math.round((arr.reduce((a, b) => a + b, 0) / arr.length) * 100) / 100 : 0);

  const report = {
    environment: 'local-mocked-moderation',
    moderationMode: 'MOCKED (15ms simulated delay — NOT real Gemini latency)',
    clients: clients.length,
    approvedChatMessages: approved,
    moderationRejections422: rejectedMod,
    rateLimitRejections429: rejectedRate,
    dbErrors,
    expectedBallCount: expectedBalls.length,
    missingBalls,
    duplicateBalls: dupBalls,
    expectedChatCount: expectedChats.length,
    missingChats,
    duplicateChats: dupChats,
    ballDeliveryLatencyMs: { avg: avgOf(ballLatencies), max: maxOf(ballLatencies), count: ballLatencies.length },
    chatBroadcastLatencyMs: { avg: avgOf(chatLatencies), max: maxOf(chatLatencies), count: chatLatencies.length },
    mockedModerationLatencyMs: { avg: avgOf(moderationLatencies), max: maxOf(moderationLatencies), count: moderationLatencies.length },
    passed: dbErrors === 0 && missingBalls === 0 && dupBalls === 0 && missingChats === 0 && dupChats === 0 && maxOf(ballLatencies) <= 1000,
    generatedAt: new Date().toISOString(),
  };

  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const outPath = path.resolve(__dirname, '../../docs/reports/chat-stress-report.json');
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(report, null, 2), 'utf8');

  console.log('\n[ChatStress] Report:\n', JSON.stringify(report, null, 2));

  detachPred();
  rateLimiter.dispose();
  await hub.close();
  await new Promise((r) => httpServer.close(() => r()));
  await mongoose.disconnect();
  await ms.stop();

  if (!report.passed) process.exit(1);
}

run().catch((err) => {
  console.error('[ChatStress] Error:', err);
  process.exit(1);
});
