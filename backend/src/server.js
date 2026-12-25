import http from 'http';
import app from './app.js';
import { env, validateProductionEnv } from './config/env.js';
import { connectDatabase, disconnectDatabase } from './config/db.js';
import { redisManager } from './config/redis.js';
import OutboxEvent from './models/OutboxEvent.js';
import { demoSimulator } from './services/matchSimulator.js';
import {
  attachPredictionEventListeners,
  recoverUnsettledOvers,
} from './services/predictionService.js';
import { attachPushNotificationListener } from './services/pushService.js';
import { DistributedLock } from './services/redis/distributedLock.js';
import { presenceService } from './services/redis/presenceService.js';
import { redisPubSubService } from './services/redis/pubSubService.js';
import { matchWsHub } from './websocket/wsServer.js';
import { commentaryWorker } from './workers/commentaryWorker.js';

const SHUTDOWN_TIMEOUT_MS = 10_000;

let server;
let isShuttingDown = false;
let detachPredictionListeners = null;
let detachPushListener = null;
let leaderLock = null;
let reconcileTimer = null;

async function reconcileOutbox() {
  if (!redisManager.isReady()) return;
  try {
    const pending = await OutboxEvent.find({ published: false })
      .sort({ createdAt: 1 })
      .limit(50)
      .lean();
    for (const evt of pending) {
      redisPubSubService.publish(evt.eventName, evt.payload);
      await OutboxEvent.updateOne(
        { _id: evt._id },
        { $set: { published: true, publishedAt: new Date() } }
      );
    }
  } catch {
    // Retry on next tick
  }
}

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
    if (reconcileTimer) {
      clearInterval(reconcileTimer);
      reconcileTimer = null;
    }

    // Stop simulator and background AI worker cleanly before releasing locks/closing sockets.
    await demoSimulator.stop();
    await commentaryWorker.stop();

    if (leaderLock) {
      await leaderLock.release();
      leaderLock = null;
    }

    await presenceService.stop();
    await redisPubSubService.stop();

    if (detachPredictionListeners) {
      detachPredictionListeners();
      detachPredictionListeners = null;
    }
    if (detachPushListener) {
      detachPushListener();
      detachPushListener = null;
    }

    // Close WebSocket hub (clears heartbeat timer and closes active client sockets).
    await matchWsHub.close();

    if (server) {
      await new Promise((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
      console.log('[Server] HTTP server closed.');
    }

    await redisManager.disconnect();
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
    // Validate required env vars safely (never logs secret values).
    const envCheck = validateProductionEnv();
    for (const warning of envCheck.warnings) {
      console.warn(`[Config] ${warning}`);
    }
    if (env.isProduction && !envCheck.ok) {
      console.error(
        `[Config] Missing/invalid required production env vars: ${envCheck.missing.join(', ')}`
      );
      process.exit(1);
    }

    // Attempt MongoDB connection (skips cleanly if MONGODB_URI is empty).
    const dbStatus = await connectDatabase(env.MONGODB_URI);

    // Connect Redis (optional unless REDIS_ENABLED=true).
    const redisStatus = await redisManager.connect();
    if (redisStatus.connected) {
      await redisPubSubService.start();
      demoSimulator.publisher = redisPubSubService;
      leaderLock = new DistributedLock({ matchId: env.DEMO_MATCH_ID });
      demoSimulator.leaderLock = leaderLock;
      await leaderLock.tryAcquire();
      leaderLock.startRenewal();

      reconcileTimer = setInterval(reconcileOutbox, env.EVENT_RECONCILIATION_INTERVAL_MS);
      if (typeof reconcileTimer.unref === 'function') {
        reconcileTimer.unref();
      }
    }

    // Attach non-blocking prediction locking & settlement listeners.
    detachPredictionListeners = attachPredictionEventListeners();
    detachPushListener = attachPushNotificationListener();

    if (dbStatus.connected) {
      // Recover any unsettled completed overs before starting new simulation ticks.
      const recovery = await recoverUnsettledOvers(env.DEMO_MATCH_ID);
      if (recovery.recoveredCount > 0) {
        console.log(
          `[Predictions] Recovered ${recovery.recoveredCount} unsettled completed over(s).`
        );
      }
    }

    if (dbStatus.connected && env.SIMULATOR_ENABLED) {
      await demoSimulator.start();
    } else if (!dbStatus.connected) {
      console.warn(
        '[Simulator] Skipping demo match simulator startup because MongoDB is not connected.'
      );
    } else {
      console.log('[Simulator] Disabled via SIMULATOR_ENABLED=false.');
    }

    if (dbStatus.connected) {
      commentaryWorker.start();
    }

    presenceService.start(() => ({
      localConnections: matchWsHub.getMetrics().activeConnections,
      connectionsPerMatch: matchWsHub.getMetrics().connectionsPerMatch,
      isLeader: demoSimulator.isLeaderActive(),
    }));

    if (!env.JWT_SECRET || env.JWT_SECRET.trim().length < 16) {
      console.warn(
        '[Auth] JWT_SECRET is missing or shorter than 16 characters. Auth endpoints require a strong JWT_SECRET in backend/.env.'
      );
    }

    // Using Node's native http.Server allows attaching the native `ws` hub on /ws.
    server = http.createServer(app);
    matchWsHub.attach(server);

    server.listen(env.PORT, '0.0.0.0', () => {
      console.log(
        `[Server] Krikbuzz Live backend listening on http://0.0.0.0:${env.PORT} (${env.NODE_ENV})`
      );
      console.log(`[Server] Health check: http://localhost:${env.PORT}/api/health`);
      console.log(`[Server] WebSocket: ws://localhost:${env.PORT}/ws?matchId=${env.DEMO_MATCH_ID}&since=0`);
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

function isTransientNetworkError(reason) {
  if (!reason) return false;
  const name = reason.name || '';
  const code = reason.code || reason.cause?.code || '';
  const msg = String(reason.message || '');
  return (
    name === 'MongoNetworkError' ||
    name === 'MongoNetworkTimeoutError' ||
    name === 'MongoServerSelectionError' ||
    code === 'ECONNRESET' ||
    code === 'ETIMEDOUT' ||
    code === 'EPIPE' ||
    code === 'ECONNREFUSED' ||
    /ECONNRESET|ETIMEDOUT|connection closed|socket hang up/i.test(msg)
  );
}

process.on('unhandledRejection', (reason) => {
  if (isTransientNetworkError(reason)) {
    console.warn(
      '[Server] Transient network/database rejection (keeping server alive for auto-reconnect):',
      reason?.message || reason
    );
    return;
  }
  console.error('[Server] Unhandled promise rejection:', reason);
  shutdown('unhandledRejection', 1);
});

process.on('uncaughtException', (error) => {
  console.error('[Server] Uncaught exception:', error);
  shutdown('uncaughtException', 1);
});

startServer();
