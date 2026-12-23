import { rateLimit } from 'express-rate-limit';

/**
 * Creates a reusable rate limiter for authentication endpoints (signup/login).
 * Default: 20 attempts per 15-minute window per IP.
 */
export function createAuthRateLimiter({
  windowMs = 15 * 60 * 1000,
  max = 20,
} = {}) {
  return rateLimit({
    windowMs,
    max,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler(_req, res) {
      res.status(429).json({
        error: 'Too Many Requests',
        message: 'Too many authentication attempts. Please try again later.',
      });
    },
  });
}
