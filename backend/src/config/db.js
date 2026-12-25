import mongoose from 'mongoose';

let listenersAttached = false;

/**
 * Connects to MongoDB using Mongoose.
 * Skips connecting gracefully when no URI is provided so Phase 1 health checks
 * and local setup can run before database credentials are configured.
 *
 * @param {string} uri - MongoDB connection string.
 * @returns {Promise<{ connected: boolean, reason?: string }>}
 */
export async function connectDatabase(uri) {
  if (!uri) {
    console.warn(
      '[DB] MONGODB_URI is not set. Skipping MongoDB connection (Phase 1 runs without a database).'
    );
    return { connected: false, reason: 'missing_uri' };
  }

  if (!listenersAttached) {
    mongoose.connection.on('connected', () => {
      const { host, name } = mongoose.connection;
      console.log(`[DB] Connected to MongoDB (${host}/${name})`);
    });

    mongoose.connection.on('reconnected', () => {
      const { host, name } = mongoose.connection;
      console.log(`[DB] Reconnected to MongoDB (${host}/${name})`);
    });

    mongoose.connection.on('disconnected', () => {
      console.log('[DB] Disconnected from MongoDB');
    });

    mongoose.connection.on('error', (error) => {
      console.error('[DB] MongoDB connection error:', error.message);
    });

    listenersAttached = true;
  }

  await mongoose.connect(uri, {
    serverSelectionTimeoutMS: 10000,
    socketTimeoutMS: 45000,
    heartbeatFrequencyMS: 10000,
    retryWrites: true,
  });

  return { connected: true };
}

/**
 * Closes the active Mongoose connection if open.
 * Safe to call repeatedly during graceful shutdown.
 */
export async function disconnectDatabase() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.connection.close();
  }
}
