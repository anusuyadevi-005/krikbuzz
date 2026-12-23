import http from 'http';
import app from './app.js';
import { env } from './config/env.js';
import { connectDatabase, disconnectDatabase } from './config/db.js';
import { demoSimulator } from './services/matchSimulator.js';

const SHUTDOWN_TIMEOUT_MS = 10_000;

let server;
let isShuttingDown = false;

/**
 * Gracefully stops the HTTP server and closes database connections.
 * @param {string} signal
 * @param {number} exitCode
 */
async function shutdown(signal, exitCode = 0) {
  if (isShuttingDown) {
    return;
  }
  isShuttingDown = true;

  console.log(`\n[Server] Received ${signal}. Starting graceful shutdown...`);

  const forceExitTimer = setTimeout(() => {
    console.error('[Server] Forced exit after shutdown timeout.');
    process.exit(1);
  }, SHUTDOWN_TIMEOUT_MS);
  forceExitTimer.unref();

  try {
    // Stop the simulator first so no new delivery writes start during shutdown.
    await demoSimulator.stop();

    if (server) {
      await new Promise((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
      console.log('[Server] HTTP server closed.');
    }

    await disconnectDatabase();
    clearTimeout(forceExitTimer);
    console.log('[Server] Shutdown complete.');
    process.exit(exitCode);
  } catch (error) {
    clearTimeout(forceExitTimer);
    console.error('[Server] Error during shutdown:', error.message);
    process.exit(1);
  }
}

async function startServer() {
  try {
    // Attempt MongoDB connection (skips cleanly if MONGODB_URI is empty).
    const dbStatus = await connectDatabase(env.MONGODB_URI);

    if (dbStatus.connected && env.SIMULATOR_ENABLED) {
      await demoSimulator.start();
    } else if (!dbStatus.connected) {
      console.warn(
        '[Simulator] Skipping demo match simulator startup because MongoDB is not connected.'
      );
    } else {
      console.log('[Simulator] Disabled via SIMULATOR_ENABLED=false.');
    }

    if (!env.JWT_SECRET || env.JWT_SECRET.trim().length < 16) {
      console.warn(
        '[Auth] JWT_SECRET is missing or shorter than 16 characters. Auth endpoints require a strong JWT_SECRET in backend/.env.'
      );
    }

    // Using Node's native http.Server prepares for attaching the `ws` WebSocket server
    // on path /ws in the real-time match phase.
    server = http.createServer(app);

    server.listen(env.PORT, () => {
      console.log(
        `[Server] Krikbuzz Live backend listening on http://localhost:${env.PORT} (${env.NODE_ENV})`
      );
      console.log(`[Server] Health check: http://localhost:${env.PORT}/api/health`);
    });

    server.on('error', (error) => {
      if (error.code === 'EADDRINUSE') {
        console.error(`[Server] Port ${env.PORT} is already in use.`);
      } else {
        console.error('[Server] Server error:', error.message);
      }
      process.exit(1);
    });
  } catch (error) {
    console.error('[Server] Failed to start backend:', error.message);
    process.exit(1);
  }
}

process.on('SIGINT', () => shutdown('SIGINT', 0));
process.on('SIGTERM', () => shutdown('SIGTERM', 0));

process.on('unhandledRejection', (reason) => {
  console.error('[Server] Unhandled promise rejection:', reason);
  shutdown('unhandledRejection', 1);
});

process.on('uncaughtException', (error) => {
  console.error('[Server] Uncaught exception:', error);
  shutdown('uncaughtException', 1);
});

startServer();
