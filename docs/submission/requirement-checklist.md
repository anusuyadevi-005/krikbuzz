# Competition Requirement Checklist

- [x] `GET /api/health` returns exact `{"status":"ok"}` (verified in `health.test.js` & `security.test.js`).
- [x] `POST /api/auth/signup` & `POST /api/auth/login` with JWT + bcryptjs + fan default role (verified in `auth.test.js`).
- [x] Admin-only `POST /api/matches/:id/simulate` (`401` unauth, `403` fan, `201` admin).
- [x] Always-live simulated match `demo` (≤ 3s interval, monotonic `seq` across cycles/restarts).
- [x] `GET /api/matches` and `GET /api/matches/:id/balls?since=seq` (ordered ascending, no silent truncation).
- [x] Native `WS /ws?matchId=demo&since=seq` with top-level `type: "ball"` & integer `seq`.
- [x] Local 50-client WS load test: 100% delivery, 0 missing/dup/OOO, < 1000ms latency.
- [x] Next-over predictions (`0-5`, `6-10`, `11+`, `10/3/0` scoring matrix, idempotent settlement, live leaderboard).
- [x] Fan chat (`5/10s` sliding window, HTTP `422` rejection for abuse, separate `chatSeq`).
- [x] Async AI commentary worker (never blocks simulator) & grounded `POST /api/matches/:id/ask`.
- [x] AI innings summaries (3 grounded highlights — G2).
- [x] Redis Pub/Sub, Lua rate limiting, lease leadership & fencing tokens implemented (G1 — unit tested; live Docker test blocked by local daemon).
- [x] PWA manifest + `sw.js`, IndexedDB offline scorecard, opt-in Web Push, Web Speech API voice input.
- [x] GitHub Actions CI (`ci.yml`), Dependabot (`dependabot.yml`), Postman collection & OpenAPI spec.
- [ ] **Manual / External:** Live MongoDB Atlas + Managed Redis + Live Gemini API + HTTPS deployment (Vercel + Railway/Render) + Lighthouse audit.
