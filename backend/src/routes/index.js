import { Router } from 'express';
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

  // Mandatory Phase 1 endpoint: GET /api/health
  router.use('/health', healthRouter);

  // Phase 2 authentication endpoints: /api/auth/signup, /api/auth/login, /api/auth/me
  router.use('/auth', createAuthRouter(options.authRateLimit));

  // Phase 3–7 match endpoints
  router.use(
    '/matches',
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
    createAdminRouter({
      chatRateLimiter: options.chatRateLimiter,
      qaRateLimiter: options.qaRateLimiter,
      geminiService: options.geminiService,
    })
  );

  // Phase 9 Web Push wicket notifications
  router.use('/notifications', notificationRouter);

  return router;
}

export default createApiRouter();
