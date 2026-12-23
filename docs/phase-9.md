# Phase 9 — Scalability and Bonus Features

Phase 9 extends Krikbuzz Live from a single-instance real-time match centre into a **horizontally scalable, Redis-coordinated distributed system** with installable PWA support, offline scorecard viewing, Web Push wicket alerts, voice-powered Ask the Match, and Docker/Nginx containerization.

All mandatory API contracts (`GET /api/health`, `/api/auth/*`, `/api/matches`, `/api/matches/:id/balls?since=seq`, `WS /ws?matchId=demo&since=seq`, predictions, leaderboard, chat, ask, simulate) are preserved unchanged.

## Major Features Added

1. **Redis Integration & Multi-Instance Pub/Sub Broadcasting (G1)**
   - Separate `commandClient`, `pubClient`, and `subClient` in `backend/src/config/redis.js`.
   - Namespaced channels (`<ns>:match:<matchId>:balls|chat|predictions|leaderboard|commentary|summary`) with `originInstanceId` loop prevention.
   - Durable `OutboxEvent` collection + reconciliation timer to recover missed events if Redis drops momentarily.
2. **Distributed Simulator Leadership & Stale-Leader Fencing**
   - `DistributedLock` using `SET NX PX` leases, ownership-checked Lua renew/release scripts, and monotonic Redis `INCR` fencing tokens.
   - `Match.leaderFenceToken` checked in MongoDB before commits (`STALE_LEADER` guard) so paused/stale leaders cannot corrupt state.
3. **Distributed Rate Limiting & Presence**
   - Atomic Redis Lua sorted-set sliding-window limiter (`RedisRateLimiter`) for fan chat (`5/10s`) and AI Q&A.
   - Fails closed with HTTP `503 RATE_LIMITER_UNAVAILABLE` if `REDIS_ENABLED=true` and Redis becomes unreachable.
   - TTL-based instance presence heartbeats (`presenceService.js`) surfaced in `GET /api/admin/realtime-stats` and the Admin Dashboard.
4. **Installable PWA & Offline Scorecard**
   - `vite-plugin-pwa` (`injectManifest`) with custom `frontend/src/sw.js`, original PNG icons, and `frontend/public/offline.html`.
   - Safe caching rules: auth/admin/predictions/chat/ask/notifications/WebSockets are `NetworkOnly`.
   - IndexedDB (`idb`) persists only the public scorecard snapshot (`offlineStore.js`) and labels offline views honestly (`Offline — Last synced ...`).
5. **Wicket Web Push Notifications**
   - `web-push` with VAPID keys (`backend/scripts/generate-vapid-keys.js`).
   - Deliberate opt-in toggle (`WicketAlertsToggle.jsx`), ownership-enforced subscribe/unsubscribe endpoints, idempotent `NotificationJob` unique index, and automatic removal of `404`/`410` expired endpoints.
6. **Voice-Powered Ask the Match**
   - Optional Web Speech API recognition (`en-IN`, `ta-IN`, `hi-IN`) populating an editable transcript before submit, with permission errors, unsupported fallback, unmount cleanup, and external speech-service disclosure.
   - Optional click-to-listen TTS playback (`window.speechSynthesis`, never auto-plays).
7. **Docker, Nginx & Multi-Instance Compose**
   - `backend/Dockerfile` (Node 22 Alpine, non-root `node` user, healthcheck), `frontend/Dockerfile` (multi-stage build → Nginx Alpine), `nginx/nginx.conf` (load-balancing `backend-a:5000` + `backend-b:5001` with `/ws` Upgrade headers and no sticky sessions needed).
   - `docker-compose.yml`, `docker-compose.scale.yml`, and root `.env.example`.

## Documentation Index

- [Redis Architecture](./redis-architecture.md)
- [Scaling to 100,000 Fans](./scaling-100k.md)
- [PWA & Offline Scorecard](./pwa-offline.md)
- [Wicket Push Notifications](./push-notifications.md)
- [Voice-Powered Assistant](./voice-assistant.md)
- [Multi-Instance Test Results](./multi-instance-test-results.md)

## Quick Reference — Running Locally With Redis & Two Backends

```bash
cp .env.example .env
# Edit .env to set a strong JWT_SECRET
docker compose -f docker-compose.yml -f docker-compose.scale.yml up --build
```

Then run the verification script against both instances:

```bash
node backend/scripts/multi-instance-test.js
```

## Interview Walkthrough Q&A

- **Why do we use 3 separate Redis clients?** In Redis, a connection in `SUBSCRIBE` mode cannot run regular commands (`GET`, `SET`, `EVAL`, `PUBLISH`). Keeping `commandClient`, `pubClient`, and `subClient` separate prevents command blocking and protocol errors.
- **Why is a Redis lock alone insufficient for simulator leadership?** If Instance A pauses (GC stall) after its TTL expires and Instance B takes over, A could wake up and commit a ball after B. A monotonic fencing token persisted in MongoDB (`Match.leaderFenceToken`) rejects A's stale commit inside the database boundary.
- **Why aren't sticky sessions required at Nginx?** Every backend instance shares MongoDB (authoritative history/replay) and subscribes to Redis Pub/Sub (live fan-out). A client dropping from Instance A and reconnecting to Instance B with `?since=<lastSeq>` catches up cleanly with zero missing or duplicate deliveries.
