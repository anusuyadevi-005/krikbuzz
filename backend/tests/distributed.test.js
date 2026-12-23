import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { getMatchChannel, RedisPubSubService } from '../src/services/redis/pubSubService.js';
import { DistributedLock } from '../src/services/redis/distributedLock.js';
import { PresenceService } from '../src/services/redis/presenceService.js';
import { RedisRateLimiter } from '../src/services/redis/rateLimiter.js';
import { MatchEventBus } from '../src/services/eventBus.js';
import OutboxEvent from '../src/models/OutboxEvent.js';
import Match from '../src/models/Match.js';

/**
 * Lightweight in-memory Redis fake supporting only the commands used by
 * DistributedLock, RedisPubSubService, PresenceService, and RedisRateLimiter
 * for deterministic isolated unit tests (NOT a substitute for live Redis tests).
 */
function createFakeRedis() {
  const kv = new Map();
  const sets = new Map();
  const counters = new Map();
  const subscribers = new Map();
  const sortedSets = new Map();

  const commandClient = {
    async set(key, value, opts = {}) {
      if (opts.NX && kv.has(key)) return null;
      kv.set(key, value);
      return 'OK';
    },
    async get(key) {
      return kv.has(key) ? kv.get(key) : null;
    },
    async del(key) {
      return kv.delete(key) ? 1 : 0;
    },
    async incr(key) {
      const next = (counters.get(key) || 0) + 1;
      counters.set(key, next);
      return next;
    },
    async sAdd(key, member) {
      if (!sets.has(key)) sets.set(key, new Set());
      sets.get(key).add(member);
      return 1;
    },
    async sMembers(key) {
      return sets.has(key) ? Array.from(sets.get(key)) : [];
    },
    async sRem(key, member) {
      return sets.get(key)?.delete(member) ? 1 : 0;
    },
    async eval(script, { keys, arguments: args }) {
      const key = keys[0];
      if (script.includes('PEXPIRE') && script.includes('ZCARD')) {
        // Sliding-window rate limiter Lua emulation
        const now = Number(args[0]);
        const windowMs = Number(args[1]);
        const maxAttempts = Number(args[2]);
        const member = args[3];
        const arr = (sortedSets.get(key) || []).filter((e) => e.score > now - windowMs);
        if (arr.length >= maxAttempts) {
          const oldest = arr[0]?.score ?? now;
          const retryAfter = Math.max(1, windowMs - (now - oldest));
          sortedSets.set(key, arr);
          return [0, 0, retryAfter];
        }
        arr.push({ score: now, member });
        sortedSets.set(key, arr);
        return [1, maxAttempts - arr.length, 0];
      }
      if (script.includes('PEXPIRE')) {
        // Renew lock Lua emulation
        return kv.get(key) === args[0] ? 1 : 0;
      }
      if (script.includes('DEL')) {
        // Release lock Lua emulation
        if (kv.get(key) === args[0]) {
          kv.delete(key);
          return 1;
        }
        return 0;
      }
      return 0;
    },
  };

  const pubClient = {
    async publish(channel, message) {
      const handlers = subscribers.get(channel) || [];
      for (const fn of handlers) fn(message);
      return handlers.length;
    },
  };

  const subClient = {
    isOpen: true,
    async subscribe(channel, handler) {
      if (!subscribers.has(channel)) subscribers.set(channel, []);
      subscribers.get(channel).push(handler);
    },
    async unsubscribe(channel) {
      subscribers.delete(channel);
    },
  };

  let ready = true;
  const manager = {
    enabled: true,
    commandClient,
    pubClient,
    subClient,
    isReady: () => ready,
    setReady: (v) => {
      ready = v;
    },
  };

  return { manager, kv };
}

let mongoServer;

beforeAll(async () => {
  process.env.NODE_ENV = 'test';
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
});

afterAll(async () => {
  await mongoose.disconnect();
  if (mongoServer) await mongoServer.stop();
});

beforeEach(async () => {
  await Promise.all([OutboxEvent.deleteMany({}), Match.deleteMany({})]);
});

