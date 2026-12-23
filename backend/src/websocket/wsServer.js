import { WebSocketServer } from 'ws';
import { env } from '../config/env.js';
import Ball from '../models/Ball.js';
import Match from '../models/Match.js';
import { createLocalBroadcaster } from './broadcaster.js';
import {
  buildBallMessage,
  buildMatchEventMessage,
  buildSyncMessage,
} from './messageSchema.js';
import { WsRegistry } from './wsRegistry.js';

const MATCH_ID_REGEX = /^[a-zA-Z0-9_-]{1,64}$/;
const NONNEG_INT_REGEX = /^\d+$/;

function rejectUpgrade(socket, statusCode, statusText, message) {
  const body = JSON.stringify({ error: statusText, message });
  socket.write(
    `HTTP/1.1 ${statusCode} ${statusText}\r\n` +
      'Content-Type: application/json\r\n' +
      `Content-Length: ${Buffer.byteLength(body)}\r\n` +
      'Connection: close\r\n\r\n' +
      body
  );
  socket.destroy();
}

function isOriginAllowed(origin) {
  // Allow non-browser evaluation clients, CLI tools, and native ws test scripts.
  if (!origin) return true;
  if (env.ALLOWED_ORIGINS.includes(origin)) return true;

  if (!env.isProduction) {
    try {
      const url = new URL(origin);
      if (url.hostname === 'localhost' || url.hostname === '127.0.0.1') {
        return true;
      }
    } catch {
      return false;
    }
  }

  return false;
}

/**
 * Native WebSocket hub attached to Node's HTTP server at exact path `/ws`.
 *
 * Race-safe replay algorithm:
 * 1. Register client in `mode: 'replaying'` BEFORE reading historical deliveries.
 * 2. Live events arriving during replay are buffered into `client.replayBuffer`.
 * 3. Capture a persisted high-water mark (`highWaterSeq`) from MongoDB.
 * 4. Stream historical balls with `since < seq <= highWaterSeq` in bounded batches.
 * 5. Synchronously drain `replayBuffer` in ascending `seq` order (deduping via
 *    `client.lastQueuedSeq`) and switch `client.mode = 'live'` in the same tick.
 * 6. Send `{ type: 'sync', lastSeq, replayCount }` to signal catch-up completion.
 */
export class MatchWebSocketHub {
  constructor({
    broadcaster = createLocalBroadcaster(),
    heartbeatIntervalMs = env.WS_HEARTBEAT_INTERVAL_MS,
    maxBufferedBytes = env.WS_MAX_BUFFERED_BYTES,
    maxPayloadBytes = env.WS_MAX_PAYLOAD_BYTES,
    replayBatchSize = env.WS_REPLAY_BATCH_SIZE,
    maxReplayBufferSize = 2000,
  } = {}) {
    this.broadcaster = broadcaster;
    this.heartbeatIntervalMs = heartbeatIntervalMs;
    this.maxPayloadBytes = maxPayloadBytes;
    this.replayBatchSize = replayBatchSize;

    this.registry = new WsRegistry({ maxBufferedBytes, maxReplayBufferSize });
    this.wss = null;
    this.server = null;
    this.heartbeatTimer = null;
    this.unsubscribers = [];
    this.lastBroadcastSeqByMatch = new Map();
    this.reconcilingMatches = new Set();
    this._onUpgrade = null;
  }

