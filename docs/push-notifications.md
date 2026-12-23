# Wicket Web Push Notifications

## Architecture

- **Library:** `web-push` with VAPID authentication (`backend/src/services/pushService.js`).
- **Models:**
  - `PushSubscription` (`endpoint` unique, `userId`, `matchId`, `keys`, `enabled`, `lastNotificationAt`).
  - `NotificationJob` (unique compound index on `{ matchId, ballSeq, subscriptionId }`, 14-day TTL) preventing duplicate dispatch attempts across instances.
- **API Endpoints (`backend/src/routes/notification.routes.js`):**
  - `GET /api/notifications/public-key` — public VAPID key (never exposes private key).
  - `POST /api/notifications/subscribe` — authenticated opt-in; enforces ownership (`403` if endpoint belongs to another user).
  - `DELETE /api/notifications/subscribe` — authenticated opt-out; ownership enforced (`403`).
  - `GET /api/notifications/preferences` — authenticated user preferences without returning raw keys or endpoint URLs.

## Setup (VAPID Keys)

Generate a key pair locally (never commit keys):

```bash
node backend/scripts/generate-vapid-keys.js
```

Add the output to `backend/.env` (or root `.env` for Docker Compose):

```env
PUSH_NOTIFICATIONS_ENABLED=true
VAPID_PUBLIC_KEY=<generated-public-key>
VAPID_PRIVATE_KEY=<generated-private-key>
VAPID_SUBJECT=mailto:your-email@example.com
```

## Safety & Delivery Semantics

- **Deliberate Opt-In:** `WicketAlertsToggle.jsx` calls `Notification.requestPermission()` only after a user clicks **Enable Wicket Alerts**.
- **Non-Blocking Dispatch:** Wicket notifications run via `setImmediate` in bounded batches of `10` so scoring and WebSocket broadcasts are never delayed.
- **Expired Subscriptions:** Push endpoints returning HTTP `404` or `410` are automatically deleted from MongoDB and recorded as `expired` in `NotificationJob`.
- **Delivery Guarantee:** External browser push services provide best-effort **at-least-once / unreliable** delivery; the app never claims strict exactly-once OS notification delivery.
- **Local Verification Note:** Automated unit/integration tests verify subscription ownership, payload formatting, idempotent `NotificationJob` creation, and `404`/`410` cleanup using a mocked sender. Live end-to-end delivery to real Chrome/Firefox/Edge push services requires real VAPID keys and HTTPS.
