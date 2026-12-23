# Krikbuzz Live — API Contract

All endpoints preserve the exact mandatory evaluation paths. Base URL in development: `http://localhost:5000`.

---

## Phase 1 — Health

### `GET /api/health`
Public. Returns HTTP `200` with **exactly**:
```json
{ "status": "ok" }
```

---

## Phase 2 — Authentication & RBAC

### `POST /api/auth/signup`
Public (rate-limited: 20/15min/IP). Always creates role `fan`.

**Request:**
```json
{
  "name": "Cricket Fan",
  "email": "fan@example.com",
  "password": "FanPassword123!"
}
```
**Responses:**
- `201 Created`: `{ "token": "<JWT>", "user": { "id": "...", "name": "Cricket Fan", "email": "fan@example.com", "role": "fan" } }`
- `400 Bad Request`: invalid input / weak password (<8 chars or >72 bytes)
- `409 Conflict`: email already exists
- `429 Too Many Requests`: rate limit exceeded

### `POST /api/auth/login`
Public (rate-limited: 20/15min/IP).

**Request:**
```json
{
  "email": "fan@example.com",
  "password": "FanPassword123!"
}
```
**Responses:**
- `200 OK`: `{ "token": "<JWT>", "user": { "id": "...", "name": "Cricket Fan", "email": "fan@example.com", "role": "fan" } }`
- `400 Bad Request`: malformed payload
- `401 Unauthorized`: `{ "error": "Unauthorized", "message": "Invalid email or password" }`
- `429 Too Many Requests`: rate limit exceeded

### `GET /api/auth/me`
Protected (`Authorization: Bearer <token>`).
- `200 OK`: `{ "user": { "id": "...", "name": "...", "email": "...", "role": "fan|admin" } }`
- `401 Unauthorized`: missing, malformed, expired, invalid, or deleted-user token

---

## Phase 3 — Match Engine & Replay

### `GET /api/matches`
Public. Lists available matches (always includes `demo`).

**Response (`200 OK`):**
```json
{
  "matches": [
    {
      "id": "demo",
      "matchId": "demo",
      "matchCycle": 1,
      "title": "India vs Australia",
      "format": "T20",
      "status": "live",
      "isSimulated": true,
      "innings": 1,
      "battingTeam": "India",
      "bowlingTeam": "Australia",
      "score": {
        "runs": 45,
        "wickets": 2,
        "overs": "5.3",
        "legalBalls": 33,
        "runRate": 8.18
      },
      "target": null,
      "required": null,
      "result": null,
      "lastSeq": 35
    }
  ]
}
```

### `GET /api/matches/:id`
Public. Returns the full consistent match snapshot (`match`, `inningsStats`, `previousInningsStats`, `recentBalls`, `simulator`, `lastSeq`).
- `200 OK`: full snapshot JSON
- `404 Not Found`: unknown match ID

### `GET /api/matches/:id/balls?since=seq`
Public. Returns **every** persisted ball with integer `seq > since` in strictly ascending order. Defaults `since` to `0` when omitted.

**Request:** `GET /api/matches/demo/balls?since=100`

**Response (`200 OK`):**
```json
{
  "balls": [
    {
      "matchId": "demo",
      "matchCycle": 1,
      "seq": 101,
      "innings": 1,
      "over": 15,
      "ballNumber": 5,
      "displayOver": "15.5",
      "batter": "Virat Kohli",
      "nonStriker": "Hardik Pandya",
      "bowler": "Pat Cummins",
      "runsOffBat": 4,
      "extras": 0,
      "extrasType": "none",
      "totalRuns": 4,
      "isLegal": true,
      "isFreeHit": false,
      "isWicket": false,
      "wicketType": "none",
      "dismissedPlayer": null,
      "bowlerCreditedWicket": false,
      "cumulativeRuns": 142,
      "cumulativeWickets": 4,
      "cumulativeLegalBalls": 95,
      "runRate": 8.97,
      "commentaryStatus": "pending",
      "commentary": "FOUR! Four runs added to the total."
    }
  ]
}
```
**Errors:**
- `400 Bad Request`: non-integer, negative, decimal, or unsafe `since` value
- `404 Not Found`: unknown match ID

### `POST /api/matches/:id/simulate`
Protected (**Admin only**: `Authorization: Bearer <admin-token>`). Triggers one valid simulated delivery through the shared serialized engine.
- `201 Created`: `{ "ball": { ... }, "match": { ... } }`
- `401 Unauthorized`: missing/invalid token
- `403 Forbidden`: authenticated `fan` role
- `404 Not Found`: unknown match ID

---

