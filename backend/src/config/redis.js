import { createClient } from 'redis';
import { env } from './env.js';

/**
 * Manages THREE separate Redis connections per backend instance:
 * 1. `commandClient` — general commands, locks, rate limits, presence TTLs
 * 2. `pubClient`     — publishing real-time domain events
 * 3. `subClient`     — dedicated Pub/Sub subscriber connection
 *
 * Supports `redis://` and `rediss://` (TLS), automatic reconnect backoff,
 * safe error logging (never logs passwords/URLs), and graceful shutdown.
 */
class RedisManager {
  constructor() {
    this.commandClient = null;
    this.pubClient = null;
    this.subClient = null;
    this.enabled = false;
    this.connected = false;
    this.lastError = null;
  }

  _buildClient(label, url) {
    const client = createClient({
      url,
      socket: {
        reconnectStrategy(retries) {
          return Math.min(retries * 200, 5000);
        },
        connectTimeout: 5000,
      },
    });

    client.on('ready', () => {
      if (label === 'command') {
        this.connected = true;
        this.lastError = null;
      }
      console.log(`[Redis:${label}] Connected`);
    });

    client.on('end', () => {
      if (label === 'command') this.connected = false;
    });

    client.on('error', (err) => {
      if (label === 'command') {
        this.connected = false;
        this.lastError = err?.message || 'Redis connection error';
      }
      console.error(`[Redis:${label}] Error:`, err?.message || 'unknown error');
    });

    return client;
  }

  async connect({ enabled = env.REDIS_ENABLED, url = env.REDIS_URL } = {}) {
    if (!enabled) {
      this.enabled = false;
      this.connected = false;
      return { connected: false, reason: 'disabled' };
    }

    if (!url) {
      this.enabled = false;
      this.connected = false;
      console.warn('[Redis] REDIS_ENABLED=true but REDIS_URL is missing. Skipping Redis.');
      return { connected: false, reason: 'missing_url' };
    }

    this.enabled = true;
    this.commandClient = this._buildClient('command', url);
    this.pubClient = this._buildClient('pub', url);
    this.subClient = this._buildClient('sub', url);

    await Promise.all([
      this.commandClient.connect(),
      this.pubClient.connect(),
      this.subClient.connect(),
    ]);

    this.connected = true;
    return { connected: true };
  }

  isReady() {
    return Boolean(
      this.enabled &&
        this.connected &&
        this.commandClient?.isReady &&
        this.pubClient?.isReady &&
        this.subClient?.isReady
    );
  }

  getHealth() {
    return {
      enabled: this.enabled,
      connected: this.isReady(),
      namespace: env.REDIS_NAMESPACE,
      lastError: this.lastError,
    };
  }

  async disconnect() {
    const clients = [this.subClient, this.pubClient, this.commandClient].filter(Boolean);
    this.subClient = null;
    this.pubClient = null;
    this.commandClient = null;
    this.connected = false;

    await Promise.allSettled(
      clients.map((client) => (client.isOpen ? client.quit() : Promise.resolve()))
    );
  }
}

export const redisManager = new RedisManager();
