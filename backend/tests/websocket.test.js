import bcrypt from 'bcryptjs';
import http from 'http';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import WebSocket from 'ws';
import { createApp } from '../src/app.js';
import { createSeededRng } from '../src/engine/rng.js';
import Ball from '../src/models/Ball.js';
import InningsStats from '../src/models/InningsStats.js';
import Match from '../src/models/Match.js';
import User from '../src/models/User.js';
import { MatchEventBus } from '../src/services/eventBus.js';
import { MatchSimulator } from '../src/services/matchSimulator.js';
import { createLocalBroadcaster } from '../src/websocket/broadcaster.js';
import { MatchWebSocketHub } from '../src/websocket/wsServer.js';

let mongoServer;
let httpServer;
let port;
let bus;
let hub;
let sim;
let app;

function wsUrl(query = 'matchId=demo&since=0') {
  return `ws://127.0.0.1:${port}/ws?${query}`;
}

function openClient(query = 'matchId=demo&since=0', options = {}) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl(query), options);
    const messages = [];
    const balls = [];

    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString('utf8'));
      messages.push(msg);
      if (msg.type === 'ball') {
        balls.push(msg);
      }
    });

    ws.once('open', () => resolve({ ws, messages, balls }));
    ws.once('unexpected-response', (_req, res) => {
      reject(Object.assign(new Error(`Unexpected HTTP ${res.statusCode}`), { statusCode: res.statusCode }));
    });
    ws.once('error', (err) => reject(err));
  });
}

function waitFor(predicate, { timeoutMs = 4000, intervalMs = 15 } = {}) {
  return new Promise((resolve, reject) => {
    const deadline = Date.now() + timeoutMs;
    const timer = setInterval(() => {
      if (predicate()) {
        clearInterval(timer);
        resolve();
      } else if (Date.now() > deadline) {
        clearInterval(timer);
        reject(new Error('Timed out waiting for condition'));
      }
    }, intervalMs);
  });
}

async function createAdminToken() {
  const passwordHash = await bcrypt.hash('AdminPassword123!', 10);
  await User.create({
    name: 'WS Admin',
    email: 'wsadmin@example.com',
    passwordHash,
    role: 'admin',
  });
  const loginRes = await request(app).post('/api/auth/login').send({
    email: 'wsadmin@example.com',
    password: 'AdminPassword123!',
  });
  return loginRes.body.token;
}

async function startTestServer(hubOptions = {}) {
  bus = new MatchEventBus();
  app = createApp();
  httpServer = http.createServer(app);
  hub = new MatchWebSocketHub({
    broadcaster: createLocalBroadcaster(bus),
    heartbeatIntervalMs: hubOptions.heartbeatIntervalMs ?? 5000,
    maxBufferedBytes: hubOptions.maxBufferedBytes ?? 1024 * 1024,
    maxPayloadBytes: hubOptions.maxPayloadBytes ?? 16384,
    replayBatchSize: hubOptions.replayBatchSize ?? 2,
    maxReplayBufferSize: hubOptions.maxReplayBufferSize ?? 2000,
  });
  hub.attach(httpServer);

  await new Promise((resolve) => {
    httpServer.listen(0, '127.0.0.1', resolve);
  });
  port = httpServer.address().port;

  sim = new MatchSimulator({
    matchId: 'demo',
    intervalMs: 1000,
    rng: createSeededRng(777),
    eventBus: bus,
    autoLog: false,
  });
  await sim.ensureInitialized();
}

async function stopTestServer() {
  if (sim) {
    await sim.stop();
    sim = null;
  }
  if (hub) {
    await hub.close();
    hub = null;
  }
  if (httpServer) {
    await new Promise((resolve) => httpServer.close(() => resolve()));
    httpServer = null;
  }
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
  await startTestServer();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await stopTestServer();
});

afterAll(async () => {
  await mongoose.disconnect();
  if (mongoServer) {
    await mongoServer.stop();
  }
});

