# Progressive Web App (PWA) & Offline Scorecard

## Implementation Overview

- **Plugin:** `vite-plugin-pwa` configured in `frontend/vite.config.js` using `strategies: 'injectManifest'`.
- **Service Worker:** `frontend/src/sw.js` (compiled to `dist/sw.js`).
- **Icons:** Original generated PNG icons in `frontend/public/icons/`:
  - `icon-192.png`
  - `icon-512.png`
  - `icon-maskable-512.png`
- **Offline Fallback Page:** `frontend/public/offline.html` served when navigation fails offline with no cached route.
- **Install UI:** `frontend/src/components/PwaInstallButton.jsx` listens to `beforeinstallprompt` and hides itself when unsupported or already installed.

## Safe Caching Strategy

| Route / Resource | Strategy | Rationale |
|---|---|---|
| Static app shell (`JS`, `CSS`, `HTML`, icons) | Precache (`precacheAndRoute`) | Instant startup & offline shell |
| Images / fonts | `CacheFirst` | Immutable static media |
| `GET /api/matches`, `GET /api/matches/:id` | `NetworkFirst` | Prefer fresh data; fall back to cached public snapshot |
| `/api/auth/*`, `/api/admin/*`, `/api/notifications/*` | `NetworkOnly` | Sensitive auth/admin/subscription data must never be cached |
| `/predictions`, `/chat`, `/ask`, `/ws` | `NetworkOnly` | Transactional, rate-limited, or live streams |

## IndexedDB Offline Scorecard (`frontend/src/utils/offlineStore.js`)

- Stores **only the last successfully synchronized public match scorecard** (`matchId`, `snapshot`, `lastSeq`, `matchCycle`, `syncedAt`).
- **Never stores** JWT tokens, passwords, private chat history, AI prompts, or admin metrics.
- When offline or initial fetch fails, `useMatchWebSocket` loads the cached snapshot and sets `isOfflineSnapshot = true`.
- `LiveMatchPage.jsx` displays an explicit warning banner: `Offline — Last synced <timestamp>. Cached public scorecard shown (not live).`
- Prediction submission, Fan Chat, and Ask the Match are disabled while offline to avoid pretending actions succeeded.

## Verification Status

- Production build (`npm run build`) verifies `dist/sw.js` and `dist/manifest.webmanifest` generation.
- Full Lighthouse PWA installability, offline reload in DevTools, and iOS/Android home-screen behavior require manual browser testing on an HTTPS origin (or `localhost`).
