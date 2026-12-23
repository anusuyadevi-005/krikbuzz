import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import Ball from '../src/models/Ball.js';
import InningsStats from '../src/models/InningsStats.js';
import Match from '../src/models/Match.js';
import User from '../src/models/User.js';
import { demoSimulator } from '../src/services/matchSimulator.js';

let mongoServer;
let app;

const TEST_FAN = {
  name: 'Cricket Fan',
  email: 'fan@example.com',
  password: 'FanPassword123!',
};

async function createUserDirectly({ name, email, password, role = 'fan' }) {
  const passwordHash = await bcrypt.hash(password, 10);
  return User.create({ name, email, passwordHash, role });
}

async function signupFan(overrides = {}) {
  return request(app)
    .post('/api/auth/signup')
    .send({ ...TEST_FAN, ...overrides });
}

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
  await User.syncIndexes();
});

beforeEach(async () => {
  await Promise.all([
    User.deleteMany({}),
    Match.deleteMany({}),
    Ball.deleteMany({}),
    InningsStats.deleteMany({}),
  ]);
  // Fresh app instance per test isolates in-memory rate-limit counters.
  app = createApp();
});

afterAll(async () => {
  await mongoose.disconnect();
  if (mongoServer) {
    await mongoServer.stop();
  }
});

