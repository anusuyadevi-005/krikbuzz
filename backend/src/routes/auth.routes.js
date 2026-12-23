import { Router } from 'express';
import { getMe, login, signup } from '../controllers/auth.controller.js';
import { authenticate } from '../middleware/auth.js';
import { createAuthRateLimiter } from '../middleware/rateLimiters.js';

/**
 * Creates the /api/auth router with its own rate limiter instance.
 * Creating the limiter per app instance keeps automated tests isolated.
 */
export function createAuthRouter(rateLimitOptions) {
  const router = Router();
  const authRateLimiter = createAuthRateLimiter(rateLimitOptions);

  router.post('/signup', authRateLimiter, signup);
  router.post('/login', authRateLimiter, login);
  router.get('/me', authenticate, getMe);

  return router;
}

export default createAuthRouter();
