import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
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

  // Security headers
  app.use(helmet());

  // Cross-Origin Resource Sharing restricted to configured frontend origins.
  // Requests without an Origin header (curl, Supertest, server-to-server) are allowed.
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
