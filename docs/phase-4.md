# Phase 4 Walkthrough — Real-Time WebSocket Broadcasting & Replay

This guide explains how **Krikbuzz Live** delivers committed cricket deliveries to 50+ fans in real time with **zero missing balls, zero duplicates, and strict ordering**—even across network drops, innings transitions, match-cycle rollovers, and backend restarts.

---

## 1. WebSockets vs. HTTP Polling

| Feature | HTTP Polling (Phase 3 temp) | Native WebSocket (Phase 4) |
| --- | --- | --- |
| Connection | New HTTP request every 2 seconds | Single persistent full-duplex TCP connection |
| Latency | Up to 2000 ms delay | Sub-millisecond local push (< 1000 ms target) |
| Overhead | Repeats HTTP headers on every poll | Tiny lightweight WebSocket frames |
| Server push | No (client must ask) | Yes (server pushes immediately after DB commit) |

**Why native `ws` instead of Socket.IO?**
The evaluation harness connects using the standard WebSocket protocol (`/ws?matchId=demo&since=seq`). Native `ws` avoids Socket.IO's custom framing, cuts memory overhead per client, and gives us exact control over `bufferedAmount`, ping/pong frames, and race-safe replay buffers.

---

## 2. Architecture & One-Delivery Fan-Out

```mermaid
flowchart LR
    Sim["MatchSimulator<br/>(backend/src/services)"]
    DB[("MongoDB<br/>(matches, balls, innings_stats)")]
    Bus["EventBus / Broadcaster<br/>(Redis-ready interface)"]
    Hub["MatchWebSocketHub<br/>(path: /ws)"]
    Reg["WsRegistry<br/>Map&lt;matchId, Set&lt;Client&gt;&gt;"]
    Fans["50+ Connected Fans<br/>(Native WebSocket)"]

    Sim -- "1. Atomic commit" --> DB
    Sim -- "2. safeEmit('ball:created')" --> Bus
    Bus -- "3. Single event" --> Hub
    Hub -- "4. Serialize JSON ONCE" --> Reg
    Reg -- "5. Fan-out loop (no DB queries!)" --> Fans
```

Key performance rules:
- **Commit first, broadcast second:** A failed MongoDB write never reaches `eventBus` or any fan.
- **Serialize once:** `JSON.stringify(buildBallMessage(ball))` runs **once per delivery**, not once per client.
- **Zero DB queries per client on live broadcast:** We simply loop over `connectionsByMatch.get(matchId)`.

---

## 3. The Race-Safe Replay Algorithm (Preventing Missing/Duplicate Balls)

Imagine a naive replay implementation:
1. Query MongoDB for balls `> since`.
2. Send them to the client.
3. Add client to the live broadcast list.

**Bug in the naive approach:** Any ball committed *between step 1 and step 3* is **permanently lost**! And reversing steps 1 and 3 risks sending a live ball *before* an older replayed ball (out of order / duplicates)!

### Our Exact Algorithm (`wsServer.js`)

```mermaid
sequenceDiagram
    participant C as Fan Client (?since=103)
    participant H as MatchWebSocketHub
    participant DB as MongoDB (balls)
    participant S as Simulator

    C->>H: Connect /ws?matchId=demo&since=103
    H->>H: 1. Register client (mode='replaying', lastQueuedSeq=103)
    H->>DB: 2. Capture highWaterSeq (e.g. 106)
    S->>DB: Commit ball 107 during replay!
    S-->>H: ball:created (107)
    H->>H: Buffer 107 in client.replayBuffer (mode='replaying')
    H->>DB: 3. Fetch seq in (103, 106] in batches of 500
    H-->>C: Send 104, 105, 106 (ascending)
    Note over H: 4. Synchronous drain (NO await!)
    H-->>C: Drain buffer -> send 107 (skip <= lastQueuedSeq)
    H->>H: Set mode='live' in same event-loop turn
    H-->>C: Send { type: 'sync', state: 'live', lastSeq: 107 }
    S->>DB: Commit ball 108
    H-->>C: Broadcast 108 directly (live)
```