describe('Phase 2 — Authentication & Role-Based Authorization', () => {
  describe('POST /api/auth/signup', () => {
    it('registers a fan account and returns HTTP 201 with token and safe user profile', async () => {
      const response = await signupFan({ email: '  FAN@Example.COM  ', name: '  Cricket Fan  ' });

      expect(response.status).toBe(201);
      expect(typeof response.body.token).toBe('string');
      expect(response.body.token.split('.')).toHaveLength(3);
      expect(response.body.user).toEqual({
        id: expect.any(String),
        name: 'Cricket Fan',
        email: 'fan@example.com',
        role: 'fan',
      });
      expect(response.body.user.passwordHash).toBeUndefined();
      expect(response.body.user.password).toBeUndefined();
    });

    it('stores the password strictly as a bcrypt hash and never in plaintext', async () => {
      await signupFan();
      const storedUser = await User.findOne({ email: TEST_FAN.email }).select('+passwordHash');

      expect(storedUser).not.toBeNull();
      expect(storedUser.passwordHash).not.toBe(TEST_FAN.password);
      expect(storedUser.passwordHash).toMatch(/^\$2[aby]\$/);
      expect(await bcrypt.compare(TEST_FAN.password, storedUser.passwordHash)).toBe(true);
    });

    it('always assigns default role "fan" and blocks privilege escalation', async () => {
      const response = await signupFan({ role: 'admin', isAdmin: true });

      expect(response.status).toBe(201);
      expect(response.body.user.role).toBe('fan');

      const storedUser = await User.findOne({ email: TEST_FAN.email });
      expect(storedUser.role).toBe('fan');
    });

    it('rejects duplicate emails with HTTP 409 (including normalized case differences)', async () => {
      const first = await signupFan();
      const second = await signupFan({ email: 'FAN@EXAMPLE.COM' });

      expect(first.status).toBe(201);
      expect(second.status).toBe(409);
      expect(second.body.error).toBe('Conflict');
    });

    it('handles concurrent duplicate signup requests safely with one 201 and one 409', async () => {
      const [r1, r2] = await Promise.all([signupFan(), signupFan()]);
      const statuses = [r1.status, r2.status].sort((a, b) => a - b);

      expect(statuses).toEqual([201, 409]);
      expect(await User.countDocuments({ email: TEST_FAN.email })).toBe(1);
    });

    it('rejects invalid email formats with HTTP 400', async () => {
      const response = await signupFan({ email: 'not-an-email' });

      expect(response.status).toBe(400);
      expect(response.body.error).toBe('Validation Error');
    });

    it('rejects weak passwords (< 8 chars) and passwords exceeding 72 UTF-8 bytes', async () => {
      const tooShort = await signupFan({ password: 'short' });
      const tooLong = await signupFan({ password: 'a'.repeat(73) });

      expect(tooShort.status).toBe(400);
      expect(tooLong.status).toBe(400);
    });

    it('rejects missing required fields and non-string NoSQL-style objects with HTTP 400', async () => {
      const missing = await request(app).post('/api/auth/signup').send({});
      const operatorInjection = await request(app)
        .post('/api/auth/signup')
        .send({ name: 'Mallory', email: { $ne: '' }, password: 'ValidPassword123!' });

      expect(missing.status).toBe(400);
      expect(operatorInjection.status).toBe(400);
    });
  });

  describe('POST /api/auth/login', () => {
    it('logs in with valid credentials and returns HTTP 200 with JWT and safe user profile', async () => {
      await signupFan();

      const response = await request(app).post('/api/auth/login').send({
        email: '  FAN@EXAMPLE.COM ',
        password: TEST_FAN.password,
      });

      expect(response.status).toBe(200);
      expect(typeof response.body.token).toBe('string');
      expect(response.body.user).toEqual({
        id: expect.any(String),
        name: TEST_FAN.name,
        email: TEST_FAN.email,
        role: 'fan',
      });
      expect(response.body.user.passwordHash).toBeUndefined();
    });

    it('returns identical generic HTTP 401 message for wrong password and unknown email', async () => {
      await signupFan();

      const wrongPassword = await request(app)
        .post('/api/auth/login')
        .send({ email: TEST_FAN.email, password: 'WrongPassword123!' });

      const unknownEmail = await request(app)
        .post('/api/auth/login')
        .send({ email: 'nobody@example.com', password: TEST_FAN.password });

      expect(wrongPassword.status).toBe(401);
      expect(unknownEmail.status).toBe(401);
      expect(wrongPassword.body.message).toBe(unknownEmail.body.message);
    });

    it('rejects NoSQL injection payloads in login with HTTP 400', async () => {
      await signupFan();

      const response = await request(app)
        .post('/api/auth/login')
        .send({ email: { $gt: '' }, password: { $ne: '' } });

      expect(response.status).toBe(400);
    });
  });

  describe('JWT authentication middleware & GET /api/auth/me', () => {
    it('returns safe authenticated user profile for valid Bearer token', async () => {
      const signupRes = await signupFan();
      const { token, user } = signupRes.body;

      const meRes = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${token}`);

      expect(meRes.status).toBe(200);
      expect(meRes.body).toEqual({ user });
      expect(meRes.body.user.passwordHash).toBeUndefined();
    });

    it('rejects missing or malformed Authorization headers with HTTP 401', async () => {
      const noHeader = await request(app).get('/api/auth/me');
      const wrongScheme = await request(app)
        .get('/api/auth/me')
        .set('Authorization', 'Basic abc123');
      const emptyBearer = await request(app)
        .get('/api/auth/me')
        .set('Authorization', 'Bearer ');

      expect(noHeader.status).toBe(401);
      expect(wrongScheme.status).toBe(401);
      expect(emptyBearer.status).toBe(401);
    });

    it('rejects invalid signature tokens with HTTP 401', async () => {
      const forged = jwt.sign(
        { sub: new mongoose.Types.ObjectId().toString(), role: 'admin' },
        'wrong-secret-key-not-matching-server',
        { algorithm: 'HS256', expiresIn: '1h' }
      );

      const response = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${forged}`);

      expect(response.status).toBe(401);
    });

    it('rejects expired tokens with HTTP 401', async () => {
      const user = await createUserDirectly(TEST_FAN);
      const expired = jwt.sign(
        { sub: user._id.toString(), role: user.role },
        process.env.JWT_SECRET,
        { algorithm: 'HS256', expiresIn: -10 }
      );

      const response = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${expired}`);

      expect(response.status).toBe(401);
    });

    it('rejects tokens belonging to deleted users with HTTP 401', async () => {
      const signupRes = await signupFan();
      await User.findByIdAndDelete(signupRes.body.user.id);

      const response = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${signupRes.body.token}`);

      expect(response.status).toBe(401);
    });
  });

  describe('Role-based authorization (POST /api/matches/:id/simulate)', () => {
    it('rejects unauthenticated requests with HTTP 401', async () => {
      const response = await request(app).post('/api/matches/demo/simulate');

      expect(response.status).toBe(401);
    });

    it('rejects authenticated fan users with HTTP 403 (ignoring spoofed body role)', async () => {
      const fanRes = await signupFan();

      const response = await request(app)
        .post('/api/matches/demo/simulate')
        .set('Authorization', `Bearer ${fanRes.body.token}`)
        .send({ role: 'admin' });

      expect(response.status).toBe(403);
      expect(response.body.error).toBe('Forbidden');
    });

    it('allows authenticated admin past RBAC boundary and persists a simulated delivery', async () => {
      await demoSimulator.ensureInitialized();
      await createUserDirectly({
        name: 'Match Admin',
        email: 'admin@example.com',
        password: 'AdminPassword123!',
        role: 'admin',
      });

      const loginRes = await request(app).post('/api/auth/login').send({
        email: 'admin@example.com',
        password: 'AdminPassword123!',
      });

      expect(loginRes.status).toBe(200);
      expect(loginRes.body.user.role).toBe('admin');

      const response = await request(app)
        .post('/api/matches/demo/simulate')
        .set('Authorization', `Bearer ${loginRes.body.token}`);

      expect(response.status).toBe(201);
      expect(response.body.ball.seq).toBe(1);
      expect(response.body.match.lastSeq).toBe(1);
    });
  });

  describe('Authentication rate limiting', () => {
    it('returns HTTP 429 once the auth rate limit is exceeded', async () => {
      const limitedApp = createApp({ authRateLimit: { windowMs: 60_000, max: 3 } });

      for (let i = 0; i < 3; i += 1) {
        const res = await request(limitedApp)
          .post('/api/auth/login')
          .send({ email: 'missing@example.com', password: 'SomePassword123!' });
        expect(res.status).toBe(401);
      }

      const blocked = await request(limitedApp)
        .post('/api/auth/login')
        .send({ email: 'missing@example.com', password: 'SomePassword123!' });

      expect(blocked.status).toBe(429);
      expect(blocked.body.error).toBe('Too Many Requests');
    });
  });

  describe('Phase 1 health endpoint compatibility', () => {
    it('keeps GET /api/health returning HTTP 200 with exactly { "status": "ok" }', async () => {
      const response = await request(app).get('/api/health');

      expect(response.status).toBe(200);
      expect(response.body).toStrictEqual({ status: 'ok' });
    });
  });
});
