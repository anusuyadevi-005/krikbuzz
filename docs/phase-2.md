# Phase 2 Walkthrough — Authentication & Role-Based Authorization

This guide explains every concept, security decision, and file added in **Phase 2** in plain, beginner-friendly language so you can confidently explain your implementation during the 20-minute technical walkthrough.

---

## 1. Authentication vs. Authorization

| Concept | Question It Answers | Example in Krikbuzz Live | Status Code on Failure |
| --- | --- | --- | --- |
| **Authentication (AuthN)** | *"Who are you?"* | Verifying your email/password at login or verifying your `Bearer` JWT on `/api/auth/me` | `401 Unauthorized` |
| **Authorization (AuthZ)** | *"What are you allowed to do?"* | Checking that your account role is `admin` before allowing `POST /api/matches/demo/simulate` | `403 Forbidden` |

---

## 2. How User Accounts Are Stored in MongoDB (`backend/src/models/User.js`)

Each document in the `users` collection stores:
- `_id` — unique MongoDB ObjectId (exposed to the API as `id`).
- `name` — trimmed string (`2–100` characters).
- `email` — trimmed, lowercased, validated, **unique**, and **indexed**. Normalizing emails prevents `Fan@Example.com` and `fan@example.com` from registering as two different users.
- `passwordHash` — bcrypt hash of the password, marked `select: false` so normal Mongoose queries **never** accidentally pull it from the database.
- `role` — strictly `'fan'` or `'admin'`, defaulting to `'fan'`.
- `createdAt` / `updatedAt` — managed automatically via `timestamps: true`.

The helper method `user.toPublicJSON()` returns only `{ id, name, email, role }`.

---

## 3. How Signup Works (`POST /api/auth/signup`)

1. **Rate limit check:** `authRateLimiter` prevents automated bots from spamming signups (`429 Too Many Requests`).
2. **Strict Zod validation:** `signupSchema` trims `name`, trims & lowercases `email`, verifies email format, requires password ≥ 8 chars and ≤ 72 UTF-8 bytes, and rejects non-string inputs (blocking NoSQL operator objects like `{ "$ne": "" }`). Unknown extra fields like `role: "admin"` are stripped.
3. **Password hashing:** `bcryptjs` generates a random salt and hashes the password (`12` rounds in dev/prod).
4. **Forced default role:** The controller explicitly writes `role: 'fan'` to MongoDB. Even if someone tampers with the JSON body, they cannot register as an admin.
5. **Concurrent duplicate safety:** MongoDB's unique index throws error code `11000` if two identical signup requests arrive at the exact same millisecond. We catch `11000` and return HTTP `409 Conflict`.
6. **Instant JWT:** Returns HTTP `201` with `{ token, user }`.

---

## 4. How Login Works (`POST /api/auth/login`)

1. **Rate limit & Zod validation:** Blocks excessive attempts (`429`) and malformed payloads (`400`).
2. **Explicit hash query:** Calls `User.findOne({ email }).select('+passwordHash')` so the hash is available only during login verification.
3. **Anti-enumeration protection:**
   - If the email doesn't exist, we still run `performDummyPasswordCheck(password)` so response timing looks similar to a wrong password.
   - Both missing email and wrong password return the **exact same** generic HTTP `401` message: `"Invalid email or password"`.
4. **Password verification:** `bcrypt.compare(plainPassword, user.passwordHash)` safely compares the password without ever decrypting anything.
5. **Signed JWT:** Returns HTTP `200` with `{ token, user }`.

---

## 5. What bcrypt Is (and Why We Enforce 72 Bytes)

**bcrypt** is a slow, adaptive one-way password hashing algorithm.
- **One-way:** You cannot reverse a hash back into the password.
- **Salted:** Every user gets a unique random salt embedded in the hash, so two fans using the same password get completely different hashes.
- **Work factor (`12` rounds):** Deliberately takes a fraction of a second, making brute-force guessing very expensive for attackers.
- **72-byte limit:** bcrypt internally ignores bytes past 72 UTF-8 bytes. Checking `Buffer.byteLength(password, 'utf8') <= 72` prevents surprising truncation bugs (especially with emojis or accented characters).

---

## 6. What a JWT Is & How Bearer Tokens Work

A **JSON Web Token (JWT)** has three base64url-encoded parts separated by dots:

```text
<header>.<payload>.<signature>
```

- **Header:** Declares algorithm `HS256` and token type `JWT`.
- **Payload:** Contains non-secret claims: `{ sub: "<userId>", role: "fan", iat, exp }`. Note: JWT payloads are **signed, not encrypted**—anyone can decode them, so we never put passwords or secrets inside!
- **Signature:** Created using the server's secret `JWT_SECRET`. If anyone alters a single character (like changing `role` from `"fan"` to `"admin"`), the signature verification fails immediately.

