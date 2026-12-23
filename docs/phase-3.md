# Phase 3 Walkthrough — Cricket Match Engine & Ball Simulator

This guide explains every part of **Phase 3** in beginner-friendly language so you can walk evaluators through your scoring rules, MongoDB consistency strategy, sequence guarantees, and event-driven architecture.

---

## 1. What the Cricket Simulator Does & Why No External API Is Needed

Krikbuzz Live runs an **always-live simulated T20 match** (`India vs Australia`, public ID: `demo`) using a built-in weighted probability engine in `backend/src/engine/`.
- **Why no external cricket API?** External live APIs require paid keys, rate limits, and wait on real-world match schedules. A self-contained simulator guarantees the demo is live 24/7 for automated evaluation, the 50-client WebSocket benchmark, and technical walkthroughs.
- The UI and API explicitly label it as a **Simulated Match** (`isSimulated: true`).

---

## 2. Data Model (Why Three Collections?)

Instead of pushing an infinite array of balls into a single `Match` document (which would eventually hit MongoDB's 16 MB limit!), we use three focused collections:

| Collection / Model | Purpose | Document Size |
| --- | --- | --- |
| `matches` (`Match.js`) | Single authoritative snapshot for `demo` (current score, crease players, free-hit flag, `lastSeq`, `matchCycle`, result). | Fixed, tiny |
| `balls` (`Ball.js`) | Immutable append-only delivery log. Unique compound index on `{ matchId: 1, seq: 1 }`. | Small fixed docs (infinite history) |
| `innings_stats` (`InningsStats.js`) | Per-`(matchId, matchCycle, innings)` scorecard (batting, bowling, extras, FOW, partnership). | Strictly bounded (≤ 11 batters, ≤ 11 bowlers, ≤ 10 wickets) |

This keeps `GET /api/matches/demo` super fast (**O(1)** scorecard lookup) while `GET /api/matches/demo/balls?since=seq` streams exact immutable history from the indexed `balls` collection.

---

## 3. Pure Scoring Engine (`backend/src/engine/scoringEngine.js`)

The scoring engine has **zero** Express or Mongoose imports, making it fast and trivial to unit-test with deterministic seeded randomness (`createSeededRng(seed)` in `rng.js`).

### Legal vs. Illegal Deliveries
- **Legal deliveries** (`dot`, `1/2/3/4/6`, `bye`, `leg-bye`, normal `wicket`): increment `legalBalls` by `1` (6 legal balls = 1 over).
- **Illegal deliveries** (`wide`, `no-ball`): **do NOT** increment `legalBalls`. Extras add to team runs and bowler conceded runs; batter runs exclude extras.

### Overs Formula (Integer Math Only)
```js
const completedOvers = Math.floor(legalBalls / 6);
const remainingBalls = legalBalls % 6;
const overs = `${completedOvers}.${remainingBalls}`;
```
Examples: `0 → "0.0"`, `5 → "0.5"`, `6 → "1.0"`, `17 → "2.5"`, `120 → "20.0"`. We never store or add overs as floats like `2.5 + 0.1`.

### Run Rate Formula
```js
const runRate = legalBalls > 0 ? (totalRuns * 6) / legalBalls : 0;
```
Stored unrounded for accuracy; rounded to 2 decimal places strictly for display.

### Key Rules Supported
- **Strike rotation:** Rotates on odd *completed running runs* (never on penalty wide/no-ball runs!) and at the end of every completed over.
- **Free hit after no-ball:** Sets `isFreeHit = true`. Wides carry it forward; the next legal delivery clears it. On a no-ball or free hit, `bowled`, `caught`, and `lbw` are forbidden—only `run-out` is valid.
- **Bowler fairness:** Bowlers cannot bowl consecutive overs and are capped at **4 overs (24 legal balls)** per T20 innings. Each squad carries 6 bowlers (24 overs capacity).
- **Byes/Leg-byes & Run-outs:** Byes and leg-byes are excluded from `runsConceded` (and don't spoil a maiden over!). `run-out` wickets are **never** credited to the bowler.
- **Innings & match completion:** Ends at 120 legal balls, 10 wickets, or chase target reached (`innings1Runs + 1`). Computes exact win margin (runs or wickets) or explicit **Match Tied** result.

### Current Rule Limitations (Honest Scope)
- No Super Overs for tied matches (ties are explicitly recorded as tied results).
- No DLS weather adjustments, retired hurt, mankading, obstructing the field, hit wicket, or stumping dismissal labels.
- Specific fielder names are not invented for catches (`caught b <bowler>`).
- Deterministic descriptions are fact-only (Gemini AI commentary arrives asynchronously in a future phase).

---

## 4. Sequence Numbers & Atomic Consistency

Every delivery gets a strictly increasing integer `seq` (`1, 2, 3, ...`) stored on both `Ball` and `Match.lastSeq`.
- **Never resets** across innings, match cycles, or backend restarts.
- **Unique compound index** `{ matchId: 1, seq: 1 }` prevents duplicates at the database layer.
- **Single-instance serialization:** `MatchSimulator._runSerialized()` queues automatic ticks and admin `POST /api/matches/:id/simulate` requests strictly one at a time.
- **Dual-mode atomic writes:**
  - On **replica sets (e.g., MongoDB Atlas)**: wraps `Ball.create`, `InningsStats`, and `Match` inside a real ACID multi-document **MongoDB transaction** (`session.withTransaction`).
  - On **standalone MongoDB** (local single-node / `mongodb-memory-server`): writes `Ball` first (enforcing unique `seq`), updates `InningsStats` and `Match` (optimistic check on `lastSeq`), and executes **compensating rollback deletes/restores** if any downstream write fails.
- **Crash recovery:** On startup, `ensureInitialized()` reconciles `Match.lastSeq` against the highest persisted `Ball.seq` so a sequence number is never reused.

---

## 5. Event-Driven Architecture (Preparing for Phase 4 WebSockets)

After persistence **succeeds**, `MatchSimulator` emits events via `backend/src/services/eventBus.js` (`safeEmit` wraps every listener in `try/catch` so a broken listener can never corrupt match data):
- `ball:created` — carries `{ type: 'ball', matchId, matchCycle, innings, over, seq, ball, scoreboard, status, target, result }`
- `over:completed` — triggers future Phase 5 prediction scoring
- `innings:completed`
- `match:completed`
- `cycle:started`

In Phase 3, the frontend uses **temporary HTTP polling (~2 seconds)** with an in-flight guard. In Phase 4, a native `ws` server will subscribe to `eventBus` to push committed events in under 1 second.

### Multi-Instance Scaling Note
Currently the simulator enforces one timer per Node process (`start()` is idempotent). Before running multiple backend instances behind a load balancer, add **Redis distributed locking / leader election** so only one instance drives `demo` while all instances broadcast via Redis Pub/Sub.

---

## 6. Historical Replay Scalability Note

`GET /api/matches/:id/balls?since=seq` uses the `{ matchId: 1, seq: 1 }` index and returns **all** balls with `seq > since` in ascending order without silent truncation (matching the evaluation contract). Over very long-running deployments, an archival/cursor-streaming strategy can preserve the contract while capping memory usage.

---

## 7. Technical Walkthrough Questions & Short Answers

1. **Why recursive `setTimeout` instead of `setInterval`?** If one database write takes longer than 2.5s, `setInterval` stacks overlapping ticks. Recursive `setTimeout` schedules the next tick only after the previous one completes (plus our mutex blocks concurrent admin requests).
2. **Why store `lastSeq` in MongoDB instead of a JS variable?** An in-memory counter resets to `0` on every restart or crash. Persisting `lastSeq` plus a unique `(matchId, seq)` index guarantees strict monotonicity forever.
3. **What happens if a database write fails halfway through?** On a replica set (Atlas), the transaction aborts automatically. On standalone MongoDB, compensating rollback deletes the orphan ball and restores stats. In **both** cases, `eventBus.safeEmit` is never called.
4. **Why don't wides/no-balls increment `legalBalls` or rotate strike for the penalty run?** Under cricket laws, wides and no-balls must be re-bowled, and batters only cross ends on completed running runs.
5. **How does the frontend avoid overlapping polling requests?** `useLiveMatch` keeps an `inFlightRef` boolean and skips a tick if the previous `fetch` has not resolved yet, and clears the interval on unmount.
