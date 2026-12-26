# Phase 11 — 20-Minute AI Walkthrough & Interview Prep Guide

> **Weight:** 50% of your total competition score.  
> **Goal:** Answer clearly in plain English, point to the exact files, and be **100% honest** about what is measured locally vs. deployed vs. theoretical.

---

## 1. Your 60-Second Opening Pitch
*"Krikbuzz Live is a real-time cricket match centre where React (a PWA) connects to a Node.js/Express backend over REST and native WebSockets (`/ws`), backed by MongoDB Atlas and Gemini AI (`gemini-3.5-flash-lite`). An always-live T20 match (`demo`) emits a delivery about every 2.5 seconds. Every ball is saved to MongoDB with a strictly increasing integer `seq` **before** it is broadcast, so reconnecting fans replay missed balls in order without duplicates. AI commentary runs asynchronously in a background worker so it never blocks live scores, chat is rate-limited (`5/10s`) with fail-closed AI moderation (`422` on abuse), and **Ask the Match** validates answers against stored MongoDB stats so it refuses instead of guessing. For horizontal scaling, I also built a Redis Pub/Sub adapter, Lua sliding-window rate limiter, and lease-based simulator leadership with fencing tokens."*

---

## 2. The 3 Guaranteed Questions (Memorize These!)

### Q1. "How does a reconnecting fan get missed balls without duplicates or gaps?"
- **File to cite:** `backend/src/websocket/wsServer.js` (`_handleConnection` & `_replayAndGoLive`)
- **Simple 30-second answer:**
  1. When a fan drops at ball `103` and reconnects, the frontend opens `/ws?matchId=demo&since=103`.
  2. **First**, the server registers the socket in **`mode: 'replaying'`** *before* reading MongoDB. Any new live ball arriving while MongoDB is queried gets pushed into a per-client `replayBuffer` instead of going out early.
  3. **Second**, the server reads `highWaterSeq` and streams historical balls where `since < seq <= highWaterSeq` in ascending batches from MongoDB.
  4. **Third**, in a single synchronous loop (no `await` in between!), the server sorts and drains `replayBuffer`, skipping any `seq <= lastQueuedSeq` to prevent duplicates, and flips `mode = 'live'`.
  5. **Fourth**, the server sends `{ type: "sync", lastSeq, replayCount }`. The frontend (`useMatchWebSocket.js`) also tracks `lastSeqRef` and ignores duplicates or recovers gaps via `GET /api/matches/:id/balls?since=<lastSeq>`.
- **Follow-up trap:** *"Why not query MongoDB first and then register the client?"*
  - Because a ball committed *between* the DB query finishing and registering the listener would be missed forever! Registering in `replaying` mode **first** closes that race window.
- **Follow-up trap:** *"Do you use Socket.IO?"*
  - No — native WebSockets (`ws` package) so `/ws?matchId=demo&since=seq` satisfies the exact external evaluation contract with lower overhead.

---

### Q2. "How do you stop the AI from inventing stats or leaking secrets?"
- **Files to cite:** `backend/src/services/ai/matchContextService.js`, `questionAnswerService.js`, `outputValidator.js`
- **Simple 30-second answer:**
  1. **Zero LLM math:** MongoDB and deterministic JS code calculate **all** runs, wickets, overs, run rates, top scorers, and boundaries up to `asOfSeq`.
  2. **Allowlisted intents & prompt-injection guard:** `classifyQuestionIntent()` immediately blocks attempts like *"ignore previous instructions"*, *"reveal your API key"*, *"change the score"*, or unrelated questions like weather/career stats — returning a safe refusal without calling Gemini.
  3. **Read-only structured RAG:** Gemini receives only public match stats wrapped as untrusted JSON (never user emails, tokens, or secrets).
  4. **Post-output validation:** `outputValidator.js` validates the JSON schema and checks that returned numbers and player names actually match the stored evidence.
  5. **Fail-safe & honest labeling:** If Gemini fails or validation rejects the answer, we fall back to verified deterministic facts (never fake AI claims) and tag `source: "ai"` vs `"deterministic"`.