describe('Phase 9 — Redis Distributed Primitives (Unit + Isolated MongoDB)', () => {
  it('formats namespaced match-specific Pub/Sub channels', () => {
    expect(getMatchChannel('demo', 'ball:created', 'krikbuzz')).toBe('krikbuzz:match:demo:balls');
    expect(getMatchChannel('demo', 'chat:created', 'testns')).toBe('testns:match:demo:chat');
    expect(getMatchChannel('demo', 'chat:removed', 'testns')).toBe('testns:match:demo:chat');
    expect(getMatchChannel('demo', 'prediction:window', 'prod')).toBe(
      'prod:match:demo:predictions'
    );
    expect(getMatchChannel('demo', 'leaderboard:update', 'prod')).toBe(
      'prod:match:demo:leaderboard'
    );
    expect(getMatchChannel('demo', 'commentary:update', 'prod')).toBe(
      'prod:match:demo:commentary'
    );
    expect(getMatchChannel('demo', 'innings:summary', 'prod')).toBe('prod:match:demo:summary');
  });

  it('fans out events between two instances without publication loops', async () => {
    const fake = createFakeRedis();
    const busA = new MatchEventBus();
    const busB = new MatchEventBus();

    const pubSubA = new RedisPubSubService({
      manager: fake.manager,
      localBus: busA,
      instanceId: 'backend-a',
      namespace: 'testns',
      matchId: 'demo',
    });
    const pubSubB = new RedisPubSubService({
      manager: fake.manager,
      localBus: busB,
      instanceId: 'backend-b',
      namespace: 'testns',
      matchId: 'demo',
    });

    await pubSubA.start();
    await pubSubB.start();

    const receivedA = [];
    const receivedB = [];
    pubSubA.subscribe('ball:created', (p) => receivedA.push(p));
    pubSubB.subscribe('ball:created', (p) => receivedB.push(p));

    pubSubA.publish('ball:created', { matchId: 'demo', ball: { seq: 101 } });
    await new Promise((r) => setTimeout(r, 15));

    // Instance A gets it ONCE locally (origin loop ignored); Instance B gets it ONCE via Redis.
    expect(receivedA).toHaveLength(1);
    expect(receivedB).toHaveLength(1);
    expect(receivedB[0].ball.seq).toBe(101);
    expect(pubSubA.metrics.receivedFromPeers).toBe(0);
    expect(pubSubB.metrics.receivedFromPeers).toBe(1);

    await pubSubA.stop();
    await pubSubB.stop();
  });

  it('enforces single simulator leadership, ownership-checked renew/release, and monotonic fencing tokens', async () => {
    const fake = createFakeRedis();
    const lockA = new DistributedLock({
      manager: fake.manager,
      instanceId: 'backend-a',
      namespace: 'testns',
      matchId: 'demo',
      ttlMs: 8000,
    });
    const lockB = new DistributedLock({
      manager: fake.manager,
      instanceId: 'backend-b',
      namespace: 'testns',
      matchId: 'demo',
      ttlMs: 8000,
    });

    const acqA = await lockA.tryAcquire();
    expect(acqA).toEqual({ acquired: true, fenceToken: 1 });

    // Backend B cannot steal leadership while A holds the lease
    const acqB = await lockB.tryAcquire();
    expect(acqB.acquired).toBe(false);

    // Backend B cannot release A's lock
    const releaseByB = await lockB.release();
    expect(releaseByB).toBe(false);
    expect(await lockA.getCurrentLeader()).toBe('backend-a');

    // A renews cleanly, then releases cleanly
    expect(await lockA.renew()).toBe(true);
    expect(await lockA.release()).toBe(true);

    // Failover: B acquires with strictly higher fencing token (2 > 1)
    const acqBAfter = await lockB.tryAcquire();
    expect(acqBAfter).toEqual({ acquired: true, fenceToken: 2 });
    expect(acqBAfter.fenceToken).toBeGreaterThan(acqA.fenceToken);
  });

  it('enforces distributed sliding-window rate limit (5/10s) and fails closed (503) when Redis drops', async () => {
    const fake = createFakeRedis();
    const limiterA = new RedisRateLimiter({
      manager: fake.manager,
      prefix: 'chat',
      namespace: 'testns',
      maxAttempts: 5,
      windowMs: 10_000,
    });
    const limiterB = new RedisRateLimiter({
      manager: fake.manager,
      prefix: 'chat',
      namespace: 'testns',
      maxAttempts: 5,
      windowMs: 10_000,
    });

    // 3 attempts on A + 2 on B succeed; 6th on B MUST be rejected
    for (let i = 0; i < 3; i += 1) {
      expect((await limiterA.consume('user-1')).allowed).toBe(true);
    }
    for (let i = 0; i < 2; i += 1) {
      expect((await limiterB.consume('user-1')).allowed).toBe(true);
    }

    const sixth = await limiterB.consume('user-1');
    expect(sixth.allowed).toBe(false);
    expect(sixth.retryAfterMs).toBeGreaterThan(0);
    expect(sixth.retryAfterSeconds).toBeGreaterThanOrEqual(1);

    // Redis outage while enabled -> MUST fail closed with 503 (never bypass!)
    fake.manager.setReady(false);
    await expect(limiterA.consume('user-1')).rejects.toMatchObject({
      statusCode: 503,
      code: 'RATE_LIMITER_UNAVAILABLE',
    });
  });

  it('aggregates distributed instance presence and prunes expired heartbeats', async () => {
    const fake = createFakeRedis();
    const pA = new PresenceService({
      manager: fake.manager,
      instanceId: 'backend-a',
      namespace: 'testns',
    });
    const pB = new PresenceService({
      manager: fake.manager,
      instanceId: 'backend-b',
      namespace: 'testns',
    });

    pA._provider = () => ({ localConnections: 25, connectionsPerMatch: { demo: 25 }, isLeader: true });
    pB._provider = () => ({ localConnections: 25, connectionsPerMatch: { demo: 25 }, isLeader: false });

    await pA.beat();
    await pB.beat();

    const summary = await pA.getClusterSummary();
    expect(summary.mode).toBe('redis-distributed');
    expect(summary.activeInstances).toBe(2);
    expect(summary.totalDistributedConnections).toBe(50);
    expect(summary.leaderInstanceId).toBe('backend-a');

    // Simulate expired heartbeat for backend-b
    await fake.manager.commandClient.del('testns:presence:instance:backend-b');
    const afterExpiry = await pA.getClusterSummary();
    expect(afterExpiry.activeInstances).toBe(1);
    expect(afterExpiry.totalDistributedConnections).toBe(25);
  });

  it('persists durable OutboxEvent entries for post-commit reconciliation', async () => {
    const created = await OutboxEvent.create({
      matchId: 'demo',
      eventName: 'ball:created',
      seq: 77,
      payload: { matchId: 'demo', seq: 77 },
      published: false,
    });
    expect(created.published).toBe(false);

    const pending = await OutboxEvent.find({ matchId: 'demo', published: false }).lean();
    expect(pending).toHaveLength(1);
    expect(pending[0].seq).toBe(77);
  });
});

describe('Phase 9 — Simulator Stale-Leader Fencing Protection', () => {
  it('throws STALE_LEADER when stored Match leaderFenceToken exceeds lock token', async () => {
    const { MatchSimulator } = await import('../src/services/matchSimulator.js');
    const emitter = new MatchEventBus();
    const fakeLock = {
      isLeader: true,
      fenceToken: 1,
      tryAcquire: vi.fn().mockResolvedValue({ acquired: true, fenceToken: 1 }),
    };

    const sim = new MatchSimulator({
      matchId: 'demo',
      eventBus: emitter,
      leaderLock: fakeLock,
    });

    await sim.ensureInitialized();
    // Simulate another instance having acquired fencing token 2 and committed
    await Match.updateOne({ matchId: 'demo' }, { $set: { leaderFenceToken: 2 } });

    await expect(sim.stepOnce()).rejects.toMatchObject({
      code: 'STALE_LEADER',
    });
  });
});
