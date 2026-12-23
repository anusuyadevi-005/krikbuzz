import fs from 'fs';
import path from 'path';
import WebSocket from 'ws';

/**
 * Reconnection stress test with 50 concurrent WebSocket clients.
 * Repeatedly disconnects random subsets while the simulator continues running,
 * reconnects using each client's last processed `seq`, and verifies:
 * - zero missing balls
 * - zero duplicate balls
 * - strictly ascending delivery order
 * - continuously connected clients remain unaffected
 * - live latency measured separately from replay duration
 */
const WS_URL = (process.env.WS_URL || 'ws://127.0.0.1:5000').replace(/\/+$/, '');
const API_URL = (process.env.API_URL || WS_URL.replace(/^ws/, 'http')).replace(/\/+$/, '');
const MATCH_ID = process.env.MATCH_ID || 'demo';
const NUM_CLIENTS = Number.parseInt(process.env.CLIENTS || '50', 10);
const ROUNDS = Number.parseInt(process.env.ROUNDS || '3', 10);
const ROUND_WAIT_MS = Number.parseInt(process.env.ROUND_WAIT_MS || '5500', 10);
const DISCONNECT_COUNT = Number.parseInt(process.env.DISCONNECT_COUNT || '12', 10);
const REPORT_PATH = process.env.REPORT_PATH || '';

function percentile(sorted, p) {
  if (sorted.length === 0) return null;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Math.round(sorted[idx] * 100) / 100;
}

function summarize(values) {
  if (values.length === 0) return { min: null, avg: null, p95: null, max: null, count: 0 };
  const s = [...values].sort((a, b) => a - b);
  return {
    min: Math.round(s[0] * 100) / 100,
    avg: Math.round((s.reduce((a, b) => a + b, 0) / s.length) * 100) / 100,
    p95: percentile(s, 95),
    max: Math.round(s[s.length - 1] * 100) / 100,
    count: s.length,
  };
}

async function fetchLastSeq() {
  const res = await fetch(`${API_URL}/api/matches/${encodeURIComponent(MATCH_ID)}`);
  if (!res.ok) throw new Error(`Snapshot fetch failed (${res.status})`);
  return (await res.json()).lastSeq ?? 0;
}

async function fetchBallsSince(since) {
  const res = await fetch(
    `${API_URL}/api/matches/${encodeURIComponent(MATCH_ID)}/balls?since=${since}`
  );
  if (!res.ok) throw new Error(`Balls fetch failed (${res.status})`);
  return (await res.json()).balls || [];
}

function connectClient(state, since) {
  return new Promise((resolve, reject) => {
    const connectStartedAt = Date.now();
    const ws = new WebSocket(
      `${WS_URL}/ws?matchId=${encodeURIComponent(MATCH_ID)}&since=${since}`
    );
    state.ws = ws;
    state.synced = false;

    ws.once('open', () => resolve());
    ws.once('error', (err) => reject(err));

    ws.on('message', (raw) => {
      const receivedAt = Date.now();
      let msg;
      try {
        msg = JSON.parse(raw.toString('utf8'));
      } catch {
        return;
      }

      if (msg.type === 'sync') {
        state.synced = true;
        if (state.isReconnecting) {
          state.replayDurationsMs.push(receivedAt - connectStartedAt);
          state.isReconnecting = false;
        }
        return;
      }

      if (msg.type !== 'ball' || !Number.isSafeInteger(msg.seq)) return;
      if (msg.seq <= state.baselineSeq) return;

      if (state.seen.has(msg.seq)) {
        state.duplicates += 1;
        return;
      }

      if (msg.seq < state.lastSeq) {
        state.outOfOrder += 1;
      }

      state.seen.add(msg.seq);
      if (msg.seq > state.lastSeq) state.lastSeq = msg.seq;

      if (!state.isReconnecting && state.synced && msg.timestamp) {
        const latency = receivedAt - new Date(msg.timestamp).getTime();
        if (latency >= 0) {
          state.liveLatenciesMs.push(latency);
        }
      }
    });
  });
}

