# Phase 1 Walkthrough — Foundation Guide

This guide explains every important file, dependency, and design choice in **Phase 1** in plain, beginner-friendly language so you can confidently present and defend your codebase during a 20-minute technical walkthrough.

---

## 1. What Phase 1 Accomplishes

Phase 1 sets up a **clean, production-minded skeleton** without rushing into authentication, match simulation, or AI code:

- A two-app workspace directly inside `krikbuzz-live/` (`frontend/` + `backend/`).
- A working Express API with security headers, CORS, JSON parsing, 404 handling, centralized error handling, graceful shutdown, and the mandatory `GET /api/health` endpoint.
- A reusable MongoDB connection module that safely skips connecting when `MONGODB_URI` is not yet configured.
- A responsive, accessible React + Vite + Tailwind CSS v4 shell that calls the real `GET /api/health` endpoint and shows live connection status.
- Automated Vitest + Supertest tests that run completely offline without MongoDB or API keys.

---

## 2. Key Backend Files Explained

### `backend/src/config/env.js`
Reads environment variables from `backend/.env` using `dotenv` and exports them as a single frozen `env` object.
- **Why?** Keeps configuration in one place instead of scattering `process.env.X` across the app, safely parses `PORT` into a number, and splits `CLIENT_URL` into an array of allowed CORS origins.

### `backend/src/config/db.js`
Contains `connectDatabase(uri)` and `disconnectDatabase()` powered by Mongoose.
- **Why?** In Phase 1 you do not need MongoDB running yet. If `MONGODB_URI` is empty, it prints a clear warning and returns `{ connected: false }`. Once you add a real MongoDB Atlas URI in Phase 2, the exact same module connects and logs host/database name without ever printing credentials.

### `backend/src/app.js`
Builds and returns the configured Express `app` **without** starting the HTTP listener.
- **Why?** This is a classic senior engineering pattern. Supertest can import `app` directly in tests without opening port `5000`, avoiding port conflicts and making tests run in milliseconds.
- **Middleware order matters:**
  1. `helmet()` — adds secure HTTP headers (XSS, clickjacking, MIME-sniffing protection).
  2. `cors(...)` — allows requests from `CLIENT_URL` (`http://localhost:5173`) and blocks unexpected browser origins with HTTP `403`. Requests with no `Origin` header (like `curl` or Supertest) are still allowed.
  3. `express.json({ limit: '1mb' })` — parses JSON bodies and caps payload size to avoid oversized body abuse.
  4. `app.use('/api', apiRouter)` — mounts all API routes under `/api`.
  5. `notFound` — catches any route that did not match and returns HTTP `404` JSON.
  6. `errorHandler` — must be last; catches any thrown or forwarded error and sends a safe JSON response.

### `backend/src/server.js`
The entry point that creates Node's native `http.Server`, connects MongoDB, listens on `PORT` (default `5000`), and handles **graceful shutdown**.
- **Why `http.createServer(app)` instead of `app.listen(...)`?** In Phase 3, the native `ws` WebSocket server needs direct access to the raw HTTP server instance to handle HTTP → WebSocket upgrade requests on `/ws`.
- **Why graceful shutdown?** On `SIGINT` (Ctrl+C) or `SIGTERM` (cloud deploy restart), the server stops accepting new requests, closes existing connections, and closes MongoDB cleanly—with a 10-second safety timer so it never hangs forever.

### `backend/src/controllers/health.controller.js` & `backend/src/routes/health.routes.js`
Implements the mandatory endpoint `GET /api/health` returning HTTP `200` with **exactly** `{ "status": "ok" }`.
- Separating `routes/` from `controllers/` keeps URL definitions readable and prepares the pattern for Phases 2–5.

### `backend/src/middleware/notFound.js` & `backend/src/middleware/errorHandler.js`
- `notFound.js` gives consistent JSON `404` errors instead of Express's default HTML page.
- `errorHandler.js` catches malformed JSON (`400`), respects explicit client error codes (`4xx`), and hides internal error details and stack traces for unexpected `500` errors so secrets can never leak to users.

### `backend/tests/health.test.js`
Uses **Vitest** (fast ES-module test runner) and **Supertest** (sends real HTTP requests to `app` in memory) to verify:
1. `GET /api/health` returns HTTP `200`.
2. `GET /api/health` returns strictly `{ status: 'ok' }` with no extra keys.
3. Unknown API and non-API routes return HTTP `404`.
4. Error middleware returns a safe `500` without leaking internal messages or stack traces.
5. Malformed JSON returns HTTP `400`.
6. Explicit `4xx` errors preserve their safe status and message.

