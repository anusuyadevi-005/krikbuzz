import { env } from '../../config/env.js';
import { redisManager } from '../../config/redis.js';
import { eventBus as defaultEventBus } from '../eventBus.js';

const EVENT_CHANNEL_SUFFIX = {
  'ball:created': 'balls',
  'chat:created': 'chat',
  'chat:removed': 'chat',
  'prediction:window': 'predictions',
  'over:result': 'predictions',
  'leaderboard:update': 'leaderboard',
  'commentary:update': 'commentary',
  'innings:summary': 'summary',
  'over:completed': 'balls',
  'innings:completed': 'balls',
  'match:completed': 'balls',
  'cycle:started': 'balls',
};

export function getMatchChannel(matchId, eventName, namespace = env.REDIS_NAMESPACE) {
  const suffix = EVENT_CHANNEL_SUFFIX[eventName] || 'events';
  return `${namespace}:match:${matchId}:${suffix}`;
}

/**
 * Redis Pub/Sub broadcasting adapter implementing the exact same `{ subscribe, publish }`
 * interface as `createLocalBroadcaster`.
 *
 * Guarantees:
 * - Emits locally immediately (zero extra hop for local subscribers).
 * - Publishes to Redis tagged with `originInstanceId` so peers fan out to THEIR clients.
 * - Ignores messages whose `originInstanceId === instanceId` to prevent broadcast loops.
 * - Isolates channels by configurable `REDIS_NAMESPACE` and `matchId`.
 */
export class RedisPubSubService {
  constructor({
    manager = redisManager,
    localBus = defaultEventBus,
    instanceId = env.INSTANCE_ID,
    namespace = env.REDIS_NAMESPACE,
    matchId = env.DEMO_MATCH_ID,
  } = {}) {
    this.manager = manager;
    this.localBus = localBus;
    this.instanceId = instanceId;
    this.namespace = namespace;
    this.matchId = matchId;
    this._subscribed = false;
    this._channels = [];
    this.metrics = {
      published: 0,
      receivedFromPeers: 0,
      publishErrors: 0,
    };
  }

  async start() {
    if (this._subscribed || !this.manager.isReady()) return false;

    const suffixes = ['balls', 'chat', 'predictions', 'leaderboard', 'commentary', 'summary'];
    this._channels = suffixes.map((suffix) => `${this.namespace}:match:${this.matchId}:${suffix}`);

    for (const channel of this._channels) {
      await this.manager.subClient.subscribe(channel, (rawMessage) => {
        this._handleIncoming(rawMessage);
      });
    }

    this._subscribed = true;
    return true;
  }

  _handleIncoming(rawMessage) {
    let envelope;
    try {
      envelope = JSON.parse(rawMessage);
    } catch {
      return;
    }

    if (!envelope || typeof envelope.eventName !== 'string') return;
    // Prevent publication/broadcast loops back onto the originating instance!
    if (envelope.originInstanceId === this.instanceId) return;

    this.metrics.receivedFromPeers += 1;
    this.localBus.safeEmit(envelope.eventName, envelope.payload);
  }

  subscribe(eventName, handler) {
    this.localBus.on(eventName, handler);
    return () => this.localBus.off(eventName, handler);
  }

  publish(eventName, payload) {
    // 1. Local immediate emission (sub-millisecond).
    this.localBus.safeEmit(eventName, payload);

    // 2. Cross-instance fan-out via Redis Pub/Sub when ready.
    if (!this.manager.isReady()) return;

    const matchId = payload?.matchId || this.matchId;
    const channel = getMatchChannel(matchId, eventName, this.namespace);
    const envelope = JSON.stringify({
      originInstanceId: this.instanceId,
      eventName,
      payload,
      publishedAt: Date.now(),
    });

    this.manager.pubClient
      .publish(channel, envelope)
      .then(() => {
        this.metrics.published += 1;
      })
      .catch(() => {
        this.metrics.publishErrors += 1;
      });
  }

  async stop() {
    if (!this._subscribed || !this.manager.subClient?.isOpen) {
      this._subscribed = false;
      return;
    }
    try {
      for (const channel of this._channels) {
        await this.manager.subClient.unsubscribe(channel);
      }
    } catch {
      // ignore during shutdown
    }
    this._subscribed = false;
  }

  getMetrics() {
    return {
      subscribed: this._subscribed,
      channels: this._channels,
      ...this.metrics,
    };
  }
}

export const redisPubSubService = new RedisPubSubService();
