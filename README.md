# Krikbuzz Live — Real-Time AI-Powered Cricket Match Centre

> **Status:** Phase 9 Complete (Scalability & Bonus Features) — Redis Pub/Sub multi-instance broadcasting (G1), distributed simulator leadership with fencing tokens, atomic Redis Lua rate limiting, TTL-based cluster presence, installable PWA + IndexedDB offline scorecard, opt-in Web Push wicket alerts, voice-powered Ask the Match, and Docker/Nginx containerization are implemented. Note: live multi-instance Docker/Redis, live Gemini, live MongoDB Atlas, and live VAPID browser push delivery require external configuration and are clearly documented as unverified locally.

Krikbuzz Live is a scalable, mobile-first cricket match centre being built in disciplined phases for automated API evaluation, a 50-client native WebSocket load test, live deployment, and a 20-minute technical walkthrough.

---

## Technology Stack

| Layer | Technology | Status |
| --- | --- | --- |
| Frontend | React 19, Vite 6, JavaScript, Tailwind CSS v4, React Router v7, Lucide React | Active |
| Backend | Node.js, Express 4, Helmet, CORS, dotenv | Active |
| Auth & Security | JWT (`jsonwebtoken`), `bcryptjs`, `zod` v4, `express-rate-limit` | Active (Phase 2) |
| Database | MongoDB + Mongoose (`users`, `matches`, `balls`, `innings_stats`) | Active (Phase 3) |
| Match Engine | Pure JS scoring engine + serialized `MatchSimulator` + safe `eventBus` | Active (Phase 3) |
| Real-time | Native WebSocket (`ws`) — **not Socket.IO** | **Active (Phase 4)** |
| Predictions / Leaderboard | Next-over predictions (0-5 / 6-10 / 11+), auto-settlement & live standings | **Active (Phase 5)** |
| Chat & AI | Moderated fan chat, async AI commentary, grounded Q&A & innings summaries (`@google/genai`) | **Active (Phase 7)** |
| Scaling & Bonus | Redis Pub/Sub + Lua limiter + leader lock, PWA/IndexedDB, Web Push, Web Speech API, Docker/Nginx | **Active (Phase 9)** |
| Testing | Vitest + Supertest + `mongodb-memory-server` | Active |

---

## Environment Configuration

Copy `backend/.env.example` → `backend/.env` (never commit `.env`):

```env
PORT=5000
NODE_ENV=development
MONGODB_URI=mongodb+srv://<user>:<password>@<cluster>.mongodb.net/krikbuzz-live?retryWrites=true&w=majority
JWT_SECRET=<random-hex-secret-32+-chars>
JWT_EXPIRES_IN=1d
CLIENT_URL=http://localhost:5173
GEMINI_API_KEY=
GEMINI_MODEL=gemini-2.5-flash
AI_MODERATION_ENABLED=true
AI_MODERATION_TIMEOUT_MS=5000
AI_COMMENTARY_ENABLED=true
AI_QA_ENABLED=true
AI_SUMMARY_ENABLED=true
AI_COMMENTARY_CONCURRENCY=2
AI_COMMENTARY_BATCH_SIZE=4
AI_REQUEST_TIMEOUT_MS=10000
AI_MAX_RETRIES=3
AI_QA_RATE_LIMIT=5
AI_QA_RATE_WINDOW_MS=60000
REDIS_URL=
ADMIN_NAME=Match Admin
ADMIN_EMAIL=admin@example.com
ADMIN_PASSWORD=<strong-password-min-8-chars>
DEMO_MATCH_ID=demo
SIMULATOR_ENABLED=true
SIMULATION_INTERVAL_MS=2500
WS_HEARTBEAT_INTERVAL_MS=30000
WS_MAX_BUFFERED_BYTES=1048576
WS_MAX_PAYLOAD_BYTES=16384
WS_REPLAY_BATCH_SIZE=500
```

> Automatic simulator startup is disabled automatically when `NODE_ENV=test` (and skipped cleanly if `MONGODB_URI` is unset).

Copy `frontend/.env.example` → `frontend/.env`:

```env
VITE_API_URL=http://localhost:5000
VITE_WS_URL=ws://localhost:5000
```

---

## Quick Start Commands

