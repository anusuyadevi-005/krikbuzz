import { env } from '../../config/env.js';
import { redisManager } from '../../config/redis.js';
import { SlidingWindowRateLimiter } from '../../middleware/chatRateLimiter.js';

// Atomic Redis Lua sliding-window rate limiter using sorted sets.
// Eliminates cross-instance race conditions across Backend A and Backend B.
const SLIDING_WINDOW_LUA = `
local key = KEYS[1]
local now = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
local max_attempts = tonumber(ARGV[3])
local member = ARGV[4]

redis.call("ZREMRANGEBYSCORE", key, 0, now - window)
local count = redis.call("ZCARD", key)

if count >= max_attempts then
  local oldest = redis.call("ZRANGE", key, 0, 0, "WITHSCORES")
  local retry_after = window
  if oldest[2] then
    retry_after = math.max(1, window - (now - tonumber(oldest[2])))
  end
  redis.call("PEXPIRE", key, window)
  return { 0, 0, retry_after }
end

redis.call("ZADD", key, now, member)
redis.call("PEXPIRE", key, window)
return { 1, max_attempts - count - 1, 0 }
`;

/**
 * Distributed Redis-backed sliding-window rate limiter with safe fail-closed behavior.
 * When `REDIS_ENABLED=true` and Redis is unreachable, returns HTTP 503-signal
 * (`unavailable: true`) rather than silently disabling rate limiting.
 */
export class RedisRateLimiter {
  constructor({
    prefix = 'chat',
    maxAttempts = 5,
    windowMs = 10_000,
    manager = redisManager,
    namespace = env.REDIS_NAMESPACE,
    fallback = null,
  } = {}) {
    this.prefix = prefix;
    this.maxAttempts = maxAttempts;
    this.windowMs = windowMs;
    this.manager = manager;
    this.namespace = namespace;
    this.fallback =
      fallback || new SlidingWindowRateLimiter({ maxAttempts, windowMs });
    this.rejections = 0;
    this.redisHits = 0;
    this.unavailableErrors = 0;
  }

  _key(userId) {
    return `${this.namespace}:ratelimit:${this.prefix}:${userId}`;
  }

  async consume(userId) {
    // Single-instance mode (REDIS_ENABLED=false) uses local atomic sliding window.
    if (!this.manager.enabled) {
      const res = this.fallback.consume(userId);
      if (!res.allowed) this.rejections += 1;
      return res;
    }

    // Distributed mode enabled but Redis dropped -> fail SAFE (do NOT silently bypass limits!).
    if (!this.manager.isReady()) {
      this.unavailableErrors += 1;
      const err = new Error('Rate-limiting service temporarily unavailable. Please retry.');
      err.statusCode = 503;
      err.code = 'RATE_LIMITER_UNAVAILABLE';
      throw err;
    }

    const now = Date.now();
    const member = `${now}-${Math.random().toString(36).slice(2, 10)}`;
    const result = await this.manager.commandClient.eval(SLIDING_WINDOW_LUA, {
      keys: [this._key(userId)],
      arguments: [String(now), String(this.windowMs), String(this.maxAttempts), member],
    });

    this.redisHits += 1;
    const allowed = Number(result[0]) === 1;
    const remaining = Number(result[1]);
    const retryAfterMs = Number(result[2]);

    if (!allowed) {
      this.rejections += 1;
    }

    return {
      allowed,
      remaining,
      retryAfterMs,
      retryAfterSeconds: allowed ? 0 : Math.max(1, Math.ceil(retryAfterMs / 1000)),
    };
  }

  getStats() {
    return {
      mode: this.manager.enabled ? 'redis-lua' : 'local-memory',
      maxAttempts: this.maxAttempts,
      windowMs: this.windowMs,
      rejections: this.rejections,
      redisHits: this.redisHits,
      unavailableErrors: this.unavailableErrors,
    };
  }

  dispose() {
    this.fallback?.dispose();
  }
}

export const SLIDING_WINDOW_LUA_SCRIPT = SLIDING_WINDOW_LUA;
