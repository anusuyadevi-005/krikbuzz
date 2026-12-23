import { env } from '../../config/env.js';
import { redisManager } from '../../config/redis.js';

/**
 * Tracks active backend instances and their local WebSocket connection counts
 * using Redis TTL keys (expired instances are removed automatically).
 * Explicitly distinguishes WebSocket connections from unique authenticated users.
 */
export class PresenceService {
  constructor({
    manager = redisManager,
    instanceId = env.INSTANCE_ID,
    namespace = env.REDIS_NAMESPACE,
    ttlSeconds = 15,
    heartbeatMs = 5000,
  } = {}) {
    this.manager = manager;
    this.instanceId = instanceId;
    this.namespace = namespace;
    this.ttlSeconds = ttlSeconds;
    this.heartbeatMs = heartbeatMs;
    this._timer = null;
    this._provider = () => ({ localConnections: 0, connectionsPerMatch: {}, isLeader: false });
  }

  _instanceKey(id = this.instanceId) {
    return `${this.namespace}:presence:instance:${id}`;
  }

  _registryKey() {
    return `${this.namespace}:presence:instances`;
  }

  start(statsProvider) {
    this._provider = statsProvider;
    this.beat().catch(() => {});
    if (this._timer) return;
    this._timer = setInterval(() => {
      this.beat().catch(() => {});
    }, this.heartbeatMs);
    if (typeof this._timer.unref === 'function') {
      this._timer.unref();
    }
  }

  async beat() {
    if (!this.manager.isReady()) return;
    const stats = this._provider();
    const record = JSON.stringify({
      instanceId: this.instanceId,
      localConnections: stats.localConnections ?? 0,
      connectionsPerMatch: stats.connectionsPerMatch ?? {},
      isLeader: Boolean(stats.isLeader),
      healthy: true,
      lastHeartbeat: new Date().toISOString(),
    });

    const client = this.manager.commandClient;
    await client.set(this._instanceKey(), record, { EX: this.ttlSeconds });
    await client.sAdd(this._registryKey(), this.instanceId);
  }

  async getClusterSummary() {
    const local = this._provider();
    if (!this.manager.isReady()) {
      return {
        mode: 'single-instance',
        instanceId: this.instanceId,
        activeInstances: 1,
        totalDistributedConnections: local.localConnections ?? 0,
        leaderInstanceId: local.isLeader ? this.instanceId : null,
        instances: [
          {
            instanceId: this.instanceId,
            localConnections: local.localConnections ?? 0,
            connectionsPerMatch: local.connectionsPerMatch ?? {},
            isLeader: Boolean(local.isLeader),
            healthy: true,
            lastHeartbeat: new Date().toISOString(),
          },
        ],
      };
    }

    const client = this.manager.commandClient;
    const ids = await client.sMembers(this._registryKey());
    const instances = [];
    let totalConnections = 0;
    let leaderInstanceId = null;

    for (const id of ids) {
      const raw = await client.get(this._instanceKey(id));
      if (!raw) {
        await client.sRem(this._registryKey(), id).catch(() => {});
        continue;
      }
      try {
        const parsed = JSON.parse(raw);
        instances.push(parsed);
        totalConnections += parsed.localConnections ?? 0;
        if (parsed.isLeader) leaderInstanceId = parsed.instanceId;
      } catch {
        // ignore corrupted entry
      }
    }

    return {
      mode: 'redis-distributed',
      instanceId: this.instanceId,
      activeInstances: instances.length,
      totalDistributedConnections: totalConnections,
      leaderInstanceId,
      instances,
    };
  }

  async stop() {
    if (this._timer) {
      clearInterval(this._timer);
      this._timer = null;
    }
    if (this.manager.isReady()) {
      await this.manager.commandClient.del(this._instanceKey()).catch(() => {});
      await this.manager.commandClient.sRem(this._registryKey(), this.instanceId).catch(() => {});
    }
  }
}

export const presenceService = new PresenceService();
