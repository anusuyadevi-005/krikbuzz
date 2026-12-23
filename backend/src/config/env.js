import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load backend/.env regardless of the current working directory.
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const rawPort = Number.parseInt(process.env.PORT ?? '5000', 10);
const port = Number.isInteger(rawPort) && rawPort > 0 ? rawPort : 5000;
const nodeEnv = process.env.NODE_ENV || 'development';

const rawSimInterval = Number.parseInt(process.env.SIMULATION_INTERVAL_MS ?? '2500', 10);
const simulationIntervalMs =
  Number.isInteger(rawSimInterval) && rawSimInterval >= 50 ? rawSimInterval : 2500;

const isTest = nodeEnv === 'test';
const rawSimulatorEnabled = process.env.SIMULATOR_ENABLED;
const simulatorEnabled = isTest
  ? false
  : rawSimulatorEnabled === undefined
    ? true
    : rawSimulatorEnabled.toLowerCase() !== 'false';

/**
 * Parses a comma-separated list of allowed CORS origins from CLIENT_URL.
 * @param {string} rawOrigins
 * @returns {string[]}
 */
function parseOrigins(rawOrigins) {
  return rawOrigins
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
}

export const env = Object.freeze({
  PORT: port,
  NODE_ENV: nodeEnv,
  MONGODB_URI: process.env.MONGODB_URI || '',
  JWT_SECRET: process.env.JWT_SECRET || '',
  JWT_EXPIRES_IN: process.env.JWT_EXPIRES_IN || '1d',
  CLIENT_URL: process.env.CLIENT_URL || 'http://localhost:5173',
  ALLOWED_ORIGINS: parseOrigins(process.env.CLIENT_URL || 'http://localhost:5173'),
  GEMINI_API_KEY: process.env.GEMINI_API_KEY || '',
  REDIS_URL: process.env.REDIS_URL || '',
  ADMIN_NAME: process.env.ADMIN_NAME || '',
  ADMIN_EMAIL: process.env.ADMIN_EMAIL || '',
  ADMIN_PASSWORD: process.env.ADMIN_PASSWORD || '',
  DEMO_MATCH_ID: (process.env.DEMO_MATCH_ID || 'demo').trim() || 'demo',
  SIMULATOR_ENABLED: simulatorEnabled,
  SIMULATION_INTERVAL_MS: simulationIntervalMs,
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
