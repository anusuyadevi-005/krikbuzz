/**
 * Handles requests that do not match any defined route.
 */
export function notFound(req, res, _next) {
  res.status(404).json({
    error: 'Not Found',
    message: `Route ${req.method} ${req.originalUrl} not found`,
  });
}
