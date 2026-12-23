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

const nodeEnv = process.env.NODE_ENV || 'development';
const isTest = nodeEnv === 'test';
const rawSimulatorEnabled = process.env.SIMULATOR_ENABLED;
const simulatorEnabled = isTest
  ? false
  : rawSimulatorEnabled === undefined
    ? true
    : rawSimulatorEnabled.toLowerCase() !== 'false';

const rawAiModerationEnabled = process.env.AI_MODERATION_ENABLED;
const aiModerationEnabled =
  rawAiModerationEnabled === undefined
    ? true
    : rawAiModerationEnabled.toLowerCase() !== 'false';

function parseOrigins(rawOrigins) {
  return rawOrigins
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
}

export const env = Object.freeze({
  PORT: parsePositiveInt(process.env.PORT, 5000, 1),
  NODE_ENV: nodeEnv,
  MONGODB_URI: process.env.MONGODB_URI || '',
  JWT_SECRET: process.env.JWT_SECRET || '',
  JWT_EXPIRES_IN: process.env.JWT_EXPIRES_IN || '1d',
  CLIENT_URL: process.env.CLIENT_URL || 'http://localhost:5173',
  ALLOWED_ORIGINS: parseOrigins(process.env.CLIENT_URL || 'http://localhost:5173'),
  GEMINI_API_KEY: process.env.GEMINI_API_KEY || '',
  GEMINI_MODEL: (process.env.GEMINI_MODEL || 'gemini-2.5-flash').trim() || 'gemini-2.5-flash',
  AI_MODERATION_ENABLED: aiModerationEnabled,
  AI_MODERATION_TIMEOUT_MS: parsePositiveInt(process.env.AI_MODERATION_TIMEOUT_MS, 5000, 250),
  REDIS_URL: process.env.REDIS_URL || '',
  ADMIN_NAME: process.env.ADMIN_NAME || '',
  ADMIN_EMAIL: process.env.ADMIN_EMAIL || '',
  ADMIN_PASSWORD: process.env.ADMIN_PASSWORD || '',
  DEMO_MATCH_ID: (process.env.DEMO_MATCH_ID || 'demo').trim() || 'demo',
  SIMULATOR_ENABLED: simulatorEnabled,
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
