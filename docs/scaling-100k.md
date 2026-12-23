# Architecture for Scaling to 100,000 Concurrent Fans

> **Important:** Numbers below are **theoretical capacity estimates** based on explicit engineering assumptions — NOT measured 100k production benchmarks. Measured local results from earlier single-host tests are explicitly separated.

## Measured Baseline (Local Single-Host)

From earlier committed local benchmark reports (`docs/reports/`):
- **Phase 4 (50 clients, 60s):** `1,150/1,150` deliveries, `0` missing/duplicates/out-of-order, avg `11.34 ms`, max `24 ms`.
- **Phase 7 (50 clients + AI commentary worker):** `500/500` deliveries, avg `20.59 ms`, max `31 ms`.
- These measure **same-host loopback** delivery without WAN RTT, TLS termination overhead, or multi-region replication.

## Theoretical Capacity Math for 100,000 Concurrent Fans

### Assumptions
- **Ball payload size (JSON):** ~650 bytes per committed delivery (uncompressed).
- **Delivery interval:** 1 ball every 2.5 seconds (`0.4 balls/sec` per match).
- **Chat + commentary + prediction events:** assume ~2× additional traffic during peak wickets/overs (`~1.2 messages/sec` average peak per active client).
- **Node.js WebSocket pods:** conservatively `5,000` concurrent WS connections per pod (2 vCPU, 2 GB RAM, leaving headroom for GC, TLS, replay bursts, and heartbeat ping/pong).

### Egress Bandwidth Calculation
- **Ball-only egress:**
  - `100,000 clients × 650 bytes × 0.4 balls/sec = 26,000,000 bytes/sec ≈ 26 MB/s ≈ 208 Mbps`.
- **With peak commentary/chat/predictions (~3× total events):**
  - `~78 MB/s ≈ 624 Mbps` steady peak.
- **Reconnection storm (thundering herd):**
  - If 20% of fans (`20,000`) disconnect for 15 seconds (6 missed balls = ~3.9 KB each) and reconnect simultaneously over 10 seconds:
  - `20,000 × 3.9 KB / 10 s = 7.8 MB/s ≈ 62 Mbps` burst plus MongoDB read spike (mitigated by CDN/edge caching, jittered backoff, and read replicas).

### Pod & Infrastructure Sizing (Illustrative)
| Tier | Component | Count / Spec | Notes |
|---|---|---|---|
| Edge / LB | Managed L7 Load Balancer (ALB / Cloudflare / Nginx) | Multi-AZ, WS enabled | TLS termination, connection draining, zero sticky-session requirement |
| Realtime Tier | Node.js WS Gateway pods (`backend`) | **20–25 pods** (`5,000` WS/pod) | Horizontal autoscaling on CPU + active connections |
| Simulator | Leader-elected simulator worker | **1 active** (+ standby) | Decoupled from WS pods at 100k scale so gateway deploys never disturb simulation |
| Pub/Sub | Redis Cluster / Managed Valkey (with Sentinel/HA) | 1 primary + replicas (or sharded by matchId) | Dedicated pub/sub plane separate from rate-limit keys |
| Database | MongoDB Replica Set (Atlas M30+ / Sharded for multi-match) | Primary + 2+ secondaries | Route historical replay reads (`?since=`) to secondary read preference where eventual consistency is acceptable |
| AI Workers | Bounded async commentary workers | **2–4 workers** | Strict quota/rate caps against Gemini API; never block ball commits |

## Bottlenecks to Address Beyond 100k

1. **Single-match Redis fan-out:** Redis Pub/Sub sends every message to every subscribed gateway pod. At 25 pods × 1 msg/sec this is trivial (25 msgs/sec); at 1,000 matches, shard pub/sub channels across Redis Cluster nodes by `matchId`.
2. **Historical replay query cost:** Replace unbounded `GET /api/matches/:id/balls?since=0` with capped archival windows/streaming or object-storage snapshots (e.g., CDN-cached innings JSON segments) for cold clients.
3. **JSON serialization & compression:** Serialize each event **once** per pod (already implemented in `wsServer.js`). Enable per-message deflate selectively only if CPU headroom allows.
4. **Slow client isolation:** Keep `maxBufferedBytes` enforced (`1013 Try Again Later`) so stalled mobile clients never exhaust pod heap.
5. **Observability:** Export Prometheus/OpenTelemetry metrics for p95/p99 fan-out lag, replay batch duration, Redis lag, event-loop delay, and leader lease age.