  attach(httpServer) {
    if (this.wss) {
      return this;
    }

    this.server = httpServer;
    this.wss = new WebSocketServer({
      noServer: true,
      maxPayload: this.maxPayloadBytes,
    });

    this._onUpgrade = async (req, socket, head) => {
      let parsedUrl;
      try {
        parsedUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      } catch {
        rejectUpgrade(socket, 400, 'Bad Request', 'Malformed WebSocket URL');
        return;
      }

      if (parsedUrl.pathname !== '/ws') {
        socket.destroy();
        return;
      }

      if (!isOriginAllowed(req.headers.origin)) {
        rejectUpgrade(socket, 403, 'Forbidden', 'Origin not allowed');
        return;
      }

      const matchId = parsedUrl.searchParams.get('matchId')?.trim() || '';
      if (!MATCH_ID_REGEX.test(matchId)) {
        rejectUpgrade(socket, 400, 'Bad Request', 'Invalid or missing matchId query parameter');
        return;
      }

      const rawSince = parsedUrl.searchParams.get('since');
      let since = 0;
      if (rawSince !== null && rawSince !== '') {
        if (!NONNEG_INT_REGEX.test(rawSince)) {
          rejectUpgrade(
            socket,
            400,
            'Bad Request',
            'Query parameter "since" must be a nonnegative integer'
          );
          return;
        }
        since = Number(rawSince);
        if (!Number.isSafeInteger(since) || since < 0) {
          rejectUpgrade(
            socket,
            400,
            'Bad Request',
            'Query parameter "since" must be a nonnegative safe integer'
          );
          return;
        }
      }

      try {
        const exists = await Match.exists({ matchId });
        if (!exists) {
          rejectUpgrade(socket, 404, 'Not Found', `Match "${matchId}" not found`);
          return;
        }
      } catch {
        rejectUpgrade(socket, 500, 'Internal Server Error', 'Unable to validate match');
        return;
      }

      if (socket.destroyed) return;

      this.wss.handleUpgrade(req, socket, head, (ws) => {
        this._handleConnection(ws, { matchId, since });
      });
    };

    httpServer.on('upgrade', this._onUpgrade);

    // Subscribe to committed match events via the broadcasting adapter.
    this.unsubscribers.push(
      this.broadcaster.subscribe('ball:created', (payload) => {
        this._handleBallCreated(payload);
      })
    );

    for (const lifecycleEvent of ['over:completed', 'innings:completed', 'match:completed', 'cycle:started']) {
      this.unsubscribers.push(
        this.broadcaster.subscribe(lifecycleEvent, (payload) => {
          if (!payload?.matchId) return;
          const raw = JSON.stringify(buildMatchEventMessage(lifecycleEvent, payload));
          this.registry.broadcastMatchEvent(payload.matchId, raw);
        })
      );
    }

    // Phase 5 prediction & leaderboard events (no ball `seq` assigned — never disrupts replay).
    for (const predEvent of ['prediction:window', 'over:result', 'leaderboard:update']) {
      this.unsubscribers.push(
        this.broadcaster.subscribe(predEvent, (payload) => {
          if (!payload?.matchId) return;
          this.registry.broadcastMatchEvent(payload.matchId, JSON.stringify(payload));
        })
      );
    }

    // Phase 6 approved chat & removal events (uses separate `chatSeq`, never ball `seq`).
    for (const chatEvent of ['chat:created', 'chat:removed']) {
      this.unsubscribers.push(
        this.broadcaster.subscribe(chatEvent, (payload) => {
          if (!payload?.matchId) return;
          this.registry.broadcastMatchEvent(payload.matchId, JSON.stringify(payload));
        })
      );
    }

    // Phase 7 async AI commentary & innings summary events (never modifies ball `seq`).
    for (const aiEvent of ['commentary:update', 'innings:summary']) {
      this.unsubscribers.push(
        this.broadcaster.subscribe(aiEvent, (payload) => {
          if (!payload?.matchId) return;
          this.registry.broadcastMatchEvent(payload.matchId, JSON.stringify(payload));
        })
      );
    }

    // Periodic native ping/pong heartbeat monitoring.
    this.heartbeatTimer = setInterval(() => {
      this._runHeartbeat();
    }, this.heartbeatIntervalMs);
    if (typeof this.heartbeatTimer.unref === 'function') {
      this.heartbeatTimer.unref();
    }

    return this;
  }

  _runHeartbeat() {
    for (const client of this.registry.getAllClients()) {
      if (client.closed) {
        this.registry.remove(client);
        continue;
      }

      if (!client.isAlive) {
        this.registry.remove(client);
        try {
          client.ws.terminate();
        } catch {
          // ignore
        }
        continue;
      }

      client.isAlive = false;
      try {
        client.ws.ping();
      } catch {
        this.registry.remove(client);
        try {
          client.ws.terminate();
        } catch {
          // ignore
        }
      }
    }
  }

  async _handleConnection(ws, { matchId, since }) {
    const client = {
      ws,
      matchId,
      since,
      mode: 'replaying',
      lastQueuedSeq: since,
      replayBuffer: [],
      isAlive: true,
      closed: false,
    };

    // STEP 1: Register BEFORE reading history so live deliveries during replay are buffered.
    this.registry.add(client);

    ws.on('pong', () => {
      client.isAlive = true;
    });

    ws.on('message', (rawData) => {
      this._handleIncomingMessage(client, rawData);
    });

    ws.on('close', () => {
      this.registry.remove(client);
    });

    ws.on('error', () => {
      this.registry.remove(client);
      try {
        ws.terminate();
      } catch {
        // ignore
      }
    });

    // Run race-safe historical replay & transition to live mode.
    await this._replayAndGoLive(client);
  }

  _handleIncomingMessage(client, rawData) {
    let parsed;
    try {
      const text = typeof rawData === 'string' ? rawData : rawData.toString('utf8');
      parsed = JSON.parse(text);
    } catch {
      this.registry.sendRaw(
        client,
        JSON.stringify({ type: 'error', message: 'Malformed JSON message ignored' })
      );
      return;
    }

    if (!parsed || typeof parsed !== 'object' || typeof parsed.type !== 'string') {
      this.registry.sendRaw(
        client,
        JSON.stringify({ type: 'error', message: 'Invalid message payload' })
      );
      return;
    }

    if (parsed.type === 'ping') {
      this.registry.sendRaw(client, JSON.stringify({ type: 'pong', timestamp: new Date().toISOString() }));
    }
  }