Because JavaScript executes Step 4 **without any `await`**, no new event can sneak in between draining `replayBuffer` and flipping `mode = 'live'`. Every ball is guaranteed:
- **No missing balls** (caught by DB batch or buffer).
- **No duplicates** (skipped whenever `seq <= client.lastQueuedSeq`).
- **Strictly ordered** (ascending batch query + sorted synchronous buffer drain).

### Committed-Event Gap Reconciliation
If a server process failure ever commits a ball to MongoDB *without* emitting `ball:created`, the hub detects `ball.seq > lastBroadcastSeq + 1` and pulls the missing range straight from MongoDB before broadcasting. Under normal operation (`seq === lastBroadcastSeq + 1`), there are zero extra queries.

---

## 4. Heartbeat, Backpressure & Reconnection

- **Heartbeat (ping/pong):** Every `WS_HEARTBEAT_INTERVAL_MS` (`30000ms`), the server sends a native `ping`. Any client that fails to reply with `pong` before the next tick is terminated and evicted from `WsRegistry` to prevent memory leaks.
- **Backpressure:** Before calling `ws.send(raw)`, we check `ws.readyState === OPEN` and `ws.bufferedAmount <= WS_MAX_BUFFERED_BYTES` (`1 MB`). Overly slow consumers (or overflowing replay buffers > 2000 items) are closed safely with code `1013` so they don't bloat server RAM; they automatically reconnect from their last processed `seq`.
- **Frontend reconnection (`useMatchWebSocket.js`):**
  1. Fetches `GET /api/matches/demo` snapshot and stores `lastSeqRef`.
  2. Opens **one shared native WebSocket** using `?matchId=demo&since=${lastSeqRef}`.
  3. On unexpected close, reconnects with **exponential backoff + jitter** (`1s → 2s → 4s → ... max 15s`).
  4. Listens to browser `online`/`offline` events and keeps the last known scoreboard visible with a clear stale warning while offline.
  5. Deduplicates incoming balls (`seq <= lastSeqRef`) and fills any unexpected gap via `GET /api/matches/demo/balls?since=...`.

---

## 5. What Breaks First at 100,000 Concurrent Fans? (Scaling Roadmap)

1. **Single-process memory & file descriptors:** One Node.js instance hits CPU/GC/socket limits well before 100k concurrent TLS WebSocket connections.
2. **Event loop broadcast time:** Looping synchronously through 100k sockets takes dozens of milliseconds per delivery and slows down HTTP APIs.
3. **Single simulator ownership:** Spinning up 10 backend replicas without coordination would run 10 duplicate `demo` simulators!
4. **Replay query load on mass reconnect:** If 100k fans drop and reconnect simultaneously, MongoDB gets hammered with replay queries.

**How Phase 6+ (Redis Pub/Sub & Horizontal Scaling) solves this:**
- Run **one** leader simulator using Redis distributed locking.
- Publish committed balls once to a **Redis Pub/Sub channel** (drop-in replacement for `broadcaster.js`!).
- Scale **N** stateless WebSocket edge servers (each holding e.g. 5k–10k clients) behind a WS-capable load balancer.
- Cache recent hot balls (e.g. last 200) in **Redis** to absorb reconnection storms without hitting MongoDB, plus jittered frontend reconnect backoff.
- Archive old match cycles out of hot replay queries.

---

## 6. Technical Walkthrough Q&A

1. **Why validate `matchId` and `since` in `server.on('upgrade')`?** So invalid requests receive proper HTTP `400`/`404` responses *before* allocating WebSocket frame parsers or registry entries.
2. **Why allow connections without an `Origin` header?** Automated evaluation harnesses and Node `ws` load-test scripts do not send browser `Origin` headers; browser origins are still checked against `CLIENT_URL`.
3. **How do you prevent double-counting runs from the initial snapshot + WebSocket?** The frontend sets `lastSeqRef = snapshot.lastSeq` before opening `/ws?since=<lastSeq>`, and ignores any ball with `seq <= lastSeqRef`.
4. **What is the difference between broadcast processing time and end-to-end latency?** Broadcast processing time (shown on the admin dashboard) only measures Node's JSON serialization + `ws.send()` loop. End-to-end delivery latency (measured by `ws-load-test.js`) includes commit-to-network-to-client receipt time.
