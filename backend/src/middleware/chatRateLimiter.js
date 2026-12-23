/**
 * Atomic single-instance sliding-window rate limiter keyed by authenticated user ID.
 * Default: maximum 5 chat submission attempts in any rolling 10-second window.
 *
 * Scalability note:
 * An in-process limiter does not share state across backend restarts or multiple
 * server instances. In a future horizontal-scaling phase, swap this implementation
 * with a Redis sorted-set (`ZREMRANGEBYSCORE` / `ZCARD` / `ZADD`) adapter implementing
 * the same `{ consume(key), getStats(), dispose() }` interface.
 */
export class SlidingWindowRateLimiter {
  constructor({
    maxAttempts = 5,
    windowMs = 10_000,
    now = () => Date.now(),
    cleanupIntervalMs = 60_000,
  } = {}) {
    this.maxAttempts = maxAttempts;
    this.windowMs = windowMs;
    this.now = now;
    this.entries = new Map(); // Map<string, number[]>
    this.rejections = 0;

    if (cleanupIntervalMs > 0) {
      this._cleanupTimer = setInterval(() => this.prune(), cleanupIntervalMs);
      if (typeof this._cleanupTimer.unref === 'function') {
        this._cleanupTimer.unref();
      }
    } else {
      this._cleanupTimer = null;
    }
  }

  /**
   * Synchronously (atomically in Node's single-threaded event loop) checks and
   * records an attempt for `key`.
   */
  consume(key) {
    const current = this.now();
    const cutoff = current - this.windowMs;
    const prev = this.entries.get(key) || [];
    const active = prev.filter((ts) => ts > cutoff);

    if (active.length >= this.maxAttempts) {
      this.entries.set(key, active);
      this.rejections += 1;
      const oldest = active[0];
      const retryAfterMs = Math.max(1, this.windowMs - (current - oldest));
      return {
        allowed: false,
        remaining: 0,
        retryAfterMs,
        retryAfterSeconds: Math.max(1, Math.ceil(retryAfterMs / 1000)),
      };
    }

    active.push(current);
    this.entries.set(key, active);
    return {
      allowed: true,
      remaining: Math.max(0, this.maxAttempts - active.length),
      retryAfterMs: 0,
      retryAfterSeconds: 0,
    };
  }

  prune() {
    const cutoff = this.now() - this.windowMs;
    for (const [key, timestamps] of this.entries.entries()) {
      const active = timestamps.filter((ts) => ts > cutoff);
      if (active.length === 0) {
        this.entries.delete(key);
      } else {
        this.entries.set(key, active);
      }
    }
  }

  reset() {
    this.entries.clear();
    this.rejections = 0;
  }

  getStats() {
    return {
      maxAttempts: this.maxAttempts,
      windowMs: this.windowMs,
      trackedUsers: this.entries.size,
      rejections: this.rejections,
    };
  }

  dispose() {
    if (this._cleanupTimer) {
      clearInterval(this._cleanupTimer);
      this._cleanupTimer = null;
    }
  }
}

export const defaultChatRateLimiter = new SlidingWindowRateLimiter({
  maxAttempts: 5,
  windowMs: 10_000,
});
