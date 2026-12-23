import User from '../models/User.js';
import {
  hashPassword,
  performDummyPasswordCheck,
  signAuthToken,
  verifyPassword,
} from '../utils/auth.js';
import { formatZodErrors, loginSchema, signupSchema } from '../utils/validators.js';

const INVALID_CREDENTIALS_MESSAGE = 'Invalid email or password';

/**
 * POST /api/auth/signup
 * Registers a new fan account. Always forces role: 'fan' regardless of extra fields.
 */
export async function signup(req, res, next) {
  try {
    const parsed = signupSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: 'Validation Error',
        message: 'Invalid signup details',
        details: formatZodErrors(parsed.error),
      });
    }

    const { name, email, password } = parsed.data;
    const passwordHash = await hashPassword(password);

    // Explicitly assign role: 'fan' to prevent privilege escalation.
    const user = await User.create({
      name,
      email,
      passwordHash,
      role: 'fan',
    });

    const token = signAuthToken(user);

    return res.status(201).json({
      token,
      user: user.toPublicJSON(),
    });
  } catch (error) {
    // Handle duplicate email safely, including concurrent signup races.
    if (error?.code === 11000) {
      return res.status(409).json({
        error: 'Conflict',
        message: 'An account with this email already exists',
      });
    }
    return next(error);
  }
}

/**
 * POST /api/auth/login
 * Authenticates an existing user using email and password.
 * Uses generic error messages to avoid account enumeration.
 */
export async function login(req, res, next) {
  try {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: 'Validation Error',
        message: 'Invalid login details',
        details: formatZodErrors(parsed.error),
      });
    }

    const { email, password } = parsed.data;
    const user = await User.findOne({ email }).select('+passwordHash');

    if (!user) {
      await performDummyPasswordCheck(password);
      return res.status(401).json({
        error: 'Unauthorized',
        message: INVALID_CREDENTIALS_MESSAGE,
      });
    }

    const isPasswordValid = await verifyPassword(password, user.passwordHash);
    if (!isPasswordValid) {
      return res.status(401).json({
        error: 'Unauthorized',
        message: INVALID_CREDENTIALS_MESSAGE,
      });
    }

    const token = signAuthToken(user);

    return res.status(200).json({
      token,
      user: user.toPublicJSON(),
    });
  } catch (error) {
    return next(error);
  }
}

/**
 * GET /api/auth/me
 * Returns the authenticated user's safe profile (populated by authenticate middleware).
 */
export function getMe(req, res) {
  return res.status(200).json({
    user: req.user,
  });
}
