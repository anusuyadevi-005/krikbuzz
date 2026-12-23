# Performance & Scalability Report (Phase 10)

> **Important:** All measured figures below come from **local loopback (`127.0.0.1`)** benchmarks using isolated `mongodb-memory-server`. They do **not** represent WAN/TLS/multi-region production latency.

## Phase 10 Mandatory 50-Client Load Test (60s, Native `ws`)
Source artifact: [docs/test-results/ws-load-phase10-report.json](../test-results/ws-load-phase10-report.json)

| Metric | Target | Measured (Local) | Status |
|---|---|---|---|
| Successful WebSocket connections | 50 | **50 / 50** (0 failures, 50 active at end) | PASS |
| Duration | ≥ 60s | **61.29s** | PASS |
| Expected committed balls | — | **23** (`seq` 1 → 23) | PASS |
| Total deliveries received | 1,150 | **1,150 / 1,150 (100%)** | PASS |
| Missing deliveries | 0 | **0** | PASS |
| Duplicate deliveries | 0 | **0** | PASS |
| Out-of-order deliveries | 0 | **0** | PASS |
| Latency — min / median / avg | — | **14 ms / 21 ms / 23.34 ms** | PASS |
| Latency — p95 / p99 / max | ≤ 1,000 ms | **39 ms / 51 ms / 51 ms** | PASS |
| Max simulator delivery interval | ≤ 3,000 ms | **2,570 ms** | PASS |

*(Note: `latencyMs.count` is `1,200` vs `1,150` expected deliveries because 1 extra ball arrived across all 50 clients during the 1-second in-flight drain period after querying the authoritative ball list.)*

## Historical Local Benchmarks (Prior Phases)
| Report | Scenario | Deliveries | Avg / Max Latency |
|---|---|---|---|
| [ws-load-report.json](../reports/ws-load-report.json) | Phase 4 — 50 clients, 60s | 1,150/1,150 (0 missing/dup/OOO) | 11.34 ms / 24 ms |
| [ws-reconnect-report.json](../reports/ws-reconnect-report.json) | Phase 4 — 36 forced reconnects | 0 missing/dup/OOO | — |
| [ws-load-phase5-report.json](../reports/ws-load-phase5-report.json) | Phase 5 — 50 clients + predictions | 500/500 (0 missing/dup/OOO) | 14.68 ms / 25 ms |
| [chat-stress-report.json](../reports/chat-stress-report.json) | Phase 6 — mocked 15ms chat moderation | 17 approved, 3 `422`, 8 `429`, 0 missing | Ball max 37 ms |
| [ws-load-phase7-report.json](../reports/ws-load-phase7-report.json) | Phase 7 — 50 clients + AI worker | 500/500 (0 missing/dup/OOO) | 20.59 ms / 31 ms |

## Multi-Instance & Failover Testing (G1)
- **Status:** **BLOCKED locally** (Docker Desktop daemon not running; no local `redis-server`).
- **Script ready:** `npm run test:multi-instance` (`backend/scripts/multi-instance-test.js`) verifies 25 clients on Backend A (:5000) + 25 clients on Backend B (:5001), cross-instance reconnect, and distributed `3 + 2 + 1 = 429` rate limiting.
- **Theoretical 100k fan capacity math:** documented transparently in [docs/scaling-100k.md](../scaling-100k.md).
