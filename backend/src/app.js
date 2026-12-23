import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import { env } from './config/env.js';
import { createApiRouter } from './routes/index.js';
import { notFound } from './middleware/notFound.js';
import { errorHandler } from './middleware/errorHandler.js';

/**
 * Builds and configures the Express application without starting the HTTP server.
 * Separating app creation from server startup makes automated Supertest testing fast
 * and avoids binding network ports during test runs.
 */
export function createApp(options = {}) {
  const app = express();

  // Trust first reverse-proxy hop (Nginx, Railway, Render) so rate limiting uses client IP.
  app.set('trust proxy', 1);

  // Security headers
  app.use(helmet());

  // Cross-Origin Resource Sharing restricted to explicit configured frontend origins.
  // Requests without an Origin header (curl, Supertest, server-to-server) are allowed.
  // Wildcard "*" is stripped in env.js so credentials are never combined with "*".
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin || env.ALLOWED_ORIGINS.includes(origin)) {
          return callback(null, true);
        }
        const corsError = new Error('Origin not allowed by CORS policy');
        corsError.statusCode = 403;
        return callback(corsError);
      },
      credentials: true,
    })
  );

  // Parse incoming JSON request bodies with a sensible size limit.
  app.use(express.json({ limit: '1mb' }));

  // Baseline API rate limiter (skips health checks and automated unit tests).
  if (!env.isTest && options.enableGlobalRateLimit !== false) {
    app.use(
      '/api',
      rateLimit({
        windowMs: 60_000,
        max: 300,
        standardHeaders: 'draft-7',
        legacyHeaders: false,
        skip: (req) => req.path === '/health' || req.path === '/ready',
        message: {
          error: 'Too Many Requests',
          message: 'Too many requests from this IP. Please slow down and try again shortly.',
        },
      })
    );
  }

  // Mount API routes under /api
  app.use('/api', createApiRouter(options));

  // 404 handler for unknown routes
  app.use(notFound);

  // Centralized safe error handler (must be registered last)
  app.use(errorHandler);

  return app;
}

const app = createApp();

export default app;
