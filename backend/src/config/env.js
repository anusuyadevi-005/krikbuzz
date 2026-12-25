import crypto from 'crypto';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load backend/.env regardless of the current working directory.
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

function parsePositiveInt(raw, fallback, min = 1) {
  const parsed = Number.parseInt(raw ?? '', 10);
  return Number.isInteger(parsed) && parsed >= min ? parsed : fallback;
}

function parseBool(raw, fallback = true) {
  if (raw === undefined || raw === '') return fallback;
  return raw.toLowerCase() !== 'false';
}

const nodeEnv = process.env.NODE_ENV || 'development';
const isTest = nodeEnv === 'test';
const rawPort = parsePositiveInt(process.env.PORT, 5000, 1);

function parseOrigins(rawOrigins) {
  return rawOrigins
    .split(',')
    .map((origin) => origin.trim())
    .filter((origin) => Boolean(origin) && origin !== '*');
}

export const env = Object.freeze({
  PORT: rawPort,
  NODE_ENV: nodeEnv,
  INSTANCE_ID:
    (process.env.INSTANCE_ID || '').trim() ||
    `kb-${rawPort}-${crypto.randomBytes(3).toString('hex')}`,
  MONGODB_URI: process.env.MONGODB_URI || '',
  JWT_SECRET: process.env.JWT_SECRET || '',
  JWT_EXPIRES_IN: process.env.JWT_EXPIRES_IN || '1d',
  CLIENT_URL: process.env.CLIENT_URL || 'http://localhost:5173',
  ALLOWED_ORIGINS: parseOrigins(process.env.CLIENT_URL || 'http://localhost:5173'),
  GEMINI_API_KEY: process.env.GEMINI_API_KEY || '',
  GEMINI_MODEL:
    (process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite').trim() || 'gemini-3.5-flash-lite',
  AI_MODERATION_ENABLED: parseBool(process.env.AI_MODERATION_ENABLED, true),
  AI_MODERATION_TIMEOUT_MS: parsePositiveInt(process.env.AI_MODERATION_TIMEOUT_MS, 8000, 250),
  AI_COMMENTARY_ENABLED: isTest ? false : parseBool(process.env.AI_COMMENTARY_ENABLED, true),
  AI_QA_ENABLED: parseBool(process.env.AI_QA_ENABLED, true),
  AI_SUMMARY_ENABLED: isTest ? false : parseBool(process.env.AI_SUMMARY_ENABLED, true),
  AI_COMMENTARY_CONCURRENCY: parsePositiveInt(process.env.AI_COMMENTARY_CONCURRENCY, 2, 1),
  AI_COMMENTARY_BATCH_SIZE: parsePositiveInt(process.env.AI_COMMENTARY_BATCH_SIZE, 4, 1),
  AI_REQUEST_TIMEOUT_MS: parsePositiveInt(process.env.AI_REQUEST_TIMEOUT_MS, 10000, 250),
  AI_MAX_RETRIES: parsePositiveInt(process.env.AI_MAX_RETRIES, 3, 0),
  AI_QA_RATE_LIMIT: parsePositiveInt(process.env.AI_QA_RATE_LIMIT, 5, 1),
  AI_QA_RATE_WINDOW_MS: parsePositiveInt(process.env.AI_QA_RATE_WINDOW_MS, 60000, 1000),
  REDIS_URL: (process.env.REDIS_URL || '').trim(),
  REDIS_ENABLED: isTest ? false : parseBool(process.env.REDIS_ENABLED, false),
  REDIS_NAMESPACE: (process.env.REDIS_NAMESPACE || 'krikbuzz').trim() || 'krikbuzz',
  SIMULATOR_LEASE_TTL_MS: parsePositiveInt(process.env.SIMULATOR_LEASE_TTL_MS, 6000, 500),
  SIMULATOR_LEASE_RENEW_MS: parsePositiveInt(process.env.SIMULATOR_LEASE_RENEW_MS, 1500, 100),
  EVENT_RECONCILIATION_INTERVAL_MS: parsePositiveInt(
    process.env.EVENT_RECONCILIATION_INTERVAL_MS,
    1000,
    200
  ),
  VAPID_PUBLIC_KEY: (process.env.VAPID_PUBLIC_KEY || '').trim(),
  VAPID_PRIVATE_KEY: (process.env.VAPID_PRIVATE_KEY || '').trim(),
  VAPID_SUBJECT: (process.env.VAPID_SUBJECT || 'mailto:admin@krikbuzz.live').trim(),
  PUSH_NOTIFICATIONS_ENABLED: isTest
    ? false
    : parseBool(process.env.PUSH_NOTIFICATIONS_ENABLED, false),
  ADMIN_NAME: process.env.ADMIN_NAME || '',
  ADMIN_EMAIL: process.env.ADMIN_EMAIL || '',
  ADMIN_PASSWORD: process.env.ADMIN_PASSWORD || '',
  DEMO_MATCH_ID: (process.env.DEMO_MATCH_ID || 'demo').trim() || 'demo',
  SIMULATOR_ENABLED: isTest ? false : parseBool(process.env.SIMULATOR_ENABLED, true),
  SIMULATION_INTERVAL_MS: parsePositiveInt(process.env.SIMULATION_INTERVAL_MS, 2500, 50),
  WS_HEARTBEAT_INTERVAL_MS: parsePositiveInt(process.env.WS_HEARTBEAT_INTERVAL_MS, 30000, 50),
  WS_MAX_BUFFERED_BYTES: parsePositiveInt(process.env.WS_MAX_BUFFERED_BYTES, 1048576, 1024),
  WS_MAX_PAYLOAD_BYTES: parsePositiveInt(process.env.WS_MAX_PAYLOAD_BYTES, 16384, 256),
  WS_REPLAY_BATCH_SIZE: parsePositiveInt(process.env.WS_REPLAY_BATCH_SIZE, 500, 1),
  isProduction: nodeEnv === 'production',
  isTest,
});

/**
 * Returns the configured JWT signing secret or throws if missing.
 * Never falls back to a hardcoded secret.
 */
export function requireJwtSecret() {
  if (!env.JWT_SECRET || env.JWT_SECRET.trim().length < 16) {
    const error = new Error(
      'JWT_SECRET environment variable must be set (minimum 16 characters; 32+ recommended).'
    );
    error.statusCode = 500;
    throw error;
  }
  return env.JWT_SECRET;
}

/**
 * Validates required production environment variables at startup without
 * ever logging secret values.
 */
export function validateProductionEnv() {
  const missing = [];
  const warnings = [];

  if (!env.MONGODB_URI) missing.push('MONGODB_URI');
  if (!env.JWT_SECRET || env.JWT_SECRET.trim().length < 32) {
    missing.push('JWT_SECRET (min 32 characters recommended for production)');
  }
  if (env.REDIS_ENABLED && !env.REDIS_URL) {
    missing.push('REDIS_URL (required when REDIS_ENABLED=true)');
  }
  if (env.ALLOWED_ORIGINS.length === 0) {
    missing.push('CLIENT_URL (must contain at least one explicit origin; "*" is disallowed)');
  }
  if (env.isProduction && !env.GEMINI_API_KEY) {
    warnings.push('GEMINI_API_KEY is unset (AI moderation will fail closed with 503)');
  }
  if (env.PUSH_NOTIFICATIONS_ENABLED && (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY)) {
    warnings.push('VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY missing (Web Push disabled)');
  }

  return { ok: missing.length === 0, missing, warnings };
}