## Phase 4 — Native WebSocket & Real-Time Monitoring

### `WS /ws?matchId=demo&since=seq`
Public (no JWT required). Native standard WebSocket protocol (`ws`, **not** Socket.IO).
- Defaults `since` to `0` when omitted.
- Rejects invalid `matchId` or `since` during upgrade with HTTP `400`.
- Rejects unknown matches during upgrade with HTTP `404`.
- Rejects disallowed browser `Origin` with HTTP `403` (requests with no `Origin` header are allowed for evaluation/CLI clients).

**Ball message schema (identical for live & replayed deliveries):**
```json
{
  "type": "ball",
  "matchId": "demo",
  "matchCycle": 1,
  "seq": 104,
  "innings": 1,
  "over": 5,
  "ballNumber": 3,
  "displayOver": "5.3",
  "batter": "Virat Kohli",
  "nonStriker": "Hardik Pandya",
  "bowler": "Pat Cummins",
  "runsOffBat": 4,
  "extras": 0,
  "extrasType": "none",
  "totalRuns": 4,
  "isLegal": true,
  "isFreeHit": false,
  "isWicket": false,
  "wicketType": "none",
  "dismissedPlayer": null,
  "bowlerCreditedWicket": false,
  "cumulativeRuns": 48,
  "cumulativeWickets": 2,
  "cumulativeLegalBalls": 33,
  "runRate": 8.727272727272727,
  "commentaryStatus": "pending",
  "commentary": "FOUR! Four runs added to the total.",
  "timestamp": "2026-12-23T09:23:34.594Z"
}
```

**Supplementary messages:**
- `{ "type": "sync", "matchId": "demo", "state": "live", "lastSeq": 106, "replayCount": 3 }`
- `{ "type": "match_event", "event": "over:completed|innings:completed|match:completed|cycle:started", ... }`
- `{ "type": "pong", "timestamp": "..." }` (when client sends `{ "type": "ping" }`)

### `GET /api/admin/realtime-stats`
Protected (**Admin only**: `Authorization: Bearer <admin-token>`).
- `200 OK`: `{ activeConnections, connectionsPerMatch, totalCommittedDeliveries, lastCommittedSeq, totalBroadcastBalls, totalReplayedDeliveries, reconnectionCount, slowClientDisconnects, broadcastDurationMs: { last, average, note }, simulator, uptimeSeconds }`
- `401 Unauthorized` / `403 Forbidden`

---

## Phase 5 — Predictions & Live Leaderboard

### `GET /api/matches/:id/prediction-window`
Public. Returns the server-authoritative open prediction window (`1`-based over numbering `1..20`).
```json
{
  "matchId": "demo",
  "matchCycle": 1,
  "innings": 1,
  "over": 6,
  "status": "open",
  "buckets": ["0-5", "6-10", "11+"]
}
```

### `POST /api/matches/:id/predictions`
Protected (`Authorization: Bearer <token>`). Optional header `x-match-cycle: <int>` guards against stale tabs.

**Request:**
```json
{
  "innings": 1,
  "over": 6,
  "bucket": "6-10"
}
```
**Responses:**
- `201 Created`: `{ "prediction": { "id": "...", "matchId": "demo", "matchCycle": 1, "innings": 1, "over": 6, "bucket": "6-10", "status": "pending", "points": null } }`
- `400 Bad Request`: invalid bucket, innings, over, or header
- `401 Unauthorized`: missing/invalid token
- `404 Not Found`: unknown match
- `409 Conflict`: duplicate prediction, locked/completed/future over, completed cycle, or stale `x-match-cycle`

### `GET /api/matches/:id/predictions/me`
Protected (`Authorization: Bearer <token>`). Returns authenticated fan's history and summary. Optional query filters: `matchCycle`, `innings`, `status`.

### `GET /api/matches/:id/leaderboard`
Public. Optional query params: `scope=cycle|all`, `matchCycle=<int>`, `page=1`, `limit=50`.
```json
{
  "matchId": "demo",
  "matchCycle": 1,
  "scope": "cycle",
  "leaderboard": [
    {
      "rank": 1,
      "userId": "<user-id>",
      "name": "Cricket Fan",
      "points": 43,
      "totalPredictions": 6,
      "correctPredictions": 4,
      "adjacentPredictions": 1,
      "accuracy": 66.67
    }
  ],
  "pagination": { "page": 1, "limit": 50, "total": 1 }
}
```

### `GET /api/admin/prediction-stats`
Protected (**Admin only**). Returns real counts (`totalPredictions`, `pendingPredictions`, `lockedPredictions`, `scoredPredictions`, `cancelledPredictions`, `totalPointsAwarded`, `mostPopularBucket`, `unsettledOvers`, `settlementFailures`).

