# Security Audit Report (Phase 10)

## 1. Security Controls Implemented & Verified
- **Authentication & RBAC:** `bcryptjs` password hashing (never returned in API JSON), HS256-restricted JWT verification with expiry, server-side DB user re-lookup rejecting deleted users, `requireRole('admin')` guarding `/api/matches/:id/simulate` and `/api/admin/*`, no public admin signup, `POST /api/auth/signup` always forces `role: 'fan'`.
- **API Hardening:** Helmet security headers (`nosniff`, `X-Frame-Options`, etc.), explicit origin allowlist CORS (wildcard `*` stripped in `env.js` so `credentials: true` is never paired with `*`), `trust proxy = 1`, `express.json({ limit: '1mb' })`, global IP rate limiting (300/min skipping `/health` & `/ready`), Zod strict validation, centralized error handler suppressing stack traces on 4xx/5xx.
- **NoSQL / XSS / Prompt-Injection Defenses:** Strict Zod schemas strip unknown fields and enforce types; React renders chat, commentary, and AI answers strictly as plain text (zero `dangerouslySetInnerHTML`); Gemini prompts treat user messages as untrusted data and validate structured JSON output numerically/entity-wise against committed MongoDB stats.
- **WebSocket Security:** Explicit origin check (allowing non-browser evaluation clients), `maxPayload` cap (`16 KB`), ping/pong heartbeat termination, slow-client `bufferedAmount` disconnect (`1013`), match-specific isolation, no private/admin data broadcast on public channels.
- **Secret Hygiene:** `git grep` scan confirmed zero API keys, Atlas credentials, or private keys committed. `.gitignore` excludes `.env`, `.env.*` (except `.env.example`), `node_modules/`, `dist/`, `coverage/`, and `*.log`. `frontend/package.json` had an accidental self-reference (`"krikbuzz-live": "file:.."`) removed in Phase 10.
- **Browser Token Tradeoff:** `localStorage` is used for Bearer JWT persistence (per evaluation contract). XSS risk is mitigated via strict escaping, Helmet headers, input validation, and `1d` expiration.
- **Automated Security Tests:** `backend/tests/security.test.js` (7 tests) + `backend/tests/auth.test.js` (21 tests) + `backend/tests/ai.test.js` (52-case eval dataset including prompt injection).

## 2. Dependency Vulnerability Scan (`npm audit`, Executed Phase 10)

> No blind `npm audit fix --force` was executed to avoid breaking major upgrades (`mongoose@9`, `vitest@5`, `vite-plugin-pwa@1.1.0`).

### Backend Production (`npm audit --prefix backend --omit=dev`)
- **2 critical** transitive advisories via `mongoose@8.12.1` → `mongodb` (`GHSA-qmhq-mh7j-xr7c`, `GHSA-77w5-j825-v4qm`, `GHSA-c5cf-gf4q-92vj`).
  - *Practical impact:* SRV redirect / OIDC ENVIRONMENT confusion advisories primarily apply to untrusted SRV DNS or OIDC environments (Krikbuzz uses standard username/password Atlas SCRAM over TLS from a trusted env var).
  - *Mitigation:* Pin trusted `MONGODB_URI`, restrict DB network access, plan tested migration to `mongoose@9.x` post-submission.

### Backend Full (`npm audit --prefix backend`)
- **7 total** (`3 moderate`, `4 critical`): adds dev-only advisories in:
  - `vitest@3.0.9` → `tinypool` (`GHSA-5gmw-xhrv-c9v3`, `GHSA-85c8-ppgw-ccpr`, critical — dev test runner only, not shipped in `Dockerfile` `--omit=dev`).
  - `vitest@3.0.9` → `@vitest/mocker` (`GHSA-82fw-gwwq-j7x9`, `GHSA-qxg6-89mg-rqv8`, moderate — dev only).
  - `nodemon` → `minimatch` (`GHSA-g3hv-75wg-m249`, `GHSA-c859-jr93-m5j4`, moderate — dev watcher only).

### Frontend Full (`npm audit --prefix frontend`)
- **0 production** runtime vulnerabilities.
- **4 moderate** dev/build-only advisories via `vite-plugin-pwa@2.0.0` → `workbox-build` → `glob` (`GHSA-3g3m-2fjr-6pw4`) & `minimatch` (`GHSA-g3hv-75wg-m249`, `GHSA-c859-jr93-m5j4`).

## 3. Production Security Checklist
- [x] Strong `JWT_SECRET` (32+ chars) validated by `validateProductionEnv()`.
- [x] Non-root Docker container user (`USER node`).
- [x] No wildcard CORS with credentials.
- [x] Fail-closed chat moderation (`503`) and fail-closed distributed rate limiting (`503`).
- [x] Separate `/api/ready` probe (keeps `/api/health` exact `{"status":"ok"}`).
- [ ] **Manual:** Configure least-privilege MongoDB Atlas user, TLS Redis (`rediss://`), and rotate all credentials before public launch.