async function run() {
  const baselineSeq = await fetchLastSeq();
  const states = Array.from({ length: NUM_CLIENTS }, (_, i) => ({
    id: i + 1,
    baselineSeq,
    lastSeq: baselineSeq,
    seen: new Set(),
    duplicates: 0,
    outOfOrder: 0,
    liveLatenciesMs: [],
    replayDurationsMs: [],
    isReconnecting: false,
    everDisconnected: false,
    ws: null,
    synced: false,
  }));

  await Promise.all(states.map((s) => connectClient(s, baselineSeq)));
  console.log(`[ReconnectStress] Connected ${NUM_CLIENTS} clients at baselineSeq=${baselineSeq}.`);

  let totalReconnects = 0;

  for (let round = 1; round <= ROUNDS; round += 1) {
    // Wait so some deliveries flow live
    await new Promise((r) => setTimeout(r, 3000));

    // Pick random subset to disconnect
    const pool = [...states].sort(() => Math.random() - 0.5).slice(0, DISCONNECT_COUNT);
    for (const c of pool) {
      c.isReconnecting = true;
      c.everDisconnected = true;
      try {
        c.ws.close(1000, 'Simulated network drop');
      } catch {
        // ignore
      }
    }

    // Let simulator keep generating deliveries while subset is offline
    await new Promise((r) => setTimeout(r, ROUND_WAIT_MS));

    // Reconnect each dropped client strictly from its last processed seq
    await Promise.all(pool.map((c) => connectClient(c, c.lastSeq)));
    totalReconnects += pool.length;
    console.log(`[ReconnectStress] Round ${round}/${ROUNDS}: reconnected ${pool.length} clients.`);
  }

  // Wait for final sync & trailing live delivery
  await new Promise((r) => setTimeout(r, 2500));

  const expectedBalls = await fetchBallsSince(baselineSeq);
  const expectedSeqs = expectedBalls.map((b) => b.seq);

  let missing = 0;
  let duplicates = 0;
  let outOfOrder = 0;
  const steadyLatencies = [];
  const reconnectedLiveLatencies = [];
  const replayDurations = [];

  for (const s of states) {
    duplicates += s.duplicates;
    outOfOrder += s.outOfOrder;
    replayDurations.push(...s.replayDurationsMs);

    if (s.everDisconnected) {
      reconnectedLiveLatencies.push(...s.liveLatenciesMs);
    } else {
      steadyLatencies.push(...s.liveLatenciesMs);
    }

    for (const seq of expectedSeqs) {
      if (!s.seen.has(seq)) missing += 1;
    }

    try {
      s.ws.close(1000, 'Stress test complete');
    } catch {
      // ignore
    }
  }

  const passed =
    expectedSeqs.length > 0 && missing === 0 && duplicates === 0 && outOfOrder === 0;

  const report = {
    environment: WS_URL.includes('127.0.0.1') || WS_URL.includes('localhost') ? 'local' : 'remote',
    clients: NUM_CLIENTS,
    rounds: ROUNDS,
    totalReconnects,
    expectedBallCount: expectedSeqs.length,
    missingDeliveries: missing,
    duplicateDeliveries: duplicates,
    outOfOrderDeliveries: outOfOrder,
    steadyClientsLiveLatencyMs: summarize(steadyLatencies),
    reconnectedClientsLiveLatencyMs: summarize(reconnectedLiveLatencies),
    replayDurationMs: summarize(replayDurations),
    passed,
    generatedAt: new Date().toISOString(),
  };

  if (REPORT_PATH) {
    const resolved = path.resolve(REPORT_PATH);
    fs.mkdirSync(path.dirname(resolved), { recursive: true });
    fs.writeFileSync(resolved, JSON.stringify(report, null, 2), 'utf8');
  }

  console.log('\n[ReconnectStress] Summary Report:');
  console.log(JSON.stringify(report, null, 2));

  if (!passed) {
    console.error('[ReconnectStress] FAILED.');
    process.exit(1);
  }
  console.log('[ReconnectStress] PASSED.');
}

run().catch((err) => {
  console.error('[ReconnectStress] Error:', err);
  process.exit(1);
});
