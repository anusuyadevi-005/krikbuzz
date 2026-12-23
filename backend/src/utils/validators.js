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
 * Strict next-over prediction schema.
 * Rejects invalid buckets, innings, or overs; unknown fields such as
 * userId, points, status, or actualRuns are stripped automatically.
 */
export const predictionSchema = z.object({
  innings: z
    .number({
      error: (issue) =>
        issue.input === undefined ? 'Innings is required' : 'Innings must be a number',
    })
    .int('Innings must be an integer')
    .min(1, 'Innings must be 1 or 2')
    .max(2, 'Innings must be 1 or 2'),
  over: z
    .number({
      error: (issue) =>
        issue.input === undefined ? 'Over is required' : 'Over must be a number',
    })
    .int('Over must be an integer')
    .min(1, 'Over must be between 1 and 20')
    .max(20, 'Over must be between 1 and 20'),
  bucket: z.enum(['0-5', '6-10', '11+'], {
    error: 'Bucket must be one of "0-5", "6-10", or "11+"',
  }),
});

export const MAX_CHAT_LENGTH = 500;
export const MAX_QUESTION_LENGTH = 400;

/**
 * Strict Ask the Match question schema.
 */
export const askQuestionSchema = z
  .object({
    question: z
      .string({
        error: (issue) =>
          issue.input === undefined ? 'Question is required' : 'Question must be a string',
      })
      .trim()
      .min(1, 'Question cannot be empty')
      .max(MAX_QUESTION_LENGTH, `Question must not exceed ${MAX_QUESTION_LENGTH} characters`),
  })
  .strict();

/**
 * Strict fan chat message schema.
 * Uses `.strict()` so unsupported/spoofed fields (senderName, userId, role, chatSeq)
 * are rejected with HTTP 400. Supports Unicode, emojis, Tamil, and Hindi safely.
 */
export const chatMessageSchema = z
  .object({
    text: z
      .string({
        error: (issue) =>
          issue.input === undefined
            ? 'Message text is required'
            : 'Message text must be a string',
      })
      .trim()
      .min(1, 'Message cannot be empty')
      .max(MAX_CHAT_LENGTH, `Message must not exceed ${MAX_CHAT_LENGTH} characters`),
  })
  .strict();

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
