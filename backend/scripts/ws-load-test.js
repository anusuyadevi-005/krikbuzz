import fs from 'fs';
import path from 'path';
import WebSocket from 'ws';

/**
 * Mandatory 50-client native WebSocket load test.
 *
 * Usage:
 *   node scripts/ws-load-test.js
 *
 * Optional env / CLI flags:
 *   WS_URL=ws://localhost:5000
 *   API_URL=http://localhost:5000
 *   MATCH_ID=demo
 *   CLIENTS=50
 *   DURATION_SEC=60
 *   MAX_LATENCY_MS=1000
 *   REPORT_PATH=./ws-load-report.json
 */
const WS_URL = (process.env.WS_URL || 'ws://127.0.0.1:5000').replace(/\/+$/, '');
const API_URL = (process.env.API_URL || WS_URL.replace(/^ws/, 'http')).replace(/\/+$/, '');
const MATCH_ID = process.env.MATCH_ID || 'demo';
const NUM_CLIENTS = Number.parseInt(process.env.CLIENTS || '50', 10);
const DURATION_SEC = Number.parseInt(process.env.DURATION_SEC || '60', 10);
const MAX_LATENCY_MS = Number.parseInt(process.env.MAX_LATENCY_MS || '1000', 10);
const REPORT_PATH = process.env.REPORT_PATH || '';

function percentile(sorted, p) {
  if (sorted.length === 0) return null;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Math.round(sorted[idx] * 100) / 100;
}

function summarizeLatencies(values) {
  if (values.length === 0) {
    return { min: null, avg: null, median: null, p95: null, p99: null, max: null, count: 0 };
  }
  const sorted = [...values].sort((a, b) => a - b);
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  return {
    min: Math.round(sorted[0] * 100) / 100,
    avg: Math.round((sum / sorted.length) * 100) / 100,
    median: percentile(sorted, 50),
    p95: percentile(sorted, 95),
    p99: percentile(sorted, 99),
    max: Math.round(sorted[sorted.length - 1] * 100) / 100,
    count: sorted.length,
  };
}

async function fetchAuthoritativeLastSeq() {
  const res = await fetch(`${API_URL}/api/matches/${encodeURIComponent(MATCH_ID)}`);
  if (!res.ok) {
    throw new Error(`Failed to fetch authoritative snapshot (${res.status})`);
  }
  const data = await res.json();
  return data.lastSeq ?? 0;
}

async function fetchAuthoritativeBallsSince(since) {
  const res = await fetch(
    `${API_URL}/api/matches/${encodeURIComponent(MATCH_ID)}/balls?since=${since}`
  );
  if (!res.ok) {
    throw new Error(`Failed to fetch authoritative balls (${res.status})`);
  }
  const data = await res.json();
  return data.balls || [];
}