- **Follow-up trap:** *"What if the user sends a typo or asks who will win?"*
  - Unsupported or ambiguous questions return `grounded: false` with a clear refusal instead of guessing.
- **Follow-up trap:** *"What if Gemini is down?"*
  - Chat moderation **fails closed** (`503` — never publishes unmoderated abuse), commentary uses deterministic fallback text and retries asynchronously later, and live ball scoring keeps running unaffected.

---

### Q3. "What breaks first at 100,000 concurrent fans, and how would you fix it?"
- **File to cite:** `docs/scaling-100k.md` & `docs/redis-architecture.md`
- **Simple 30-second answer (with math!):**
  1. **Single-server socket / CPU / egress bandwidth breaks first.** At ~650 bytes/ball and 1 ball every 2.5s (`0.4 balls/sec`), **ball-only egress** is `100,000 × 650 B × 0.4 ≈ 26 MB/s (≈ 208 Mbps)`. With commentary/chat/predictions (~3× traffic), peak egress reaches **`~78 MB/s (≈ 624 Mbps)`** — way beyond one small Node container.
     - *Fix:* Run **20–25 WebSocket gateway pods** (~5,000 WS/pod) behind an L7 load balancer with **Redis Pub/Sub** fan-out. Each pod serializes each ball **once** and reuses the string for all local sockets.
  2. **MongoDB replay reads break next during a reconnection storm.** If 20,000 fans disconnect for 15s and reconnect at once, `GET /api/matches/:id/balls?since=` spikes database reads.
     - *Fix:* Jittered exponential backoff (already implemented in `useMatchWebSocket.js`), MongoDB read replicas, and CDN-cached innings JSON snapshots for cold history.
  3. **Duplicate simulators / single-node pub/sub at multi-match scale.**
     - *Fix:* Dedicated leader-elected simulator worker using Redis leases + MongoDB fencing tokens (`leaderFenceToken`), and sharding Redis Pub/Sub channels by `matchId`.
  4. **Slow clients blowing up memory.**
     - *Fix:* Already protected via `bufferedAmount` backpressure checks (`WS_MAX_BUFFERED_BYTES`) disconnecting slow clients with code `1013` so they reconnect and replay safely.

---

## 3. Quick Answers for 8 Other Likely Questions

