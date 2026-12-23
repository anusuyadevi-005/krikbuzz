import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { env, requireJwtSecret } from '../config/env.js';

export const JWT_ALGORITHM = 'HS256';
export const ALLOWED_JWT_ALGORITHMS = [JWT_ALGORITHM];

// Use a strong work factor in dev/production; slightly faster in automated tests.
const BCRYPT_SALT_ROUNDS = env.isTest ? 10 : 12;

// Precomputed valid bcrypt hash used during login when an email does not exist,
// reducing timing differences that could aid account enumeration.
const DUMMY_PASSWORD_HASH = bcrypt.hashSync('krikbuzz-dummy-timing-shield', 10);

/**
 * Hashes a plaintext password using bcryptjs.
 * @param {string} plainPassword
 * @returns {Promise<string>}
 */
export async function hashPassword(plainPassword) {
  return bcrypt.hash(plainPassword, BCRYPT_SALT_ROUNDS);
}

/**
 * Verifies a plaintext password against a stored bcrypt hash.
 * @param {string} plainPassword
 * @param {string} passwordHash
 * @returns {Promise<boolean>}
 */
export async function verifyPassword(plainPassword, passwordHash) {
  return bcrypt.compare(plainPassword, passwordHash);
}

/**
 * Performs a constant-cost comparison against a dummy hash when a user is missing.
 * @param {string} plainPassword
 */
export async function performDummyPasswordCheck(plainPassword) {
  await bcrypt.compare(plainPassword, DUMMY_PASSWORD_HASH);
}

/**
 * Signs a JWT Bearer token with restricted HS256 algorithm and configured expiry.
 * @param {{ _id?: { toString: () => string }, id?: string, role: string }} user
 * @returns {string}
 */
export function signAuthToken(user) {
  const secret = requireJwtSecret();
  const userId = user.id ?? user._id?.toString();

  if (!userId) {
    throw new Error('Cannot sign authentication token without a user ID');
  }

  return jwt.sign(
    {
      sub: userId,
      role: user.role,
    },
    secret,
    {
      algorithm: JWT_ALGORITHM,
      expiresIn: env.JWT_EXPIRES_IN,
    }
  );
}

/**
 * Verifies a JWT token signature, algorithm allowlist, and expiration.
 * @param {string} token
 * @returns {import('jsonwebtoken').JwtPayload}
 */
export function verifyAuthToken(token) {
  const secret = requireJwtSecret();
  const decoded = jwt.verify(token, secret, {
    algorithms: ALLOWED_JWT_ALGORITHMS,
  });

  if (!decoded || typeof decoded !== 'object' || typeof decoded.sub !== 'string' || !decoded.sub) {
    throw new Error('Invalid token payload');
  }

  return decoded;
}