### Additional WebSocket Event Types (Phase 5 — no ball `seq` assigned)
- `{ "type": "prediction_window", "matchId": "demo", "matchCycle": 1, "innings": 1, "over": 6, "status": "locked" }`
- `{ "type": "over_result", "matchId": "demo", "matchCycle": 1, "innings": 1, "over": 6, "actualRuns": 8, "actualBucket": "6-10" }`
- `{ "type": "leaderboard_update", "matchId": "demo", "matchCycle": 1 }`

---

## Phase 6 — Fan Chat & AI Moderation

### `POST /api/matches/:id/chat`
Protected (`Authorization: Bearer <token>`). Rate-limited: **5 attempts / rolling 10 seconds per user**. Strict Zod schema accepts only `{ "text": "..." }` (trimmed, `1–500` chars).

**Responses:**
- `201 Created`:
```json
{
  "message": {
    "id": "<message-id>",
    "matchId": "demo",
    "chatSeq": 101,
    "sender": { "id": "<user-id>", "name": "Cricket Fan", "role": "fan" },
    "text": "What an amazing six!",
    "createdAt": "<ISO timestamp>"
  }
}
```
- `400 Bad Request`: empty, oversized, or unsupported/spoofed fields
- `401 Unauthorized`: missing/invalid token
- `404 Not Found`: unknown match
- `422 Unprocessable Entity`: `{ "error": "MESSAGE_REJECTED", "message": "Your message does not meet the community guidelines.", "category": "harassment" }`
- `429 Too Many Requests`: `Retry-After` header + `{ "error": "RATE_LIMIT_EXCEEDED", "message": "You can send up to 5 messages every 10 seconds.", "retryAfterMs": 4000 }`
- `503 Service Unavailable`: moderation unavailable (fail closed — never auto-approved)

### `GET /api/matches/:id/chat`
Public. Approved messages only in chronological order.
- `?since=100` — recover missed messages strictly after `chatSeq` `100`
- `?before=100` — load older messages strictly before `chatSeq` `100`
- `?limit=50` — page size (`1–100`, default `50`)

### `GET /api/admin/chat-stats` & `DELETE /api/admin/chat/:messageId`
Protected (**Admin only**). Returns real moderation counts, rejection categories, Gemini request/failure counts, avg latency, rate-limit drops, and service status. `DELETE` soft-removes a message and emits `{ "type": "chat_removed", "matchId", "messageId", "chatSeq" }`.

### WebSocket Chat Event (no ball `seq` assigned)
```json
{
  "type": "chat",
  "matchId": "demo",
  "chatSeq": 101,
  "message": {
    "id": "<message-id>",
    "sender": { "id": "<user-id>", "name": "Cricket Fan", "role": "fan" },
    "text": "What an amazing six!",
    "createdAt": "<ISO timestamp>"
  }
}
```

---

## Phase 7 — AI Commentary, Grounded Match Q&A & Innings Summaries

### `POST /api/matches/:id/ask`
Protected (`Authorization: Bearer <token>`). Rate-limited (`AI_QA_RATE_LIMIT=5` per `AI_QA_RATE_WINDOW_MS=60000`).

**Request:** `{ "question": "Who is the highest run scorer in this match?" }`

**Response (`200 OK`):**
```json
{
  "answer": "Virat Kohli is the highest run scorer in this match cycle with 48 runs from 31 balls.",
  "asOfSeq": 64,
  "matchCycle": 1,
  "innings": 1,
  "grounded": true,
  "source": "ai",
  "sourceReferences": ["batting_leaders"]
}
```
Errors: `400` invalid question, `401` unauth, `404` unknown match, `429` rate limit exceeded.

### `GET /api/matches/:id/summary`
Public. Optional query params: `?matchCycle=N&innings=1|2`. Returns persisted innings summaries with **exactly three highlights** and `source: "ai" | "deterministic"`.

### `GET /api/admin/ai-stats`
Protected (**Admin only**). Returns real Gemini connection status, model, token usage, commentary job counts/backlog/coverage/avg latency, Q&A counts/refusals, and innings summary count.

### Additional WebSocket Events (Phase 7 — never modifies ball `seq`)
- `{ "type": "commentary_update", "matchId": "demo", "matchCycle": 1, "ballSeq": 105, "commentary": "...", "source": "ai" }`
- `{ "type": "innings_summary", "matchId": "demo", "matchCycle": 1, "innings": 1, "summary": "...", "highlights": ["...", "...", "..."], "source": "ai" }`
