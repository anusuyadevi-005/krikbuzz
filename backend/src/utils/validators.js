import { z } from 'zod';

// bcrypt silently ignores input beyond 72 UTF-8 bytes.
export const MAX_PASSWORD_BYTES = 72;
export const MIN_PASSWORD_LENGTH = 8;

const normalizedEmailSchema = z
  .string({
    error: (issue) =>
      issue.input === undefined ? 'Email is required' : 'Email must be a string',
  })
  .trim()
  .toLowerCase()
  .min(1, 'Email is required')
  .max(254, 'Email must not exceed 254 characters')
  .email('Please provide a valid email address');

const nameSchema = z
  .string({
    error: (issue) =>
      issue.input === undefined ? 'Name is required' : 'Name must be a string',
  })
  .trim()
  .min(2, 'Name must be at least 2 characters long')
  .max(100, 'Name must not exceed 100 characters');

const signupPasswordSchema = z
  .string({
    error: (issue) =>
      issue.input === undefined ? 'Password is required' : 'Password must be a string',
  })
  .min(MIN_PASSWORD_LENGTH, `Password must be at least ${MIN_PASSWORD_LENGTH} characters long`)
  .refine(
    (value) => Buffer.byteLength(value, 'utf8') <= MAX_PASSWORD_BYTES,
    `Password must not exceed ${MAX_PASSWORD_BYTES} bytes`
  );

const loginPasswordSchema = z
  .string({
    error: (issue) =>
      issue.input === undefined ? 'Password is required' : 'Password must be a string',
  })
  .min(1, 'Password is required')
  .refine(
    (value) => Buffer.byteLength(value, 'utf8') <= MAX_PASSWORD_BYTES,
    `Password must not exceed ${MAX_PASSWORD_BYTES} bytes`
  );

/**
 * Strict signup schema — unknown properties (such as role: "admin") are stripped
 * by Zod AND the controller explicitly enforces role: "fan".
 */
export const signupSchema = z.object({
  name: nameSchema,
  email: normalizedEmailSchema,
  password: signupPasswordSchema,
});

/**
 * Strict login schema — rejects non-string inputs (blocking NoSQL operator objects).
 */
export const loginSchema = z.object({
  email: normalizedEmailSchema,
  password: loginPasswordSchema,
});

/**
 * Admin seed script validation schema.
 */
export const adminSeedSchema = z.object({
  name: nameSchema,
  email: normalizedEmailSchema,
  password: signupPasswordSchema,
});

/**
 * Formats Zod validation issues into a safe array for HTTP 400 responses.
 * @param {import('zod').ZodError} zodError
 */
export function formatZodErrors(zodError) {
  return zodError.issues.map((issue) => ({
    field: issue.path.join('.') || 'body',
    message: issue.message,
  }));
}
