# Deployment Guide (Production & Local Docker)

> **Status:** Deployment configs (`frontend/vercel.json`, `backend/railway.json`, `render.yaml`, `docker-compose.yml`) are prepared in the repo. No paid infrastructure has been provisioned and no external cloud URLs exist yet.

## 1. MongoDB Atlas Setup (Free M0 / Production M10+)
1. Create a MongoDB Atlas project and replica-set cluster.
2. Create a **least-privilege database user** (`readWrite` on the `krikbuzz-live` database only).
3. Restrict Network Access to your backend host's egress IPs (if dynamic IPs force `0.0.0.0/0` temporarily, compensate with strong passwords, TLS, and regular credential rotation).
4. Copy the `mongodb+srv://...` connection string into `MONGODB_URI` on the backend host only.
5. Note: Atlas clusters are replica sets, enabling full multi-document ACID transactions in `MatchSimulator`.

## 2. Managed Redis Setup (Pub/Sub + Lua + Leases Required)
- Choose a **native TCP/TLS Redis-compatible provider** (Redis Cloud, Upstash Redis TCP endpoint, Railway Redis, Render Key Value). Do **not** use an HTTP-only REST client endpoint because `node-redis` requires persistent Pub/Sub connections and Lua `EVAL`.
- Set `REDIS_ENABLED=true` and `REDIS_URL=rediss://...` (TLS in production).
- Set a unique `REDIS_NAMESPACE` per environment (e.g., `krikbuzz_prod`, `krikbuzz_staging`).

## 3. Backend Deployment (Railway or Render — Always-Running)
- **Important:** Do NOT use a sleeping free tier, because the competition requires the `demo` simulator to emit deliveries continuously even with zero connected fans.
- Root directory: `backend` (Dockerfile: `backend/Dockerfile`, binds `0.0.0.0:$PORT`).
- Health check path: `/api/health` (liveness) and `/api/ready` (MongoDB + Redis readiness).
- Required env vars:
  `NODE_ENV=production`, `MONGODB_URI`, `JWT_SECRET` (32+ random chars), `CLIENT_URL` (exact Vercel HTTPS origin, no `*`), `REDIS_ENABLED=true`, `REDIS_URL`, `GEMINI_API_KEY`, `DEMO_MATCH_ID=demo`, `SIMULATOR_ENABLED=true`, `SIMULATION_INTERVAL_MS=2500`.
- Optional Web Push: generate keys via `node backend/scripts/generate-vapid-keys.js` and set `PUSH_NOTIFICATIONS_ENABLED=true`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`.
- Provision admin account securely via CLI (never expose credentials publicly): `npm run seed:admin`.

## 4. Frontend Deployment (Vercel)
- Root directory: `frontend`, framework preset: Vite, output: `dist` (configured via [vercel.json](../../frontend/vercel.json)).
- Env vars (public only — never place secrets in `VITE_*`):
  - `VITE_API_URL=https://<your-backend-domain>`
  - `VITE_WS_URL=wss://<your-backend-domain>`
- Verify HTTPS, no mixed-content errors, SPA refreshes on `/live-match`, `/predictions`, `/leaderboard`, `/chat`, and `sw.js` served with `no-cache`.

## 5. Local Two-Instance Docker Alternative
```bash
cp .env.example .env
# Set a strong JWT_SECRET in .env
docker compose -f docker-compose.yml -f docker-compose.scale.yml up --build -d
node backend/scripts/multi-instance-test.js
```

## 6. Rollback & Recovery
- **Bad deploy:** Revert to previous commit or trigger instant rollback in Vercel / Railway / Render dashboard.
- **Redis outage:** Chat & AI rate limiters fail closed (`503`) while scoring continues on MongoDB. Restore Redis; `OutboxEvent` reconciler replays missed events automatically.
- **Gemini outage:** Chat moderation fails closed (`503`); ball commentary uses deterministic fallback text and retries asynchronously once Gemini recovers.
- **Simulator leader stuck/crashed:** Redis lease expires automatically (`SIMULATOR_LEASE_TTL_MS`, default 6s); standby acquires higher fencing token and resumes from persisted `Match.lastSeq`.
- **Unsettled predictions:** `recoverUnsettledOvers()` automatically reconciles completed unsettled overs on backend restart.
