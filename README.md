# Krikbuzz Live — Real-Time AI-Powered Cricket Match Centre

> **Status:** Phase 2 Complete (Authentication & Role-Based Authorization) — Live match simulation, WebSocket streaming, predictions, leaderboard, fan chat, and Gemini AI features are scheduled for Phases 3–5.

Krikbuzz Live is a scalable, mobile-first cricket match centre being built in disciplined phases for automated API evaluation, a 50-client native WebSocket load test, live deployment, and a 20-minute technical walkthrough.

---

## Technology Stack

| Layer | Technology | Current Status |
| --- | --- | --- |
| Frontend | React 19, Vite 6, JavaScript | Installed & configured |
| Styling | Tailwind CSS v4 (`@tailwindcss/vite`) | Installed & configured |
| Routing & Icons | React Router v7, Lucide React | Installed & configured |
| Backend | Node.js, Express 4 | Installed & configured |
| Auth & Security | JWT (`jsonwebtoken`), `bcryptjs`, `zod`, `express-rate-limit`, Helmet, CORS | **Implemented (Phase 2)** |
| Database | MongoDB with Mongoose | User model & connection ready |
| Real-time | Native WebSocket (`ws`) — **not Socket.IO** | Planned (Phase 3) |
| AI | Gemini API (async commentary, moderation, grounded Q&A) | Planned (Phase 5) |
| Horizontal Scaling | Redis Pub/Sub | Planned (Phase 6) |
| Testing | Vitest + Supertest + `mongodb-memory-server` | Installed & passing |
| Dev Tooling | concurrently, nodemon | Installed & configured |

---

## MongoDB Configuration

Copy `backend/.env.example` to `backend/.env` (never commit `.env` to Git):

```env
PORT=5000
NODE_ENV=development
MONGODB_URI=mongodb+srv://<user>:<password>@<cluster>.mongodb.net/krikbuzz-live?retryWrites=true&w=majority
JWT_SECRET=<generate-a-long-random-string-32+-chars>
JWT_EXPIRES_IN=1d
CLIENT_URL=http://localhost:5173
GEMINI_API_KEY=
REDIS_URL=
ADMIN_NAME=Match Admin
ADMIN_EMAIL=admin@example.com
ADMIN_PASSWORD=<strong-password-min-8-chars>
```

Generate a cryptographically strong `JWT_SECRET`:

```powershell
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

### Setting up MongoDB Atlas (if not configured yet)

1. Create a free M0 cluster at MongoDB Atlas.
2. Create a database user with read/write permissions for your app database.
3. Under **Network Access**, allow your development IP address.
4. Copy the Node.js connection string into `backend/.env` as `MONGODB_URI`.
5. Keep `backend/.env` local only — it is excluded by `.gitignore`.

Copy `frontend/.env.example` to `frontend/.env`:

```env
VITE_API_URL=http://localhost:5000
VITE_WS_URL=ws://localhost:5000
```

> Only `VITE_`-prefixed values are bundled into browser code. Never place secrets in `frontend/.env`.

---

## Admin Account Provisioning

There is intentionally **no public admin signup endpoint**. Create the admin account from the command line after setting `MONGODB_URI`, `ADMIN_NAME`, `ADMIN_EMAIL`, and `ADMIN_PASSWORD` in `backend/.env`:

```powershell
npm run seed:admin
```

Behavior guarantees:
- Safe to run repeatedly (does nothing if that email already belongs to an admin).
- Refuses to silently promote an existing `fan` account to `admin`.
- Hashes the password with `bcryptjs` (work factor 12 in dev/prod).
- Never prints passwords or `JWT_SECRET`.

---

## Development Commands

```powershell
# Install all workspace dependencies
npm run install:all

# Run backend (port 5000) and frontend (port 5173) together
npm run dev

# Or run separately
npm run dev:backend
npm run dev:frontend

# Production frontend build
npm run build
```

---

## Automated Testing

Run all Phase 1 and Phase 2 tests using Vitest, Supertest, and an isolated `mongodb-memory-server` database (never touches your development or production MongoDB data):

```powershell
npm test
```

Watch mode:

```powershell
npm run test:watch
```

---

## API Endpoints

| Method | Path | Access | Status |
| --- | --- | --- | --- |
| `GET` | `/api/health` | Public | **200 `{ "status": "ok" }`** |
| `POST` | `/api/auth/signup` | Public (rate-limited) | **201 `{ token, user }`** (always role `fan`; `409` on duplicate; `400` on invalid input) |
| `POST` | `/api/auth/login` | Public (rate-limited) | **200 `{ token, user }`** (`401` generic error on invalid credentials) |
| `GET` | `/api/auth/me` | Authenticated (`Bearer <token>`) | **200 `{ user }`** (`401` on missing/invalid/expired/deleted user) |
| `POST` | `/api/matches/:id/simulate` | Admin only (`Bearer <token>`) | **401** unauth / **403** fan / **501** admin (Phase 3 stub) |
| `GET` | `/api/matches` | Public / Planned | Phase 3 |
| `GET` | `/api/matches/:id/balls?since=seq` | Public / Planned | Phase 3 |
| `WS` | `/ws?matchId=demo&since=seq` | Planned | Phase 3 |
| `POST` | `/api/matches/:id/predictions` | Authenticated / Planned | Phase 4 |
| `GET` | `/api/matches/:id/leaderboard` | Public / Planned | Phase 4 |
| `POST` | `/api/matches/:id/chat` | Authenticated / Planned | Phase 5 |
| `POST` | `/api/matches/:id/ask` | Authenticated / Planned | Phase 5 |

---

## Security Decisions (Phase 2)

- **Password hashing:** `bcryptjs` with work factor `12` (`10` in isolated test runs); enforces minimum 8 characters and maximum 72 UTF-8 bytes (matching bcrypt's internal limit).
- **No password exposure:** `passwordHash` uses `select: false` in Mongoose and is stripped by `toPublicJSON()` and `toJSON`.
- **Privilege escalation blocked:** Zod strips unknown fields on signup **and** the controller hardcodes `role: 'fan'`.
- **Account enumeration resistance:** Login returns an identical `401` message for unknown emails and wrong passwords and runs a dummy bcrypt compare when a user does not exist.
- **Strict JWT verification:** Restricted to `HS256` algorithm, requires strong `JWT_SECRET` (no fallback secret), validates expiration, and loads the user from MongoDB to reject deleted accounts.
- **NoSQL injection protection:** Zod strictly validates string types before database queries.
- **Rate limiting:** `express-rate-limit` caps auth attempts (`20` per `15` min per IP) and responds with HTTP `429`.
- **Bearer token storage tradeoff:** Because the external evaluation contract mandates `Authorization: Bearer <token>`, the frontend stores **only** the JWT string in `localStorage` (never passwords) and re-verifies it on reload via `GET /api/auth/me`. XSS risks are mitigated through React escaping, Helmet headers, and avoiding untrusted HTML rendering.

---

## Planned Development Phases

1. **Phase 1 — Foundation (Done)**
2. **Phase 2 — Authentication & Role-Based Authorization (Done)**
3. **Phase 3 — Cricket Match Engine, Ball Simulator & Native WebSocket**
4. **Phase 4 — Next-Over Predictions & Live Leaderboard**
5. **Phase 5 — Moderated Fan Chat & Grounded Gemini AI**
6. **Phase 6 — Redis Scaling, 50-Client WS Benchmark & Deployment**

---

## Documentation

- [Architecture Overview](docs/architecture.md)
- [Phase 1 Walkthrough](docs/phase-1.md)
- [Phase 2 Walkthrough — Authentication & RBAC](docs/phase-2.md)
