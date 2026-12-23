import { Router } from 'express';
import { createAdminRouter } from './admin.routes.js';
import { createAuthRouter } from './auth.routes.js';
import healthRouter from './health.routes.js';
import { createMatchRouter } from './match.routes.js';

/**
 * Creates the root /api router.
 */
export function createApiRouter(options = {}) {
  const router = Router();

  // Mandatory Phase 1 endpoint: GET /api/health
  router.use('/health', healthRouter);

  // Phase 2 authentication endpoints: /api/auth/signup, /api/auth/login, /api/auth/me
  router.use('/auth', createAuthRouter(options.authRateLimit));

  // Phase 3–6 match endpoints: list, snapshot, replay, predictions, leaderboard, chat, simulate
  router.use(
    '/matches',
    createMatchRouter({
      chatRateLimiter: options.chatRateLimiter,
      moderator: options.moderator,
    })
  );

  // Phase 4–6 admin monitoring endpoints
  router.use('/admin', createAdminRouter({ chatRateLimiter: options.chatRateLimiter }));

  return router;
}

export default createApiRouter();
