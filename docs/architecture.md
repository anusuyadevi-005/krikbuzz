# Krikbuzz Live — Architecture Overview

This document explains the proposed system architecture, module responsibilities, preserved API contract, and future real-time data flow for **Krikbuzz Live**.

## 1. High-Level Architecture

Krikbuzz Live separates the stateless presentation layer from the persistent, real-time Node.js server so the frontend can be hosted on Vercel while the backend runs on a persistent WebSocket-compatible host.

```mermaid
flowchart LR
    Client["React + Vite Client<br/>(Vercel)"]
    API["Express REST API<br/>(/api/*)"]
    WS["Native ws Server<br/>(/ws?matchId=demo&since=seq)"]
    Engine["Match Simulation Engine<br/>(backend/src/engine)"]
    Worker["Async AI Worker<br/>(backend/src/workers)"]
    DB[("MongoDB<br/>(Mongoose)")]
    Gemini["Gemini API"]
    Redis[("Redis Pub/Sub + Locks<br/>(Phase 9 Scaling)")]

    Client -- "HTTPS JSON" --> API
    Client <-- "Native WebSocket" --> WS
    API --> DB
    Engine -- "Persist balls<br/>(strict seq)" --> DB
    Engine -- "Broadcast (< 1s)" --> WS
    Engine -- "Enqueue commentary job" --> Worker
    Worker --> Gemini
    Worker -- "Attach commentary" --> DB
    Worker -- "Publish update" --> WS
    API -- "Chat moderation / Q&A" --> Gemini
    WS <-. "Multi-instance fan-out" .-> Redis
```

## 2. Backend Module Responsibilities

| Directory | Current / Planned Responsibility |
| --- | --- |
| `backend/src/config/` | Centralized environment parsing (`env.js`) and reusable Mongoose connection management (`db.js`). |
| `backend/src/models/` | Future Mongoose schemas: `User`, `Match`, `Ball`, `Counter` (strict monotonic sequence), `Prediction`, `ChatMessage`. |
| `backend/src/routes/` | Express route definitions mapping the mandatory API contract to controllers. |
| `backend/src/controllers/` | Thin HTTP request/response handlers delegating business logic to services. |
| `backend/src/middleware/` | Cross-cutting concerns: `notFound.js`, `errorHandler.js`, and future JWT auth, RBAC, and rate limiting. |
| `backend/src/services/` | Core domain logic (auth, scoring, stats aggregation, Gemini moderation & grounded Q&A). |
| `backend/src/engine/` | Deterministic/configurable cricket simulation engine driving the always-live `demo` match every ≤ 3 seconds. |
| `backend/src/websocket/` | Native `ws` server attached to Node's `http.Server` on `/ws`, handling heartbeats, room subscriptions, and ordered replay. |
| `backend/src/workers/` | Non-blocking background workers for asynchronous AI commentary and innings summaries. |
| `backend/src/utils/` | Shared helpers (validation, run-rate math, safe logging, error classes). |
| `backend/src/app.js` | Pure Express application builder (testable with Supertest without binding a port). |
| `backend/src/server.js` | HTTP server lifecycle, DB startup, and graceful shutdown (`SIGINT`/`SIGTERM`). |

## 3. Frontend Module Responsibilities

| Directory | Current / Planned Responsibility |
| --- | --- |
| `frontend/src/components/` | Reusable layout and UI primitives (`AppLayout`, `Header`, `ConnectionStatus`). |
| `frontend/src/pages/` | Route-level views (`LandingPage`, `PlannedFeaturePage`, and future feature pages). |
| `frontend/src/hooks/` | Stateful React hooks (`useBackendHealth` now; future `useMatchSocket` with exponential backoff & dedupe). |
| `frontend/src/services/` | Centralized HTTP (`api.js`) and future WebSocket client modules using `VITE_API_URL` and `VITE_WS_URL`. |
| `frontend/src/context/` | Future auth session and global match state providers. |
| `frontend/src/utils/` | Shared constants, feature metadata, and formatting helpers. |

## 4. Mandatory API Contract (Preserved Across All Phases)

| Method / Protocol | Path | Phase |
| --- | --- | --- |
| `GET` | `/api/health` | **Phase 1 (Implemented)** |
| `POST` | `/api/auth/signup` | **Phase 2 (Implemented)** |
| `POST` | `/api/auth/login` | **Phase 2 (Implemented)** |
| `GET` | `/api/matches` | **Phase 3 (Implemented)** |
| `GET` | `/api/matches/:id/balls?since=seq` | **Phase 3 (Implemented)** |
| `WS` | `/ws?matchId=demo&since=seq` | **Phase 4 / Phase 9 Redis (Implemented)** |
| `POST` | `/api/matches/:id/simulate` | **Phase 3 / Phase 9 Fenced (Implemented)** |
| `POST` | `/api/matches/:id/predictions` | **Phase 5 (Implemented)** |
| `GET` | `/api/matches/:id/leaderboard` | **Phase 5 (Implemented)** |
| `POST` | `/api/matches/:id/chat` | **Phase 6 / Phase 9 Lua Limit (Implemented)** |
| `POST` | `/api/matches/:id/ask` | **Phase 7 / Phase 9 Voice (Implemented)** |
| `GET` | `/api/matches/:id/summary` | **Phase 7 (Implemented)** |
| `*` | `/api/notifications/*` | **Phase 9 (Implemented)** |

## 5. Future Real-Time Delivery Flow (Zero Blocking, Ordered Replay)

1. **Sequence allocation:** Each delivery atomically increments a persistent counter scoped to the match so `seq` stays strictly increasing—even across match resets.
2. **Persist first:** The ball record is written to MongoDB along with updated match totals (runs, wickets, legal balls/overs, run rate).
3. **Immediate broadcast (< 1s):** The committed ball payload is published directly to subscribed native `ws` clients (and later via Redis Pub/Sub across instances).
4. **Async AI enrichment:** A background commentary job is queued without awaiting Gemini. When commentary returns, the ball document is updated and a secondary commentary event is broadcast—never delaying live deliveries.
5. **Reconnection replay:** When a client reconnects to `/ws?matchId=demo&since=<lastSeq>`, the server queries MongoDB for all events with `seq > lastSeq` in ascending order, streams them before/alongside live events, and the frontend deduplicates by `seq`.

## 6. Security & Reliability Principles

- Server-side JWT verification and RBAC enforcement (never trust frontend role flags).
- CORS allowlist driven by `CLIENT_URL`; Helmet security headers enabled on all responses.
- Centralized error handler strips internal details and stack traces from 5xx responses.
- Secrets (`MONGODB_URI`, `JWT_SECRET`, `GEMINI_API_KEY`, `REDIS_URL`) live exclusively in `backend/.env` and hosting environment variables.
- Chat rate limiting (5 messages / 10s) and AI moderation returning HTTP `422` for abusive messages.
