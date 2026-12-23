# Architecture Summary (Submission)

See full technical details in [docs/architecture.md](../architecture.md), [docs/redis-architecture.md](../redis-architecture.md), and [docs/scaling-100k.md](../scaling-100k.md).

```mermaid
flowchart LR
  User["React PWA Client<br/>(Vercel / HTTPS)"]
  LB["Nginx / L7 LB<br/>(WS Upgrade)"]
  A["Backend A (:5000)<br/>Node + Express + ws"]
  B["Backend B (:5001)<br/>Node + Express + ws"]
  Mongo[("MongoDB Replica Set<br/>Authoritative Truth")]
  Redis[("Redis<br/>Pub/Sub + Locks + Lua")]
  Gemini["Gemini API<br/>(Moderation / Commentary / Q&A)"]

  User -- "HTTPS / WSS" --> LB
  LB --> A
  LB --> B
  A --> Mongo
  B --> Mongo
  A <--> Redis
  B <--> Redis
  A -- "Async non-blocking" --> Gemini
```

**Core Guarantees:**
1. **Commit before broadcast:** MongoDB persists every `Ball` and scoreboard state update before emitting locally or publishing to Redis.
2. **Race-safe WebSocket replay:** Clients register in `replaying` mode before reading MongoDB history, buffer incoming live events, drain in ascending `seq` order, and flip to `live` synchronously.
3. **Zero split-brain simulation:** Redis `SET NX PX` lease + monotonic `INCR` fencing token persisted on `Match.leaderFenceToken`.
4. **AI never blocks scoring:** Commentary runs asynchronously in a bounded leased worker queue; Q&A validates against authoritative MongoDB aggregates.