  async _replayAndGoLive(client) {
    let replayCount = 0;

    try {
      // STEP 2: Capture consistent persisted high-water mark.
      const latestBall = await Ball.findOne({ matchId: client.matchId })
        .sort({ seq: -1 })
        .select('seq')
        .lean();

      const highWaterSeq = latestBall?.seq ?? 0;

      // STEP 3: Replay missed balls in bounded ascending batches (`since < seq <= highWaterSeq`).
      let cursorSeq = client.since;
      while (cursorSeq < highWaterSeq && !client.closed) {
        const batch = await Ball.find({
          matchId: client.matchId,
          seq: { $gt: cursorSeq, $lte: highWaterSeq },
        })
          .sort({ seq: 1 })
          .limit(this.replayBatchSize)
          .lean();

        if (batch.length === 0) {
          break;
        }

        for (const ballDoc of batch) {
          if (client.closed) return;
          if (ballDoc.seq <= client.lastQueuedSeq) continue;

          const raw = JSON.stringify(buildBallMessage(ballDoc));
          if (!this.registry.sendRaw(client, raw, { isReplay: true })) {
            return;
          }
          client.lastQueuedSeq = ballDoc.seq;
          replayCount += 1;
        }

        cursorSeq = batch[batch.length - 1].seq;
      }

      if (client.closed) return;

      // STEP 4: Drain buffered live events SYNCHRONOUSLY (no await!) and switch to live.
      while (client.replayBuffer.length > 0 && !client.closed) {
        const pending = client.replayBuffer.splice(0, client.replayBuffer.length);
        pending.sort((a, b) => a.seq - b.seq);

        for (const item of pending) {
          if (client.closed) return;
          if (item.seq <= client.lastQueuedSeq) continue;
          if (!this.registry.sendRaw(client, item.raw, { isReplay: true })) {
            return;
          }
          client.lastQueuedSeq = item.seq;
          replayCount += 1;
        }
      }

      if (client.closed) return;

      client.mode = 'live';

      // STEP 5: Notify client that catch-up is complete.
      this.registry.sendRaw(
        client,
        JSON.stringify(
          buildSyncMessage({
            matchId: client.matchId,
            lastSeq: client.lastQueuedSeq,
            replayCount,
          })
        )
      );
    } catch {
      if (!client.closed) {
        this.registry.remove(client);
        try {
          client.ws.close(1011, 'Replay failed — please reconnect');
        } catch {
          try {
            client.ws.terminate();
          } catch {
            // ignore
          }
        }
      }
    }
  }

  _handleBallCreated(payload) {
    const ball = payload?.ball;
    if (!ball || !ball.matchId || !Number.isSafeInteger(ball.seq)) {
      return;
    }

    const matchId = ball.matchId;
    const prevSeq = this.lastBroadcastSeqByMatch.get(matchId);

    // Detect skipped committed ball (e.g. process failure before event emission)
    // and recover missing range directly from MongoDB.
    if (prevSeq !== undefined && ball.seq > prevSeq + 1) {
      this._reconcileCommittedGap(matchId, prevSeq, ball.seq);
      return;
    }

    if (prevSeq === undefined || ball.seq > prevSeq) {
      this.lastBroadcastSeqByMatch.set(matchId, ball.seq);
    }

    // Serialize ONCE and reuse the exact JSON string across all subscribers.
    const raw = JSON.stringify(buildBallMessage(ball));
    this.registry.broadcastBall(matchId, ball.seq, raw);
  }

  async _reconcileCommittedGap(matchId, afterSeq, upToSeq) {
    if (this.reconcilingMatches.has(matchId)) return;
    this.reconcilingMatches.add(matchId);

    try {
      const missingBalls = await Ball.find({
        matchId,
        seq: { $gt: afterSeq, $lte: upToSeq },
      })
        .sort({ seq: 1 })
        .lean();

      for (const ballDoc of missingBalls) {
        const raw = JSON.stringify(buildBallMessage(ballDoc));
        this.registry.broadcastBall(matchId, ballDoc.seq, raw);
        const currentMax = this.lastBroadcastSeqByMatch.get(matchId) ?? 0;
        if (ballDoc.seq > currentMax) {
          this.lastBroadcastSeqByMatch.set(matchId, ballDoc.seq);
        }
      }
    } catch (error) {
      console.error(`[WS] Gap reconciliation failed for "${matchId}":`, error?.message || error);
    } finally {
      this.reconcilingMatches.delete(matchId);
    }
  }

  getMetrics() {
    return this.registry.getMetrics();
  }

  async close() {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }

    for (const unsubscribe of this.unsubscribers) {
      unsubscribe();
    }
    this.unsubscribers = [];

    if (this.server && this._onUpgrade) {
      this.server.off('upgrade', this._onUpgrade);
      this._onUpgrade = null;
    }

    for (const client of this.registry.getAllClients()) {
      this.registry.remove(client);
      try {
        client.ws.close(1001, 'Server shutting down');
      } catch {
        try {
          client.ws.terminate();
        } catch {
          // ignore
        }
      }
    }

    if (this.wss) {
      await new Promise((resolve) => {
        this.wss.close(() => resolve());
      });
      this.wss = null;
    }

    this.server = null;
    this.lastBroadcastSeqByMatch.clear();
  }
}

export const matchWsHub = new MatchWebSocketHub();
