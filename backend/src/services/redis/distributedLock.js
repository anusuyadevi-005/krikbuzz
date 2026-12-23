import { env } from '../../config/env.js';
import { redisManager } from '../../config/redis.js';

// Atomic ownership-checked Lua scripts (prevent releasing or renewing another instance's lock).
const RENEW_LOCK_LUA = `
if redis.call("GET", KEYS[1]) == ARGV[1] then
  return redis.call("PEXPIRE", KEYS[1], ARGV[2])
else
  return 0
end
`;

const RELEASE_LOCK_LUA = `
if redis.call("GET", KEYS[1]) == ARGV[1] then
  return redis.call("DEL", KEYS[1])
else
  return 0
end
`;

/**
 * Distributed lease lock with monotonic fencing tokens to prevent split-brain writes.
 * Key pattern: `<namespace>:simulator:<matchId>:leader`
 */
export class DistributedLock {
  constructor({
    manager = redisManager,
    matchId = env.DEMO_MATCH_ID,
    instanceId = env.INSTANCE_ID,
    namespace = env.REDIS_NAMESPACE,
    ttlMs = env.SIMULATOR_LEASE_TTL_MS,
    renewIntervalMs = env.SIMULATOR_LEASE_RENEW_MS,
  } = {}) {
    this.manager = manager;
    this.matchId = matchId;
    this.instanceId = instanceId;
    this.lockKey = `${namespace}:simulator:${matchId}:leader`;
    this.fenceKey = `${namespace}:simulator:${matchId}:fence`;
    this.ttlMs = ttlMs;
    this.renewIntervalMs = renewIntervalMs;

    this.isLeader = false;
    this.fenceToken = 0;
    this.leadershipChanges = 0;
    this._renewTimer = null;
  }

  async tryAcquire() {
    if (!this.manager.isReady()) {
      return { acquired: false, fenceToken: this.fenceToken };
    }

    const client = this.manager.commandClient;
    const res = await client.set(this.lockKey, this.instanceId, {
      NX: true,
      PX: this.ttlMs,
    });

    if (res === 'OK') {
      const token = await client.incr(this.fenceKey);
      const wasLeader = this.isLeader;
      this.isLeader = true;
      this.fenceToken = Number(token);
      if (!wasLeader) {
        this.leadershipChanges += 1;
        console.log(
          `[Leader] Instance ${this.instanceId} acquired leadership for "${this.matchId}" (fence=${this.fenceToken}).`
        );
      }
      return { acquired: true, fenceToken: this.fenceToken };
    }

    // Already held — check if WE are the holder.
    const currentOwner = await client.get(this.lockKey);
    if (currentOwner === this.instanceId) {
      await this.renew();
      return { acquired: this.isLeader, fenceToken: this.fenceToken };
    }

    if (this.isLeader) {
      this.isLeader = false;
      this.leadershipChanges += 1;
      console.warn(`[Leader] Instance ${this.instanceId} lost leadership for "${this.matchId}".`);
    }
    return { acquired: false, fenceToken: 0 };
  }

  async renew() {
    if (!this.manager.isReady() || !this.isLeader) return false;
    try {
      const result = await this.manager.commandClient.eval(RENEW_LOCK_LUA, {
        keys: [this.lockKey],
        arguments: [this.instanceId, String(this.ttlMs)],
      });
      const ok = Number(result) === 1;
      if (!ok) {
        this.isLeader = false;
        this.leadershipChanges += 1;
      }
      return ok;
    } catch {
      this.isLeader = false;
      return false;
    }
  }

  async getCurrentLeader() {
    if (!this.manager.isReady()) return this.isLeader ? this.instanceId : null;
    try {
      return await this.manager.commandClient.get(this.lockKey);
    } catch {
      return null;
    }
  }

  startRenewal(onStatusChange) {
    if (this._renewTimer) return;
    this._renewTimer = setInterval(async () => {
      const prev = this.isLeader;
      if (this.isLeader) {
        await this.renew();
      } else {
        await this.tryAcquire();
      }
      if (prev !== this.isLeader && onStatusChange) {
        onStatusChange(this.isLeader, this.fenceToken);
      }
    }, this.renewIntervalMs);

    if (typeof this._renewTimer.unref === 'function') {
      this._renewTimer.unref();
    }
  }

  async release() {
    if (this._renewTimer) {
      clearInterval(this._renewTimer);
      this._renewTimer = null;
    }
    if (!this.manager.isReady() || !this.isLeader) {
      this.isLeader = false;
      return false;
    }
    try {
      const res = await this.manager.commandClient.eval(RELEASE_LOCK_LUA, {
        keys: [this.lockKey],
        arguments: [this.instanceId],
      });
      this.isLeader = false;
      return Number(res) === 1;
    } catch {
      this.isLeader = false;
      return false;
    }
  }
}