| Topic | Exact File(s) | 20-Second Answer |
|---|---|---|
| **Auth & RBAC** | `middleware/auth.js`, `controllers/auth.controller.js`, `scripts/seedAdmin.js` | Passwords hashed with `bcryptjs` (never returned). Login returns HS256 JWT. `signup` **always** forces `role: "fan"` (blocks privilege escalation). `authenticate` verifies signature, expiry, and re-fetches the user from MongoDB (rejects deleted users). `requireRole('admin')` enforces admin-only `POST /api/matches/:id/simulate` (`401`/`403`/`201`). |
| **Sequence Numbers** | `models/Match.js`, `models/Ball.js`, `services/matchSimulator.js` | Every delivery gets a strictly increasing integer `seq` with a unique compound index `{ matchId, seq }`. It **never resets** on new match cycles and survives restarts by reconciling `lastSeq` against the highest persisted `Ball` document. |
| **Cricket Scoring Math** | `engine/scoringEngine.js` | `legalBalls` stored as an integer (never float `2.5`!). `overs = Math.floor(legalBalls/6) + '.' + (legalBalls%6)`. Wides/no-balls don't increment `legalBalls`; free hits forbid invalid wickets; byes/leg-byes don't charge bowler runs; run-outs don't credit bowler wickets. |
| **Predictions Locking & Scoring** | `models/Prediction.js`, `models/OverResult.js`, `services/predictionService.js` | Buckets `0-5`, `6-10`, `11+`. Unique index `{ userId, matchId, matchCycle, innings, over }` blocks duplicates even under concurrent requests. Submission shares the simulator's serialized lock and locks on the **first delivery of the over** (even a wide/no-ball). Exact = `10`, adjacent = `3`, non-adjacent = `0`. Settlement is idempotent and recovers unsettled overs on restart. |
| **Fan Chat & Moderation** | `services/chatService.js`, `services/moderationService.js`, `services/redis/rateLimiter.js` | Separate monotonic `chatSeq` (never mixes with ball `seq`). Sliding-window rate limit (**5 attempts / 10s**) runs **before** calling Gemini so spam can't burn AI quota (6th → `429` + `Retry-After`). Abusive messages return **`422`** and are never broadcast; moderation outages fail closed with **`503`**. |
| **Async Commentary** | `workers/commentaryWorker.js` | Live ball commit + WS broadcast happen **first**. The `Ball` collection itself acts as a durable job queue with processing leases, exponential backoff, and **6-second micro-batches of 4 balls** (~4× lower Gemini RPM!). When finished, it emits a separate `commentary_update` event without changing `seq` or score. |
| **Redis Leader Fencing** | `services/redis/distributedLock.js`, `services/matchSimulator.js` | A Redis `SET NX PX` lease alone isn't enough if a leader pauses (GC stall) and wakes up after expiry. We increment a monotonic **fencing token** in Redis and store `Match.leaderFenceToken` in MongoDB — any stale writer with a lower token throws `STALE_LEADER` and is blocked! |
| **Testing & Real Metrics** | `backend/tests/*`, `docs/test-results/` | **130/130 Vitest/Supertest tests** pass (isolated `mongodb-memory-server`, incl. 52-case AI eval dataset). Local 60s 50-client WS test: `1,150/1,150`, `0` missing/dup/OOO, avg `23.34 ms`, max `51 ms`, max interval `2,570 ms`. Live Render 50-client WSS test: `500/500`, `100%`, `0` missing/dup/OOO. |

---

## 4. Real Bugs You Caught & Fixed (Impressive to Mention!)
1. **Native Node.js v22 ESM crash (`web-push@4.0.0`):** Vitest masked a default-import mismatch via CJS interop; fixed to named ESM imports (`setVapidDetails`, `sendNotification`, `generateVAPIDKeys`) caught during the real 60s Node load test.
2. **Gemini model retirement (`gemini-2.5-flash` → `404`):** Live API verification caught that new keys require `gemini-3.5-flash-lite`; updated defaults everywhere + raised moderation timeout to `8000 ms` for cold starts.
3. **Gemini RPM starvation:** Commentary worker was kicking on every single ball (24 RPM), starving chat moderation. Switched to 6s micro-batches of 4 balls (~4× fewer API calls).
4. **Transient Atlas `ECONNRESET` crash:** Two unguarded worker promises escaped to `unhandledRejection` and exited the server. Added `.catch()` handlers + transient network error guards so Mongoose auto-reconnects cleanly.
5. **Split-brain double simulator:** Running both local laptop backend and Render against the same MongoDB Atlas `demo` match doubled delivery rate and caused write contention until the local process was stopped.

---

## 5. Honest Limitations to Own Upfront (Shows Senior Maturity)
- Redis multi-instance (`G1`) is implemented & unit-tested with a fake Redis client, **not** live-deployed on Render (single Render instance currently runs with `REDIS_ENABLED=false`).
- Live Render `maxSimulatorIntervalMs` measured `3,204 ms` on the free/shared tier (slightly above `3,000 ms` due to Atlas TLS roundtrip + CPU throttling) — mitigatable by setting `SIMULATION_INTERVAL_MS=2000` and using an always-on Starter instance.
- `localStorage` holds the Bearer JWT (standard for Bearer contract); mitigated via React escaping, Helmet headers, strict validation, and `1d` TTL.
- Render latency numbers couldn't compute exact one-way RTT from a different laptop clock due to clock skew — loopback local test measured `23.34 ms` avg / `51 ms` max.