```powershell
# Install dependencies (if fresh clone)
npm run install:all

# Seed admin account (after setting MONGODB_URI & ADMIN_* in backend/.env)
npm run seed:admin

# Run backend (port 5000) and frontend (port 5173) together
npm run dev

# Run all Phase 1–4 automated tests (isolated mongodb-memory-server)
npm test

# Mandatory 50-client WebSocket load test (against running backend)
npm run test:load

# 50-client reconnection stress test (against running backend)
npm run test:reconnect

# Frontend production build
npm run build
```

---

## Implemented API Endpoints (Summary)

Full request/response examples and error codes live in [docs/api-contract.md](docs/api-contract.md).

- `GET /api/health` → `200 { "status": "ok" }`
- `POST /api/auth/signup` → `201 { token, user }` (always `role: "fan"`)
- `POST /api/auth/login` → `200 { token, user }`
- `GET /api/auth/me` → `200 { user }`
- `GET /api/matches` → `200 { matches: [...] }`
- `GET /api/matches/:id` → `200` full snapshot (`match`, `inningsStats`, `recentBalls`, `simulator`, `lastSeq`)
- `GET /api/matches/:id/balls?since=seq` → `200 { balls: [...] }` (ascending, no truncation)
- `POST /api/matches/:id/simulate` → Admin only (`401` / `403` / `404` / `201`)
- `WS /ws?matchId=demo&since=seq` → Public native WebSocket with race-safe replay
- `GET /api/admin/realtime-stats` → Admin only (`401` / `403` / `200`)
- `GET /api/matches/:id/prediction-window` → Public authoritative window
- `POST /api/matches/:id/predictions` → Auth (`201` / `400` / `401` / `404` / `409`)
- `GET /api/matches/:id/predictions/me` → Auth history + summary
- `GET /api/matches/:id/leaderboard` → Public ranked standings (`scope=cycle|all`)
- `GET /api/admin/prediction-stats` → Admin only (`401` / `403` / `200`)
- `POST /api/matches/:id/chat` → Auth + 5/10s rate limit + AI moderation (`201` / `400` / `401` / `404` / `422` / `429` / `503`)
- `GET /api/matches/:id/chat` → Public approved chat history (`?since=`, `?before=`, `?limit=`)
- `GET /api/admin/chat-stats` → Admin only (`401` / `403` / `200`)
- `DELETE /api/admin/chat/:messageId` → Admin soft-removal (`200` / `404`)
- `POST /api/matches/:id/ask` → Auth + grounded Match Q&A (`200` / `400` / `401` / `404` / `429`)
- `GET /api/matches/:id/summary` → Public persisted innings summaries (3 highlights)
- `GET /api/admin/ai-stats` → Admin only (`401` / `403` / `200`)
- `GET /api/notifications/public-key` → Public VAPID key config (never exposes private key)
- `POST /api/notifications/subscribe` → Auth opt-in push subscription (`201` / `400` / `401` / `403`)
- `DELETE /api/notifications/subscribe` → Auth opt-out (`200` / `403` / `404`)
- `GET /api/notifications/preferences` → Auth notification preferences (no raw keys)

---

## Documentation

- [Architecture Overview](docs/architecture.md)
- [API Contract](docs/api-contract.md)
- [Realtime Load & Stress Test Results](docs/realtime-test-results.md)
- [Phase 1 Walkthrough](docs/phase-1.md)
- [Phase 2 Walkthrough — Authentication & RBAC](docs/phase-2.md)
- [Phase 3 Walkthrough — Cricket Engine & Ball Simulator](docs/phase-3.md)
- [Phase 4 Walkthrough — Native WebSocket & Replay](docs/phase-4.md)
- [Phase 5 Walkthrough — Predictions & Leaderboard](docs/phase-5.md)
- [Phase 6 Walkthrough — Fan Chat & AI Moderation](docs/phase-6.md)
- [Phase 7 Walkthrough — AI Commentary, Grounded Q&A & Summaries](docs/phase-7.md)
- [Phase 9 Walkthrough — Scalability & Bonus Features](docs/phase-9.md)
- [Redis Architecture](docs/redis-architecture.md)
- [Scaling to 100,000 Fans](docs/scaling-100k.md)
- [PWA & Offline Scorecard](docs/pwa-offline.md)
- [Wicket Push Notifications](docs/push-notifications.md)
- [Voice-Powered Assistant](docs/voice-assistant.md)
- [Multi-Instance Test Results](docs/multi-instance-test-results.md)
