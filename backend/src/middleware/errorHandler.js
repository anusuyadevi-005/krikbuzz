import { env } from '../config/env.js';

/**
 * Centralized Express error-handling middleware.
 * Returns safe, structured JSON responses without leaking internal details,
 * database internals, or stack traces for server errors.
 */
export function errorHandler(err, _req, res, _next) {
  if (res.headersSent) {
    return;
  }

  // Handle malformed JSON payloads sent by clients.
  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    return res.status(400).json({
      error: 'Bad Request',
      message: 'Invalid JSON payload',
    });
  }

  // Handle MongoDB duplicate key errors safely.
  if (err?.code === 11000) {
    return res.status(409).json({
      error: 'Conflict',
      message: 'A resource with that unique value already exists',
    });
  }

  // Handle Mongoose validation errors safely.
  if (err?.name === 'ValidationError') {
    const details = Object.values(err.errors || {}).map((item) => ({
      field: item.path,
      message: item.message,
    }));
    return res.status(400).json({
      error: 'Validation Error',
      message: 'Invalid input data',
      ...(details.length > 0 ? { details } : {}),
    });
  }

  // Handle invalid ObjectId / type cast errors safely.
  if (err?.name === 'CastError') {
    return res.status(400).json({
      error: 'Bad Request',
      message: 'Invalid identifier format',
    });
  }

  const rawStatus = Number.isInteger(err?.statusCode)
    ? err.statusCode
    : Number.isInteger(err?.status)
      ? err.status
      : 500;

  const statusCode = rawStatus >= 400 && rawStatus <= 599 ? rawStatus : 500;
  const isServerError = statusCode >= 500;

  if (!env.isTest) {
    console.error(`[Error ${statusCode}]`, err?.message || err);
  }

  // Never expose internal server error messages in production.
  const message =
    isServerError && env.isProduction
      ? 'Internal server error'
      : isServerError
        ? 'An unexpected error occurred'
        : err?.message || 'Request could not be processed';

  const payload = {
    error: isServerError ? 'Internal Server Error' : err?.name || 'Error',
    message,
  };

  if (env.NODE_ENV === 'development' && !isServerError && err?.stack) {
    payload.stack = err.stack;
  }

  return res.status(statusCode).json(payload);
}