Clients send the token on every protected HTTP request using the header:

```http
Authorization: Bearer <token>
```

---

## 7. How Middleware Protects Endpoints (`backend/src/middleware/auth.js`)

### `authenticate`
1. Extracts the strict `Bearer <token>` header (missing/malformed → `401`).
2. Ensures `JWT_SECRET` is configured (no hardcoded fallback!).
3. Calls `jwt.verify(token, secret, { algorithms: ['HS256'] })` — pinning `algorithms` prevents algorithm-confusion attacks.
4. Validates `payload.sub` is a real MongoDB ObjectId.
5. Queries `User.findById(payload.sub)` — so if a user was **deleted** or their role changed in MongoDB, the old token is rejected or uses the fresh DB role.
6. Attaches safe profile to `req.user` (never trusts `userId` or `role` sent in `req.body`).

### `requireRole('admin')`
Runs **after** `authenticate`. If `req.user.role` is not `'admin'`, returns HTTP `403 Forbidden`.

Example authorization boundary: `POST /api/matches/:id/simulate`
- No token → `401 Unauthorized`
- Valid fan token → `403 Forbidden`
- Valid admin token → `501 Not Implemented` (simulation arrives in Phase 3)

---

## 8. Fan vs. Admin & Secure Admin Creation

- **Fan:** Views live matches, submits predictions, views leaderboards, chats, asks AI questions.
- **Admin:** All fan permissions + admin dashboard + match simulation controls (Phase 3+).
- **How admins are created:** Run `npm run seed:admin` locally using `ADMIN_NAME`, `ADMIN_EMAIL`, and `ADMIN_PASSWORD` in `backend/.env`. The script is idempotent, never prints secrets, and refuses to silently promote an existing fan account.

---

## 9. How the Frontend Restores Sessions (`AuthContext.jsx` + `api.js`)

1. On signup/login, the API returns `{ token, user }`.
2. `AuthContext` saves **only the JWT string** in `localStorage` under `krikbuzz_auth_token` (never the password).
3. On every subsequent API request, `apiRequest()` automatically attaches `Authorization: Bearer <token>`.
4. On page reload, `AuthContext` calls `GET /api/auth/me` using the saved token:
   - Valid → restores `user` in React state.
   - Expired / invalid / deleted user (`401`) → clears the stored token immediately and redirects protected pages to `/login`.
5. `ProtectedRoute` redirects unauthenticated users to `/login` and unauthorized roles (e.g., a fan visiting `/admin`) to `/unauthorized`. Remember: frontend route guards are for **UX only** — real security lives in the backend middleware.

---

## 10. Security Tradeoffs (`localStorage` vs. `HttpOnly` Cookies)

The external evaluation API contract requires `Authorization: Bearer <token>` JWT authentication. Storing the JWT in `localStorage` makes Bearer token attachment simple and cross-origin-friendly (Vercel frontend + separate WS backend).

- **Risk:** If an attacker achieved XSS (injecting malicious JavaScript), they could read `localStorage`.
- **Mitigations:** We store no passwords, keep tokens short-lived (`JWT_EXPIRES_IN=1d`), verify every token on the backend against MongoDB, use Helmet headers, and rely on React's automatic output escaping (no `dangerouslySetInnerHTML`).
- **Alternative for non-Bearer apps:** `HttpOnly; Secure; SameSite` cookies prevent JS token reads, with CSRF protection.

---

## 11. Likely Technical Walkthrough Questions & Short Answers

1. **What stops a user from sending `{ "role": "admin" }` during signup?**
   Both Zod (`signupSchema` strips unknown properties) **and** our controller explicitly hardcoding `role: 'fan'` when calling `User.create(...)`.
2. **Why return `401` with the same message for wrong email and wrong password?**
   To prevent account enumeration (attackers discovering which email addresses are registered).
3. **Why query MongoDB inside `authenticate` middleware if the JWT already has `role`?**
   To reject tokens belonging to deleted users and always use the user's current role from the database rather than a stale token claim.
4. **Why catch MongoDB error code `11000` instead of only calling `User.findOne()` first?**
   Two simultaneous requests can both pass `findOne()` before either inserts. The unique index + catching `11000` eliminates that race condition atomically.
5. **What happens if `JWT_SECRET` is compromised?**
   Attackers could forge valid tokens for any user. Rotating `JWT_SECRET` immediately invalidates all previously issued tokens.
6. **Why do automated tests use `mongodb-memory-server`?**
   It runs a real isolated MongoDB instance in memory per test run, testing unique indexes, `11000` races, and Mongoose validation without ever touching development or production data.
