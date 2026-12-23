import { Router } from 'express';
import adminRouter from './admin.routes.js';
import { createAuthRouter } from './auth.routes.js';
import healthRouter from './health.routes.js';
import matchRouter from './match.routes.js';

/**
 * Creates the root /api router.
 */
export function createApiRouter(options = {}) {
  const router = Router();

  // Mandatory Phase 1 endpoint: GET /api/health
  router.use('/health', healthRouter);

  // Phase 2 authentication endpoints: /api/auth/signup, /api/auth/login, /api/auth/me
  router.use('/auth', createAuthRouter(options.authRateLimit));

  // Phase 3 match endpoints: list, snapshot, replay, admin simulate
  router.use('/matches', matchRouter);

  // Phase 4 admin monitoring endpoints: GET /api/admin/realtime-stats
  router.use('/admin', adminRouter);

  return router;
}

export default createApiRouter();
