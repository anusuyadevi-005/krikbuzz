# Phase 5 Walkthrough — Predictions & Live Leaderboard

This guide explains how **Krikbuzz Live** handles next-over predictions, race-safe window locking, idempotent over settlement, restart recovery, and live leaderboard ranking in beginner-friendly language.

---

## 1. Prediction Buckets & Exact Scoring Matrix

All over totals include **every run scored in the over** (bat runs + wides + no-balls + byes + leg-byes).

| Bucket | Runs Scored |
| --- | --- |
| `0-5` | 0 to 5 runs |
| `6-10` | 6 to 10 runs |
| `11+` | 11 or more runs |

| Actual \ Predicted | `0-5` | `6-10` | `11+` |
| --- | ---: | ---: | ---: |
| `0-5` | **10** | **3** | 0 |
| `6-10` | **3** | **10** | **3** |
| `11+` | 0 | **3** | **10** |

The pure function `scorePrediction(predicted, actual)` in `backend/src/engine/predictionScoring.js` computes distance between bucket indexes (`0 → 10 pts`, `1 → 3 pts`, `2 → 0 pts`).

---

## 2. Over Numbering & Prediction Windows

- Internally, the cricket engine stores `Ball.over` as **0-based** (`0..19`).
- Publicly, all prediction & leaderboard APIs use **1-based** over numbers (`1..20`).
- **Pre-over window:** Before any delivery of Over `1` occurs, Over `1` is open.
- **Rolling window:** As soon as the **first delivery** (including an illegal **wide or no-ball**!) of Over `K` is committed, Over `K` locks immediately and Over `K+1` opens (for `K < 20`).
- Once Over `20` starts or the match completes, the window is `closed`.

---

## 3. Sequence Diagram: Submission, Locking & Settlement

```mermaid
sequenceDiagram
    participant F as Fan Browser
    participant API as Express API
    participant Lock as Per-Match Mutex
    participant DB as MongoDB
    participant Sim as MatchSimulator
    participant WS as WebSocket Hub

    F->>API: POST /api/matches/demo/predictions { innings:1, over:6, bucket:"6-10" }
    API->>Lock: Acquire simulator lock (runWithLock)
    Lock->>DB: Verify match live, over 6 has 0 deliveries
    DB-->>Lock: OK (window open)
    Lock->>DB: Insert Prediction (unique index: userId+matchId+cycle+innings+over)
    Lock-->>API: Release lock
    API-->>F: 201 Created { prediction }

    Sim->>Lock: Next delivery (Over 6 ball 1, incl. wide/no-ball)
    Lock->>DB: Commit Ball + Match + InningsStats
    Lock-->>WS: emit ball:created (instant broadcast!)
    Note over API: setImmediate (non-blocking)
    API->>DB: Lock pending Over 6 predictions
    API-->>WS: emit prediction_window (over 6 locked, over 7 open)

    Sim->>DB: Commit Over 6's 6th legal ball
    API->>DB: Upsert OverResult + atomically score pending/locked predictions
    API-->>WS: emit over_result & leaderboard_update
    WS-->>F: Refresh leaderboard & prediction history
```

---

## 4. Concurrency Control & Duplicate Prevention

1. **Duplicate prevention:** A MongoDB **unique compound index** on `{ userId, matchId, matchCycle, innings, over }` atomically rejects concurrent duplicate submissions (`11000` → HTTP `409 Conflict`).
2. **Submission vs. over-start race:** Both `POST /api/matches/:id/predictions` and `MatchSimulator` acquire the **exact same per-match mutex** (`demoSimulator.runWithLock`). Therefore, either the prediction commits strictly *before* Over `K`'s first delivery or strictly *after* (returning `409`).
3. **Stale frontend safety:** Clients optionally send `x-match-cycle` so a stale tab cannot submit into a newly rolled-over match cycle (`409`).
4. **Never trust the client:** `userId` comes strictly from `req.user.id`; Zod strips spoofed `points`, `status`, and `actualRuns`.

*(Multi-instance note: replace the in-process mutex with a Redis distributed lock or MongoDB versioned transaction when scaling beyond one backend instance.)*

---

## 5. Idempotent Settlement, Incomplete Overs & Restart Recovery

- **Idempotency:** Each settled prediction uses a conditional atomic update (`status: { $in: ['pending', 'locked'] }`), and `OverResult` tracks `settlementStatus: 'settled'`. Running settlement multiple times **never** awards points twice.
- **Incomplete-over rule (explicitly documented):** If an innings ends mid-over (`legalBalls < 6`, e.g., all out or chase won), `OverResult` is saved as `completionStatus: 'incomplete'`, and predictions for that incomplete over and any unplayed future overs are marked `cancelled` (`0` points, excluded from accuracy denominator).
- **Restart recovery:** On startup, `recoverUnsettledOvers('demo')` retries any `pending`/`failed` `OverResult` rows and scans `balls` for any completed over missing a settled `OverResult`.
- **Zero broadcast slowdown:** Locking and settlement listeners run via `setImmediate(...)` so the synchronous `MatchWebSocketHub` ball broadcast always fires first.

---

## 6. Leaderboard Ranking & Accuracy

Aggregated directly from persisted `scored` predictions (never exposes email or password hashes):
- **Ranking:** `points DESC` → `correctPredictions DESC` → `userId ASC` (deterministic tie-break).
- **Accuracy:** `(correctPredictions / scoredPredictions) * 100` (excludes `pending`, `locked`, and `cancelled`).
- Default scope is the active `matchCycle`; `?scope=all` returns all-time rankings across cycles.

---

## 7. Walkthrough Questions & Short Answers

1. **Why not calculate points on the frontend?** Anyone can modify browser JavaScript or spoof requests. Official points must always come from committed backend `Ball` documents.
2. **What happens if two identical prediction clicks arrive at the exact same millisecond?** MongoDB's unique compound index accepts only one insert (`201`) and throws error `11000` on the other (`409`).
3. **Why lock on the first *delivery* instead of the first *legal* delivery?** A wide or no-ball already reveals live runs and momentum in that over—leaving the window open would let fans bet unfairly with partial information.
4. **How do you guarantee prediction settlement won't double-award points?** `OverResult` records settlement state AND each `Prediction` update filters on `status IN ['pending', 'locked']`.
