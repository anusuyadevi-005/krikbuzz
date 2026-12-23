# Redis Architecture

MongoDB remains the **sole authoritative source of truth** for users, matches, balls, sequence numbers, predictions, chat messages, moderation audits, commentary, summaries, push subscriptions, and outbox events. Redis provides **ephemeral coordination, pub/sub fan-out, atomic rate limiting, and TTL-based presence**.

## Connections

`backend/src/config/redis.js` maintains three dedicated Redis clients:

| Client | Purpose |
|---|---|
| `commandClient` | Leases (`SET NX PX`), Lua scripts (renew/release/rate limit), fencing counter (`INCR`), presence (`SET EX`/`SMEMBERS`). |
| `pubClient` | Publishing committed event envelopes to match channels. |
| `subClient` | Subscribing to match channels for peer fan-out. |

TLS (`rediss://`) and authenticated URLs are supported through `REDIS_URL`. When `REDIS_ENABLED=false` (e.g., default single-instance dev or `NODE_ENV=test`), the backend runs cleanly without requiring Redis.

## Channel Naming & Loop Prevention

All channels are prefixed with `REDIS_NAMESPACE` (default `krikbuzz`) to isolate environments:

```text
<namespace>:match:<matchId>:balls
<namespace>:match:<matchId>:chat
<namespace>:match:<matchId>:predictions
<namespace>:match:<matchId>:leaderboard
<namespace>:match:<matchId>:commentary
<namespace>:match:<matchId>:summary
```

Every published envelope includes `originInstanceId`. When `subClient` receives a message whose `originInstanceId` equals its own `INSTANCE_ID`, it ignores the message because it already emitted locally before publishing.

## Reliability vs. Ephemeral Pub/Sub

Redis Pub/Sub is **at-most-once** and does not buffer history for disconnected subscribers. Krikbuzz Live handles this with three layers:

1. **Commit First:** Ball and state updates always commit to MongoDB before local emit or Redis publish.
2. **Durable Outbox:** `OutboxEvent` records committed events (7-day TTL) and a periodic reconciliation job replays unpublished entries if Redis disconnects momentarily.
3. **MongoDB Sequence Replay:** Reconnecting WebSocket clients pass `?since=<lastSeq>`, triggering race-safe replay from the indexed `Ball` collection.

## Distributed Simulator Leadership & Fencing

- Lock key: `<namespace>:simulator:<matchId>:leader` (`SET key instanceId NX PX ttlMs`)
- Fence key: `<namespace>:simulator:<matchId>:fence` (monotonic `INCR`)
- Renewal & release run atomic ownership-checked Lua scripts (`GET == instanceId`).
- Before committing, `MatchSimulator` verifies the stored `Match.leaderFenceToken` is not greater than the instance's held token, throwing `STALE_LEADER` if a newer leader has already committed.

## Atomic Sliding-Window Rate Limiting

Key pattern: `<namespace>:ratelimit:<prefix>:<userId>` (sorted set, millisecond timestamps).

The Lua script (`backend/src/services/redis/rateLimiter.js`) atomically:
1. Removes entries older than `now - windowMs` (`ZREMRANGEBYSCORE`).
2. Checks `ZCARD` against `maxAttempts`.
3. Rejects with exact `retryAfterMs` if full, or inserts the attempt (`ZADD`) and refreshes TTL (`PEXPIRE`).

**Fail-Closed Policy:** When `REDIS_ENABLED=true` and Redis becomes unreachable, `RedisRateLimiter` throws `503 RATE_LIMITER_UNAVAILABLE` rather than silently bypassing chat or AI limits.

## Presence Tracking

- Per-instance key: `<namespace>:presence:instance:<instanceId>` with 15s TTL refreshed every 5s.
- Registry set: `<namespace>:presence:instances`. Expired instances are pruned lazily during `getClusterSummary()`.
- Tracks **WebSocket connection count**, explicitly distinguished from unique authenticated users.