describe('Phase 4 — Native WebSocket Broadcasting & Reconnection Replay', () => {
  it('1–3. connects publicly without JWT on exact /ws path', async () => {
    const client = await openClient('matchId=demo&since=0');
    await waitFor(() => client.messages.some((m) => m.type === 'sync'));

    expect(client.ws.readyState).toBe(WebSocket.OPEN);
    expect(hub.getMetrics().activeConnections).toBe(1);
    client.ws.close();
  });

  it('4–5. rejects unknown match with 404 and invalid since with 400', async () => {
    await expect(openClient('matchId=nonexistent&since=0')).rejects.toMatchObject({
      statusCode: 404,
    });
    await expect(openClient('matchId=demo&since=-1')).rejects.toMatchObject({
      statusCode: 400,
    });
    await expect(openClient('matchId=demo&since=abc')).rejects.toMatchObject({
      statusCode: 400,
    });
    await expect(openClient('since=0')).rejects.toMatchObject({
      statusCode: 400,
    });
  });

  it('6–11. broadcasts valid type:"ball" messages with integer seq to multiple clients without duplicates', async () => {
    const c1 = await openClient('matchId=demo&since=0');
    const c2 = await openClient('matchId=demo&since=0');
    const c3 = await openClient('matchId=demo&since=0');

    await Promise.all([
      waitFor(() => c1.messages.some((m) => m.type === 'sync')),
      waitFor(() => c2.messages.some((m) => m.type === 'sync')),
      waitFor(() => c3.messages.some((m) => m.type === 'sync')),
    ]);

    for (let i = 0; i < 5; i += 1) {
      await sim.stepOnce();
    }

    await Promise.all([
      waitFor(() => c1.balls.length === 5),
      waitFor(() => c2.balls.length === 5),
      waitFor(() => c3.balls.length === 5),
    ]);

    for (const c of [c1, c2, c3]) {
      expect(c.balls.map((b) => b.seq)).toEqual([1, 2, 3, 4, 5]);
      for (const ball of c.balls) {
        expect(ball.type).toBe('ball');
        expect(Number.isSafeInteger(ball.seq)).toBe(true);
        expect(ball.matchId).toBe('demo');
        expect(typeof ball.cumulativeRuns).toBe('number');
        expect(typeof ball.timestamp).toBe('string');
      }
      c.ws.close();
    }
  });

  it('12–16. replays missed balls in ascending order before live balls with zero loss or duplicates during concurrent delivery', async () => {
    for (let i = 0; i < 6; i += 1) {
      await sim.stepOnce();
    }

    // Connect requesting replay after seq 2 while concurrently committing balls 7, 8, 9!
    const clientPromise = openClient('matchId=demo&since=2');
    await Promise.all([sim.stepOnce(), sim.stepOnce(), sim.stepOnce()]);
    const client = await clientPromise;

    await waitFor(() => client.balls.length === 7 && client.messages.some((m) => m.type === 'sync'));

    // One more live ball after sync
    await sim.stepOnce();
    await waitFor(() => client.balls.length === 8);

    const seqs = client.balls.map((b) => b.seq);
    expect(seqs).toEqual([3, 4, 5, 6, 7, 8, 9, 10]);
    expect(new Set(seqs).size).toBe(seqs.length);
    client.ws.close();
  });

  it('17–19. recovers missed balls across reconnection, innings transition, and match-cycle rollover', async () => {
    const client1 = await openClient('matchId=demo&since=0');
    await waitFor(() => client1.messages.some((m) => m.type === 'sync'));

    await sim.stepOnce({
      outcome: { runsOffBat: 4, extras: 0, extrasType: 'none' },
    });
    await waitFor(() => client1.balls.length === 1);
    const lastSeen = client1.balls[0].seq; // 1
    client1.ws.close();

    // Finish innings 1 (10 wickets -> seq 2..11), finish chase (target=5, six wins -> seq 12), start cycle 2 (seq 13)
    for (let i = 0; i < 10; i += 1) {
      await sim.stepOnce({
        outcome: { runsOffBat: 0, extras: 0, extrasType: 'none', isWicket: true, wicketType: 'bowled' },
      });
    }
    await sim.stepOnce({
      outcome: { runsOffBat: 6, extras: 0, extrasType: 'none' },
    });
    await sim.stepOnce({
      outcome: { runsOffBat: 4, extras: 0, extrasType: 'none' },
    });

    const client2 = await openClient(`matchId=demo&since=${lastSeen}`);
    await waitFor(() => client2.balls.length === 12);

    expect(client2.balls.map((b) => b.seq)).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
    expect(client2.balls[0].matchCycle).toBe(1);
    expect(client2.balls[0].innings).toBe(1);
    expect(client2.balls[10].innings).toBe(2);
    expect(client2.balls[11].matchCycle).toBe(2);
    client2.ws.close();
  });

  it('20. supports reconnection replay after simulated backend restart', async () => {
    await sim.stepOnce();
    await sim.stepOnce();
    await stopTestServer();

    // Fresh server/hub/simulator against the same MongoDB database
    await startTestServer();
    await sim.stepOnce(); // seq 3

    const client = await openClient('matchId=demo&since=2');
    await waitFor(() => client.balls.length === 1);
    expect(client.balls.map((b) => b.seq)).toEqual([3]);
    client.ws.close();
  });

  it('21. removes disconnected clients from the registry cleanly', async () => {
    const client = await openClient('matchId=demo&since=0');
    await waitFor(() => hub.getMetrics().activeConnections === 1);

    client.ws.close();
    await waitFor(() => hub.getMetrics().activeConnections === 0);
    expect(hub.getMetrics().connectionsPerMatch).toEqual({});
  });

  it('22. terminates stale connections that stop answering pings', async () => {
    await stopTestServer();
    await startTestServer({ heartbeatIntervalMs: 80 });

    const client = await openClient('matchId=demo&since=0', { autoPong: false });
    await waitFor(() => hub.getMetrics().activeConnections === 1);

    await waitFor(
      () => hub.getMetrics().activeConnections === 0 && client.ws.readyState !== WebSocket.OPEN,
      { timeoutMs: 2000 }
    );
    expect(client.ws.readyState).not.toBe(WebSocket.OPEN);
  });

  it('23. disconnects slow clients when replay buffer limit is exceeded', async () => {
    const slowClient = {
      ws: {
        readyState: WebSocket.OPEN,
        bufferedAmount: 2 * 1024 * 1024, // exceeds 1 MB limit
        send: vi.fn(),
        close: vi.fn(),
        terminate: vi.fn(),
      },
      matchId: 'demo',
      since: 0,
      mode: 'live',
      lastQueuedSeq: 0,
      replayBuffer: [],
      closed: false,
    };

    hub.registry.add(slowClient);
    hub.registry.broadcastBall('demo', 1, JSON.stringify({ type: 'ball', seq: 1 }));

    expect(slowClient.ws.close).toHaveBeenCalledWith(1013, expect.any(String));
    expect(hub.getMetrics().slowClientDisconnects).toBe(1);
    expect(hub.getMetrics().activeConnections).toBe(0);
  });

  it('24. handles malformed incoming client JSON safely without crashing', async () => {
    const client = await openClient('matchId=demo&since=0');
    await waitFor(() => client.messages.some((m) => m.type === 'sync'));

    client.ws.send('{ not valid json');
    await waitFor(() => client.messages.some((m) => m.type === 'error'));
    expect(client.ws.readyState).toBe(WebSocket.OPEN);

    // Ping/pong application helper also works cleanly
    client.ws.send(JSON.stringify({ type: 'ping' }));
    await waitFor(() => client.messages.some((m) => m.type === 'pong'));
    client.ws.close();
  });

  it('25. isolates broadcasts strictly by matchId', async () => {
    const otherSim = new MatchSimulator({
      matchId: 'other-match',
      rng: createSeededRng(888),
      eventBus: bus,
      autoLog: false,
    });
    await otherSim.ensureInitialized();

    const demoClient = await openClient('matchId=demo&since=0');
    const otherClient = await openClient('matchId=other-match&since=0');

    await Promise.all([
      waitFor(() => demoClient.messages.some((m) => m.type === 'sync')),
      waitFor(() => otherClient.messages.some((m) => m.type === 'sync')),
    ]);

    await sim.stepOnce();
    await waitFor(() => demoClient.balls.length === 1);
    await new Promise((r) => setTimeout(r, 80));

    expect(demoClient.balls).toHaveLength(1);
    expect(otherClient.balls).toHaveLength(0);

    demoClient.ws.close();
    otherClient.ws.close();
  });

  it('26. closes active WebSocket clients cleanly during graceful server shutdown', async () => {
    const client = await openClient('matchId=demo&since=0');
    await waitFor(() => hub.getMetrics().activeConnections === 1);

    const closedPromise = new Promise((resolve) => {
      client.ws.once('close', (code) => resolve(code));
    });

    await hub.close();
    const code = await closedPromise;
    expect(code).toBe(1001);
    expect(hub.getMetrics().activeConnections).toBe(0);
  });

  it('27. never broadcasts balls when a database write fails', async () => {
    const client = await openClient('matchId=demo&since=0');
    await waitFor(() => client.messages.some((m) => m.type === 'sync'));

    const spy = vi
      .spyOn(Match, 'findOneAndUpdate')
      .mockRejectedValueOnce(new Error('DB write exploded'));

    await expect(sim.stepOnce()).rejects.toThrow(/DB write exploded/);
    spy.mockRestore();

    await new Promise((r) => setTimeout(r, 80));
    expect(client.balls).toHaveLength(0);
    client.ws.close();
  });

  it('28. reconciles committed sequence gaps from MongoDB if an event was skipped', async () => {
    const client = await openClient('matchId=demo&since=0');
    await waitFor(() => client.messages.some((m) => m.type === 'sync'));

    // Commit ball 1 silently (without emitting event), then commit ball 2 normally.
    const quietSim = new MatchSimulator({
      matchId: 'demo',
      rng: createSeededRng(999),
      eventBus: new MatchEventBus(), // isolated bus = simulates missed emission
      autoLog: false,
    });
    await sim.stepOnce(); // seq 1 emitted
    await quietSim.stepOnce(); // seq 2 committed to DB but NOT emitted on main bus!
    await sim.stepOnce(); // seq 3 emitted -> triggers gap reconciliation!

    await waitFor(() => client.balls.length === 3);
    expect(client.balls.map((b) => b.seq)).toEqual([1, 2, 3]);
    client.ws.close();
  });

  it('exposes real-time stats strictly to admins via GET /api/admin/realtime-stats', async () => {
    const unauth = await request(app).get('/api/admin/realtime-stats');
    expect(unauth.status).toBe(401);

    const adminToken = await createAdminToken();
    const res = await request(app)
      .get('/api/admin/realtime-stats')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(typeof res.body.activeConnections).toBe('number');
    expect(typeof res.body.uptimeSeconds).toBe('number');
    expect(res.body.broadcastDurationMs).toHaveProperty('last');
    expect(res.body.broadcastDurationMs).toHaveProperty('average');
  });
});
