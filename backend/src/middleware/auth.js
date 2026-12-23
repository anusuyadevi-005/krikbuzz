import mongoose from 'mongoose';
import { requireJwtSecret } from '../config/env.js';
import User from '../models/User.js';
import { verifyAuthToken } from '../utils/auth.js';

/**
 * Extracts a strictly formatted Bearer token from the Authorization header.
 * @param {string | undefined} authHeader
 * @returns {string | null}
 */
function extractBearerToken(authHeader) {
  if (typeof authHeader !== 'string') {
    return null;
  }

  const parts = authHeader.split(' ');
  if (parts.length !== 2 || parts[0] !== 'Bearer' || !parts[1].trim()) {
    return null;
  }

  return parts[1].trim();
}

/**
 * Express middleware that authenticates requests using `Authorization: Bearer <token>`.
 * - Verifies signature, allowed algorithm (HS256), and expiration.
 * - Loads the user from MongoDB to reject deleted accounts and ensure fresh role info.
 * - Attaches safe public user profile to `req.user`.
 */
export async function authenticate(req, res, next) {
  try {
    const token = extractBearerToken(req.headers.authorization);
    if (!token) {
      return res.status(401).json({
        error: 'Unauthorized',
        message: 'Authentication required',
      });
    }

    // Fail loudly (safe 500 via errorHandler) if the server is missing JWT_SECRET.
    requireJwtSecret();

    let payload;
    try {
      payload = verifyAuthToken(token);
    } catch {
      return res.status(401).json({
        error: 'Unauthorized',
        message: 'Invalid or expired authentication token',
      });
    }

    if (!mongoose.Types.ObjectId.isValid(payload.sub)) {
      return res.status(401).json({
        error: 'Unauthorized',
        message: 'Invalid or expired authentication token',
      });
    }

    const user = await User.findById(payload.sub);
    if (!user) {
      return res.status(401).json({
        error: 'Unauthorized',
        message: 'Authentication token is no longer valid',
      });
    }

    req.user = user.toPublicJSON();
    return next();
  } catch (error) {
    return next(error);
  }
}

/**
 * Server-side role-based authorization middleware factory.
 * Returns HTTP 403 when an authenticated user lacks one of the required roles.
 *
 * @param {...('fan' | 'admin')} allowedRoles
 */
export function requireRole(...allowedRoles) {
  return function authorizeRole(req, res, next) {
    if (!req.user) {
      return res.status(401).json({
        error: 'Unauthorized',
        message: 'Authentication required',
      });
    }

    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        error: 'Forbidden',
        message: 'You do not have permission to perform this action',
      });
    }

    return next();
  };
}
