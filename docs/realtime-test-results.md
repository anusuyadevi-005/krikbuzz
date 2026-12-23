# Krikbuzz Live — Real-Time WebSocket Test Results

> **Environment Note:** All measurements below were collected **locally on the same machine** (`ws://127.0.0.1:5077`, Node.js `v22.14.0`, isolated `mongodb-memory-server` `8.3.16`). Because producer and consumer share the same OS clock, commit-to-client latencies are exact for local overhead. **Deployed production latency (network hops + Atlas TLS + cloud host) remains unverified until deployment.**

Machine-readable JSON reports:
- [docs/reports/ws-load-report.json](reports/ws-load-report.json)
- [docs/reports/ws-reconnect-report.json](reports/ws-reconnect-report.json)

---

## 1. Automated Vitest Test Suite (`npm test`)

**Result:** **78 / 78 passed** across 5 test files (`19.30s`).

| Test File | Passed | Duration |
| --- | --- | --- |
| `tests/websocket.test.js` | 15 / 15 | 2,503 ms |
| `tests/matchEngine.test.js` | 14 / 14 | 2,202 ms |
| `tests/auth.test.js` | 21 / 21 | 2,124 ms |
| `tests/health.test.js` | 7 / 7 | 88 ms |
| `tests/scoringEngine.test.js` | 21 / 21 | 63 ms |

---

## 2. 50-Client 60-Second Performance Load Test (`ws-load-test.js`)

- **Command:** `WS_URL=ws://127.0.0.1:5077 CLIENTS=50 DURATION_SEC=60 MAX_LATENCY_MS=1000 node scripts/ws-load-test.js`
- **Generated at:** `2026-12-23T09:31:12.054Z`
- **Reference stream:** Authoritative persisted balls fetched from `GET /api/matches/demo/balls?since=0` (NOT calculated from tested clients).

| Metric | Measured Value | Requirement |
| --- | --- | --- |
| Concurrent Clients Connected | **50 / 50** | 50 |
| Connection Failures | **0** | 0 |
| Expected Committed Balls | **23** (`seq 1..23`) | — |
| Total Expected Client Deliveries | **1,150** | — |
| Total Received Deliveries | **1,150 (100%)** | 100% |
| Missing Deliveries | **0** | 0 |
| Duplicate Deliveries | **0** | 0 |
| Out-of-Order Deliveries | **0** | 0 |
| Total Test Duration | **61.17 s** | 60 s |
| Status | **PASSED** | Pass |

### Commit-to-Client Delivery Latency (ms, Local Same-Clock)

*(Note: `count: 1200` includes the final in-flight delivery `seq 24` arriving during the 1-second trailing grace period after the REST reference snapshot captured `seq 23`.)*

| Statistic | Measured (ms) | Threshold |
| --- | --- | --- |
| Min | **7 ms** | — |
| Average | **11.34 ms** | — |
| Median (p50) | **10 ms** | — |
| p95 | **17 ms** | — |
| p99 | **23 ms** | — |
| Max | **24 ms** | **≤ 1,000 ms** |

---

## 3. 50-Client Reconnection Stress Test (`ws-reconnect-stress.js`)

- **Configuration:** 50 clients, 3 rounds, 12 random disconnects per round (`36` total reconnections), `5500ms` outage window per round while simulator kept running.
- **Generated at:** `2026-12-23T09:31:40.571Z`

| Metric | Measured Value |
| --- | --- |
| Expected Committed Balls | **11** |
| Missing Deliveries | **0** |
| Duplicate Deliveries | **0** |
| Out-of-Order Deliveries | **0** |
| Steady Clients Live Latency (avg / p95 / max) | **10.59 ms / 21 ms / 23 ms** (`n=264`) |
| Reconnected Clients Live Latency (avg / p95 / max) | **10.69 ms / 23 ms / 24 ms** (`n=202`) |
| Replay Duration (connect → `sync`) (min / avg / p95 / max) | **24 ms / 27.14 ms / 32 ms / 32 ms** (`n=36`) |
| Status | **PASSED** |

Steadily connected clients experienced **no measurable latency degradation** while 12 clients disconnected and replayed concurrently (`10.59 ms` vs `10.69 ms`).

---

## 4. What Is Not Yet Measured

- **Deployed cloud latency** (Render/Railway/Fly + MongoDB Atlas + internet RTT).
- **Manual multi-tab browser DevTools offline/online walkthrough** (requires running `npm run dev` interactively in Chrome with `backend/.env` configured).
