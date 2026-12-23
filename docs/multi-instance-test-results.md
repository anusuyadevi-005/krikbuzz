# Multi-Instance Test Results

## Current Environment Status

| Test / Check | Status | Notes |
|---|---|---|
| Isolated Redis primitive unit tests (`backend/tests/distributed.test.js`) | Executed via Vitest | Uses an in-memory fake Redis client to verify Pub/Sub loop prevention, lease acquire/renew/release, fencing tokens, sliding-window rate-limit logic, fail-closed `503`, presence aggregation, and `OutboxEvent` persistence. |
| Wicket push notification tests (`backend/tests/pushNotifications.test.js`) | Executed via Vitest | Uses `MongoMemoryServer` + mocked push sender to verify ownership (`403`), key hiding, idempotent `NotificationJob`, and `404`/`410` auto-cleanup. |
| Live Docker Compose (`backend-a`, `backend-b`, `redis`, `mongo`, `nginx`) | **Not Executed (Unverified)** | Docker Desktop daemon (`npipe:////./pipe/docker_engine`) was not running and no local `redis-server` binary is installed in this environment. |
| Live 2-instance 50-client script (`backend/scripts/multi-instance-test.js`) | **Not Executed (Unverified)** | Requires live Backend A (:5000), Backend B (:5001), shared MongoDB, and Redis. |
| Live Web Push delivery (VAPID → browser push service) | **Not Executed (Unverified)** | Requires real `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` and HTTPS browser testing. |

## How to Run the Live Multi-Instance Verification (G1)

1. Start Docker Desktop.
2. Create a root `.env` from `.env.example` with a strong `JWT_SECRET`.
3. Launch the full stack:
   ```bash
   docker compose -f docker-compose.yml -f docker-compose.scale.yml up --build -d
   ```
4. Execute the 50-client cross-instance verification script (25 on `:5000` + 25 on `:5001`):
   ```bash
   node backend/scripts/multi-instance-test.js
   ```
5. Inspect the generated JSON report at `docs/reports/multi-instance-report.json`.
   Confirm:
   - `totalMissing === 0`
   - `totalDuplicates === 0`
   - `totalOutOfOrder === 0`
   - `crossInstanceReconnect.duplicatesOnB === 0`
   - `distributedRateLimitProbe.sixthAttemptRateLimited === true`
