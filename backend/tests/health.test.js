import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import app from '../src/app.js';
import { errorHandler } from '../src/middleware/errorHandler.js';
import { notFound } from '../src/middleware/notFound.js';

describe('Backend foundation', () => {
  describe('GET /api/health', () => {
    it('returns HTTP 200', async () => {
      const response = await request(app).get('/api/health');

      expect(response.status).toBe(200);
    });

    it('returns the exact required JSON payload { "status": "ok" }', async () => {
      const response = await request(app).get('/api/health');

      expect(response.headers['content-type']).toMatch(/application\/json/);
      expect(response.body).toStrictEqual({ status: 'ok' });
      expect(Object.keys(response.body)).toEqual(['status']);
    });
  });

  describe('404 handler', () => {
    it('returns HTTP 404 for unknown API routes', async () => {
      const response = await request(app).get('/api/does-not-exist');

      expect(response.status).toBe(404);
      expect(response.body).toEqual({
        error: 'Not Found',
        message: 'Route GET /api/does-not-exist not found',
      });
    });

    it('returns HTTP 404 for unknown non-API routes', async () => {
      const response = await request(app).post('/unknown-endpoint');

      expect(response.status).toBe(404);
      expect(response.body).toMatchObject({
        error: 'Not Found',
      });
    });
  });

  describe('Centralized error middleware', () => {
    it('returns a safe 500 response without leaking internal details or stack traces', async () => {
      const testApp = express();
      testApp.get('/boom', (_req, _res, next) => {
        next(new Error('Sensitive DB connection secret leaked here'));
      });
      testApp.use(notFound);
      testApp.use(errorHandler);

      const response = await request(testApp).get('/boom');

      expect(response.status).toBe(500);
      expect(response.body).toEqual({
        error: 'Internal Server Error',
        message: 'An unexpected error occurred',
      });
      expect(response.body.stack).toBeUndefined();
      expect(JSON.stringify(response.body)).not.toContain('Sensitive DB');
    });

    it('returns a safe 400 response for malformed JSON payloads', async () => {
      const response = await request(app)
        .post('/api/health')
        .set('Content-Type', 'application/json')
        .send('{ invalid json');

      expect(response.status).toBe(400);
      expect(response.body).toEqual({
        error: 'Bad Request',
        message: 'Invalid JSON payload',
      });
    });

    it('preserves explicit 4xx client error messages', async () => {
      const testApp = express();
      testApp.get('/forbidden', (_req, _res, next) => {
        const err = new Error('Access denied');
        err.name = 'ForbiddenError';
        err.statusCode = 403;
        next(err);
      });
      testApp.use(errorHandler);

      const response = await request(testApp).get('/forbidden');

      expect(response.status).toBe(403);
      expect(response.body).toEqual({
        error: 'ForbiddenError',
        message: 'Access denied',
      });
    });
  });
});
