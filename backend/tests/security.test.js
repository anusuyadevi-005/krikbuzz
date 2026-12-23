import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { validateProductionEnv } from '../src/config/env.js';

describe('Phase 10 — Security, Readiness & Production Env Hardening', () => {
  const app = createApp({ enableGlobalRateLimit: false });

  it('GET /api/health still returns exact {"status":"ok"}', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
    expect(Object.keys(res.body)).toEqual(['status']);
  });

  it('GET /api/ready reports dependency readiness without leaking secrets', async () => {
    const res = await request(app).get('/api/ready');
    expect([200, 503]).toContain(res.status);
    expect(res.body).toHaveProperty('status');
    expect(res.body).toHaveProperty('dependencies.mongodb');
    expect(res.body).toHaveProperty('dependencies.redis');
    const serialized = JSON.stringify(res.body);
    expect(serialized).not.toMatch(/JWT_SECRET|MONGODB_URI|GEMINI_API_KEY|REDIS_URL/);
  });

  it('sets Helmet security headers on API responses', async () => {
    const res = await request(app).get('/api/health');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-dns-prefetch-control']).toBeDefined();
    expect(res.headers['x-frame-options']).toBeDefined();
  });

  it('rejects disallowed cross-origin requests with HTTP 403', async () => {
    const res = await request(app)
      .get('/api/health')
      .set('Origin', 'https://evil-attacker.example');
    expect(res.status).toBe(403);
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('rejects malformed JSON bodies cleanly without stack traces', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .set('Content-Type', 'application/json')
      .send('{bad-json');
    expect(res.status).toBe(400);
    expect(res.body.stack).toBeUndefined();
  });

  it('rejects oversized JSON payloads (> 1mb) safely', async () => {
    const huge = 'a'.repeat(1_200_000);
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: 'a@b.com', password: huge });
    expect([400, 413]).toContain(res.status);
  });

  it('validateProductionEnv detects missing values without exposing secrets', () => {
    const result = validateProductionEnv();
    expect(result).toHaveProperty('ok');
    expect(Array.isArray(result.missing)).toBe(true);
    expect(Array.isArray(result.warnings)).toBe(true);
  });
});