---

## 3. Key Frontend Files Explained

### `frontend/vite.config.js`
Enables React Fast Refresh (`@vitejs/plugin-react`), Tailwind CSS v4 (`@tailwindcss/vite`), and pins the dev server to port `5173`.

### `frontend/src/index.css`
Uses Tailwind CSS v4's `@import "tailwindcss";` and `@theme { ... }` block to define the sports broadcast color tokens:
- Deep navy canvas (`#070b14`) and slate card surfaces (`#0f172a`).
- Emerald primary accent (`#10b981`) for healthy states and interactive highlights.
- Red (`#ef4444`) reserved for wickets, offline states, and unimplemented/alert badges.
- Accessible keyboard focus rings (`:focus-visible`) and `prefers-reduced-motion` support.

### `frontend/src/services/api.js`
Centralizes all `fetch` calls using `VITE_API_URL` (default `http://localhost:5000`), adds an `AbortController` timeout (5 seconds) so the UI never hangs, measures round-trip latency, and parses errors consistently.

### `frontend/src/hooks/useBackendHealth.js`
Custom React hook that calls `GET /api/health` on mount and exposes `{ status, latencyMs, lastChecked, error, endpoint, retry }`. All status states (`checking`, `connected`, `disconnected`) reflect real HTTP responses—never fake data.

### `frontend/src/components/`
- `AppLayout.jsx` — Semantic page shell (`<header>`, `<main>`, `<footer>`) with a keyboard **Skip to main content** link.
- `Header.jsx` — Sticky responsive navigation bar with the Krikbuzz Live logo, desktop nav links, mobile drawer toggle, and compact live backend status pill.
- `ConnectionStatus.jsx` — Reusable status indicator rendered both as a compact header pill and as a detailed landing card with a manual **Recheck Status** button.

### `frontend/src/pages/`
- `LandingPage.jsx` — Hero banner, real backend connection card, and 4 planned module cards. Zero fake scores or players.
- `PlannedFeaturePage.jsx` — Honest placeholder page rendered for `/live-match`, `/predictions`, `/leaderboard`, and `/fan-chat` showing each module's planned phase and preserved API endpoints.

---

## 4. Dependency Choices at a Glance

| Package | Why It Was Chosen |
| --- | --- |
| `express` | Mature, minimal Node.js web framework with huge ecosystem compatibility. |
| `cors` | Explicitly controls which browser origins can call the API. |
| `helmet` | Sets battle-tested HTTP security headers with one line. |
| `dotenv` | Loads local `.env` secrets without hardcoding them in Git. |
| `mongoose` | Structured schema modeling and clean connection lifecycle for MongoDB. |
| `nodemon` | Auto-restarts the backend during local development when files change. |
| `vitest` + `supertest` | Fast native ES-module unit/integration tests without a running server. |
| `concurrently` | Runs frontend and backend together from a single root `npm run dev`. |
| `react` + `vite` | Fast HMR, lightweight production bundles, great Vercel support. |
| `tailwindcss` + `@tailwindcss/vite` | Rapid, consistent mobile-first styling using design tokens (no separate PostCSS config needed in v4). |
| `react-router-dom` | Clean client-side navigation across overview and future match centre views. |
| `lucide-react` | Crisp, tree-shakeable accessible SVG icons. |

---

## 5. Common Walkthrough Questions (Prep)

- **Why keep `app.js` and `server.js` separate?** So tests import `app` without binding a port or connecting to MongoDB, and so WebSocket server attachment stays cleanly isolated in `server.js`.
- **Why not install `ws`, `jsonwebtoken`, and `@google/genai` yet?** To follow disciplined phased development—avoid unused dependencies until the phase that implements and tests them.
- **Why native `ws` instead of Socket.IO later?** Native WebSocket is lighter, uses the standard protocol directly, gives full control over `?since=seq` replay and deduplication, and meets the evaluation requirement directly.
- **How do you prevent secret leaks?** `.gitignore` excludes all `.env` files while keeping `.env.example` tracked; frontend only reads `VITE_`-prefixed public URLs; the backend error handler suppresses internal messages/stack traces on unexpected `500` errors.