async function run() {
  const startedAt = Date.now();
  const baselineSeq = await fetchAuthoritativeLastSeq();
  console.log(
    `[LoadTest] Starting: clients=${NUM_CLIENTS}, matchId=${MATCH_ID}, duration=${DURATION_SEC}s, baselineSeq=${baselineSeq}, maxLatency=${MAX_LATENCY_MS}ms`
  );

  let connectionFailures = 0;
  let activePeak = 0;
  const clients = [];

  function createClient(id) {
    return new Promise((resolve) => {
      const ws = new WebSocket(`${WS_URL}/ws?matchId=${encodeURIComponent(MATCH_ID)}&since=${baselineSeq}`);
      const state = {
        id,
        ws,
        open: false,
        synced: false,
        receivedSeqs: [],
        seenSet: new Set(),
        duplicates: 0,
        outOfOrder: 0,
        latencies: [],
        lastSeq: baselineSeq,
      };

      ws.on('open', () => {
        state.open = true;
        const currentActive = clients.filter((c) => c.open).length;
        if (currentActive > activePeak) activePeak = currentActive;
        resolve(state);
      });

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
          return;
        }

        if (msg.type !== 'ball' || !Number.isSafeInteger(msg.seq)) return;
        if (msg.seq <= baselineSeq) return;

        if (state.seenSet.has(msg.seq)) {
          state.duplicates += 1;
          return;
        }

        if (msg.seq < state.lastSeq) {
          state.outOfOrder += 1;
        }

        state.seenSet.add(msg.seq);
        state.receivedSeqs.push(msg.seq);
        if (msg.seq > state.lastSeq) state.lastSeq = msg.seq;

        // Measure commit-to-client delivery latency (same clock in local benchmark).
        if (state.synced && msg.timestamp) {
          const latencyMs = receivedAt - new Date(msg.timestamp).getTime();
          if (latencyMs >= 0) {
            state.latencies.push(latencyMs);
          }
        }
      });

      ws.on('error', () => {
        if (!state.open) {
          connectionFailures += 1;
          resolve(state);
        }
      });

      ws.on('close', () => {
        state.open = false;
      });

      clients.push(state);
    });
  }

  // Connect all clients concurrently
  await Promise.all(Array.from({ length: NUM_CLIENTS }, (_, i) => createClient(i + 1)));
  const activeAfterConnect = clients.filter((c) => c.open).length;
  console.log(`[LoadTest] Connected ${activeAfterConnect}/${NUM_CLIENTS} clients (failures=${connectionFailures}).`);

  // Run for the configured duration
  await new Promise((r) => setTimeout(r, DURATION_SEC * 1000));

  // Query authoritative persisted balls from REST (NOT from tested clients!)
  const expectedBalls = await fetchAuthoritativeBallsSince(baselineSeq);
  const expectedSeqs = expectedBalls.map((b) => b.seq);
  const expectedMaxSeq = expectedSeqs.length > 0 ? expectedSeqs[expectedSeqs.length - 1] : baselineSeq;

  // Measure actual simulator inter-delivery intervals from persisted MongoDB timestamps.
  const simIntervals = [];
  for (let i = 1; i < expectedBalls.length; i += 1) {
    const prevTs = Date.parse(expectedBalls[i - 1].timestamp);
    const currTs = Date.parse(expectedBalls[i].timestamp);
    if (Number.isFinite(prevTs) && Number.isFinite(currTs) && currTs >= prevTs) {
      simIntervals.push(currTs - prevTs);
    }
  }
  const maxSimulatorIntervalMs = simIntervals.length > 0 ? Math.max(...simIntervals) : null;

  // Brief grace period (1000ms) for in-flight packets committed right before cutoff.
  await new Promise((r) => setTimeout(r, 1000));

  let totalMissing = 0;
  let totalDuplicates = 0;
  let totalOutOfOrder = 0;
  let totalExpectedDeliveries = 0;
  let totalReceivedDeliveries = 0;
  const allLatencies = [];

  for (const c of clients) {
    if (!c.open && c.receivedSeqs.length === 0) continue;
    totalDuplicates += c.duplicates;
    totalOutOfOrder += c.outOfOrder;
    allLatencies.push(...c.latencies);

    for (const seq of expectedSeqs) {
      totalExpectedDeliveries += 1;
      if (c.seenSet.has(seq)) {
        totalReceivedDeliveries += 1;
      } else {
        totalMissing += 1;
      }
    }
  }

  const endActive = clients.filter((c) => c.open).length;
  for (const c of clients) {
    try {
      c.ws.close(1000, 'Load test complete');
    } catch {
      // ignore
    }
  }

  const latencySummary = summarizeLatencies(allLatencies);
  const deliveryPercentage =
    totalExpectedDeliveries > 0
      ? Math.round((totalReceivedDeliveries / totalExpectedDeliveries) * 10000) / 100
      : 100;
  const totalDurationSec = Math.round(((Date.now() - startedAt) / 1000) * 100) / 100;

  const passed =
    connectionFailures === 0 &&
    expectedSeqs.length > 0 &&
    totalMissing === 0 &&
    totalDuplicates === 0 &&
    totalOutOfOrder === 0 &&
    (latencySummary.max === null || latencySummary.max <= MAX_LATENCY_MS);

  const report = {
    environment: WS_URL.includes('127.0.0.1') || WS_URL.includes('localhost') ? 'local' : 'remote',
    wsUrl: WS_URL,
    matchId: MATCH_ID,
    configuredClients: NUM_CLIENTS,
    activePeakClients: activePeak,
    activeEndClients: endActive,
    connectionFailures,
    baselineSeq,
    expectedMaxSeq,
    expectedBallCount: expectedSeqs.length,
    totalExpectedDeliveries,
    totalReceivedDeliveries,
    deliveryPercentage,
    missingDeliveries: totalMissing,
    duplicateDeliveries: totalDuplicates,
    outOfOrderDeliveries: totalOutOfOrder,
    latencyMs: latencySummary,
    maxSimulatorIntervalMs,
    maxAllowedLatencyMs: MAX_LATENCY_MS,
    totalDurationSec,
    passed,
    generatedAt: new Date().toISOString(),
  };

  if (REPORT_PATH) {
    const resolved = path.resolve(REPORT_PATH);
    fs.mkdirSync(path.dirname(resolved), { recursive: true });
    fs.writeFileSync(resolved, JSON.stringify(report, null, 2), 'utf8');
    console.log(`[LoadTest] JSON report saved to ${resolved}`);
  }

  console.log('\n[LoadTest] Summary Report:');
  console.log(JSON.stringify(report, null, 2));

  if (!passed) {
    console.error('[LoadTest] FAILED thresholds.');
    process.exit(1);
  }

  console.log('[LoadTest] PASSED all assertions.');
}

run().catch((err) => {
  console.error('[LoadTest] Error:', err);
  process.exit(1);
});
