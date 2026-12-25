import { Router } from 'express';
import mongoose from 'mongoose';
import { redisManager } from '../config/redis.js';
import { createAdminRouter } from './admin.routes.js';
import { createAuthRouter } from './auth.routes.js';
import healthRouter from './health.routes.js';
import { createMatchRouter } from './match.routes.js';
import notificationRouter from './notification.routes.js';

/**
 * Creates the root /api router.
 */
export function createApiRouter(options = {}) {
  const router = Router();

  // Mandatory Phase 1 endpoint: GET /api/health (exact { "status": "ok" })
  router.use('/health', healthRouter);

  // Separate readiness probe (never alters mandatory /api/health contract or leaks secrets)
  router.get('/ready', (_req, res) => {
    const mongoReady = mongoose.connection.readyState === 1;
    const redisReady = !redisManager.enabled || redisManager.isReady();
    const ready = mongoReady && redisReady;

    return res.status(ready ? 200 : 503).json({
      status: ready ? 'ready' : 'not_ready',
      dependencies: {
        mongodb: mongoReady ? 'connected' : 'disconnected',
        redis: !redisManager.enabled
          ? 'disabled'
          : redisManager.isReady()
            ? 'connected'
            : 'disconnected',
      },
    });
  });

  // Fast-fail 503 guard for DB-backed routes when MongoDB is disconnected
  // (prevents 10s Mongoose buffering timeouts while keeping /api/health, /api/ready, and 404s intact).
  const requireDatabase = (req, res, next) => {
    if (req.baseUrl === '/api/notifications' && req.path === '/public-key') {
      return next();
    }
    if (mongoose.connection.readyState !== 1) {
      return res.status(503).json({
        error: 'Database Unavailable',
        message:
          'MongoDB is not connected. Set MONGODB_URI (and JWT_SECRET) in backend/.env and restart the backend server.',
      });
    }
    return next();
  };

  // Phase 2 authentication endpoints: /api/auth/signup, /api/auth/login, /api/auth/me
  router.use('/auth', requireDatabase, createAuthRouter(options.authRateLimit));

  // Phase 3–7 match endpoints
  router.use(
    '/matches',
    requireDatabase,
    createMatchRouter({
      chatRateLimiter: options.chatRateLimiter,
      moderator: options.moderator,
      qaRateLimiter: options.qaRateLimiter,
      geminiService: options.geminiService,
    })
  );

  // Phase 4–7 admin monitoring endpoints
  router.use(
    '/admin',
    requireDatabase,
    createAdminRouter({
      chatRateLimiter: options.chatRateLimiter,
      qaRateLimiter: options.qaRateLimiter,
      geminiService: options.geminiService,
    })
  );

  // Phase 9 Web Push wicket notifications
  router.use('/notifications', requireDatabase, notificationRouter);

  return router;
}

export default createApiRouter();
