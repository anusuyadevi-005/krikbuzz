import { performance } from 'perf_hooks';
import { WebSocket } from 'ws';

/**
 * Manages match-specific WebSocket subscriptions, backpressure safety,
 * and real-time operational metrics (zero fabricated stats).
 */
export class WsRegistry {
  constructor({ maxBufferedBytes = 1024 * 1024, maxReplayBufferSize = 2000 } = {}) {
    this.maxBufferedBytes = maxBufferedBytes;
    this.maxReplayBufferSize = maxReplayBufferSize;

    /** @type {Map<string, Set<object>>} */
    this.connectionsByMatch = new Map();

    // Real metrics
    this.metrics = {
      totalBroadcastBalls: 0,
      totalReplayedDeliveries: 0,
      reconnectionCount: 0,
      slowClientDisconnects: 0,
      broadcastDurationLastMs: 0,
      broadcastDurationTotalMs: 0,
      broadcastCount: 0,
    };
  }

  add(client) {
    let room = this.connectionsByMatch.get(client.matchId);
    if (!room) {
      room = new Set();
      this.connectionsByMatch.set(client.matchId, room);
    }
    room.add(client);

    if (client.since > 0) {
      this.metrics.reconnectionCount += 1;
    }
  }

  remove(client) {
    client.closed = true;
    client.replayBuffer.length = 0;

    const room = this.connectionsByMatch.get(client.matchId);
    if (!room) return;
    room.delete(client);
    if (room.size === 0) {
      this.connectionsByMatch.delete(client.matchId);
    }
  }

  getActiveCount() {
    let total = 0;
    for (const room of this.connectionsByMatch.values()) {
      total += room.size;
    }
    return total;
  }

  getConnectionsPerMatch() {
    const result = {};
    for (const [matchId, room] of this.connectionsByMatch.entries()) {
      result[matchId] = room.size;
    }
    return result;
  }

  getAllClients() {
    const all = [];
    for (const room of this.connectionsByMatch.values()) {
      for (const client of room) {
        all.push(client);
      }
    }
    return all;
  }

  /**
   * Sends a pre-serialized JSON string safely with readyState & backpressure guards.
   * Returns false if the socket was closed/removed or dropped due to slow consumption.
   */
  sendRaw(client, rawJson, { isReplay = false } = {}) {
    if (client.closed || client.ws.readyState !== WebSocket.OPEN) {
      return false;
    }

    if (client.ws.bufferedAmount > this.maxBufferedBytes) {
      this.metrics.slowClientDisconnects += 1;
      this.remove(client);
      try {
        client.ws.close(1013, 'Slow consumer — reconnect with last processed seq');
      } catch {
        try {
          client.ws.terminate();
        } catch {
          // ignore
        }
      }
      return false;
    }

    try {
      client.ws.send(rawJson);
      if (isReplay) {
        this.metrics.totalReplayedDeliveries += 1;
      }
      return true;
    } catch {
      this.remove(client);
      try {
        client.ws.terminate();
      } catch {
        // ignore
      }
      return false;
    }
  }

  /**
   * Fans out a pre-serialized ball message to every subscriber of `matchId`.
   * Replaying clients buffer the event safely; live clients receive it immediately.
   * Does zero MongoDB queries and isolates individual client errors.
   */
  broadcastBall(matchId, seq, rawJson) {
    const room = this.connectionsByMatch.get(matchId);
    if (!room || room.size === 0) {
      return;
    }

    const startedAt = performance.now();

    // Snapshot iteration set in case a slow/broken client removes itself during send.
    for (const client of Array.from(room)) {
      if (client.closed) {
        this.remove(client);
        continue;
      }

      if (seq <= client.lastQueuedSeq) {
        continue;
      }

      if (client.mode === 'replaying') {
        if (client.replayBuffer.length >= this.maxReplayBufferSize) {
          this.metrics.slowClientDisconnects += 1;
          this.remove(client);
          try {
            client.ws.close(1013, 'Replay buffer exceeded — reconnect from last seq');
          } catch {
            try {
              client.ws.terminate();
            } catch {
              // ignore
            }
          }
          continue;
        }
        client.replayBuffer.push({ seq, raw: rawJson });
        continue;
      }

      if (this.sendRaw(client, rawJson, { isReplay: false })) {
        client.lastQueuedSeq = seq;
      }
    }

    const durationMs = performance.now() - startedAt;
    this.metrics.totalBroadcastBalls += 1;
    this.metrics.broadcastCount += 1;
    this.metrics.broadcastDurationLastMs = durationMs;
    this.metrics.broadcastDurationTotalMs += durationMs;
  }

  /**
   * Broadcasts non-ball match lifecycle messages only to live clients.
   */
  broadcastMatchEvent(matchId, rawJson) {
    const room = this.connectionsByMatch.get(matchId);
    if (!room || room.size === 0) return;

    for (const client of Array.from(room)) {
      if (client.mode === 'live' && !client.closed) {
        this.sendRaw(client, rawJson, { isReplay: false });
      }
    }
  }

  getMetrics() {
    const averageMs =
      this.metrics.broadcastCount > 0
        ? this.metrics.broadcastDurationTotalMs / this.metrics.broadcastCount
        : 0;

    return {
      activeConnections: this.getActiveCount(),
      connectionsPerMatch: this.getConnectionsPerMatch(),
      totalBroadcastBalls: this.metrics.totalBroadcastBalls,
      totalReplayedDeliveries: this.metrics.totalReplayedDeliveries,
      reconnectionCount: this.metrics.reconnectionCount,
      slowClientDisconnects: this.metrics.slowClientDisconnects,
      broadcastDurationMs: {
        last: Math.round(this.metrics.broadcastDurationLastMs * 1000) / 1000,
        average: Math.round(averageMs * 1000) / 1000,
        note: 'Server-side serialization and socket write loop duration only — not end-to-end client delivery latency.',
      },
    };
  }
}
