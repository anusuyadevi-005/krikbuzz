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

## Reserved Future Endpoints

- `WS /ws?matchId=demo&since=seq` (Phase 4)
- `POST /api/matches/:id/predictions` (Phase 5)
- `GET /api/matches/:id/leaderboard` (Phase 5)
- `POST /api/matches/:id/chat` (Phase 6)
- `POST /api/matches/:id/ask` (Phase 6)
