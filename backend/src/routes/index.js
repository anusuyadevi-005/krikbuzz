import { Router } from 'express';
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

  // Phase 2 protected boundary: POST /api/matches/:id/simulate (admin-only -> 501)
  router.use('/matches', matchRouter);

  return router;
}

export default createApiRouter();
