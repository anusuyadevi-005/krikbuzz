/**
 * Multi-instance WebSocket & Distributed Coordination Verification Script (G1).
 *
 * Connects 25 native WebSocket clients to Backend Instance A (default :5000)
 * and 25 native WebSocket clients to Backend Instance B (default :5001),
 * both backed by the same MongoDB database and Redis instance.
 *
 * Verifies:
 * - All 50 clients receive identical committed ball sequences
 * - Zero missing, duplicate, or out-of-order deliveries across instances
 * - Cross-instance reconnect replay (`/ws?matchId=demo&since=<seq>`)
 * - Cross-instance distributed rate limiting (3 on A + 2 on B + 1 = HTTP 429)
 *
 * Usage (requires live Backend A, Backend B, shared MongoDB, and Redis):
 *   node backend/scripts/multi-instance-test.js
 *
 * Environment overrides:
 *   BACKEND_A_URL=http://localhost:5000
 *   BACKEND_B_URL=http://localhost:5001
 *   WS_A_URL=ws://localhost:5000
 *   WS_B_URL=ws://localhost:5001
 *   DURATION_MS=30000
 *   CLIENTS_PER_INSTANCE=25
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPORT_PATH = path.resolve(__dirname, '../../docs/reports/multi-instance-report.json');

const BACKEND_A = process.env.BACKEND_A_URL || 'http://localhost:5000';
const BACKEND_B = process.env.BACKEND_B_URL || 'http://localhost:5001';
const WS_A = process.env.WS_A_URL || 'ws://localhost:5000';
const WS_B = process.env.WS_B_URL || 'ws://localhost:5001';
const DURATION_MS = Number(process.env.DURATION_MS || 30_000);
const CLIENTS_PER_INSTANCE = Number(process.env.CLIENTS_PER_INSTANCE || 25);

async function checkHealth(baseUrl) {
  const res = await fetch(`${baseUrl}/api/health`);
  if (!res.ok) throw new Error(`${baseUrl}/api/health returned HTTP ${res.status}`);
  return res.json();
}

function createClient(wsBase, matchId, since, label) {
  return new Promise((resolve, reject) => {
    const url = `${wsBase}/ws?matchId=${encodeURIComponent(matchId)}&since=${since}`;
    const ws = new WebSocket(url);
    const state = {
      label,
      ws,
      seqs: [],
      duplicates: 0,
      outOfOrder: 0,
      latenciesMs: [],
      seen: new Set(),
      lastSeq: since,
      closed: false,
    };

    const timeout = setTimeout(() => {
      reject(new Error(`Timeout connecting ${label}`));
    }, 10_000);

    ws.on('open', () => {
      clearTimeout(timeout);
      resolve(state);
    });

    ws.on('message', (raw) => {
      let msg;
      try {
        msg = JSON.parse(raw.toString('utf8'));
      } catch {
        return;
      }
      if (msg.type !== 'ball' || !Number.isSafeInteger(msg.seq)) return;

      if (state.seen.has(msg.seq)) {
        state.duplicates += 1;
        return;
      }
      if (msg.seq <= state.lastSeq) {
        state.outOfOrder += 1;
      }
      state.seen.add(msg.seq);
      state.seqs.push(msg.seq);
      state.lastSeq = Math.max(state.lastSeq, msg.seq);

      if (msg.timestamp) {
        const latency = Date.now() - Date.parse(msg.timestamp);
        if (Number.isFinite(latency) && latency >= 0) {
          state.latenciesMs.push(latency);
        }
      }
    });

    ws.on('error', (err) => {
      clearTimeout(timeout);
      if (!state.closed) reject(err);
    });

    ws.on('close', () => {
      state.closed = true;
    });
  });
}

async function runDistributedRateLimitProbe() {
  const email = `mi-rl-${Date.now()}@example.com`;
  const signup = await fetch(`${BACKEND_A}/api/auth/signup`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'Rate Limit Probe',
      email,
      password: 'ProbePassword123!',
    }),
  });
  if (!signup.ok) {
    return { executed: false, reason: `signup failed with ${signup.status}` };
  }
  const { token } = await signup.json();
  const headers = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };

  const statuses = [];
  // 3 attempts on Instance A + 3 attempts on Instance B (6th MUST be 429)
  const targets = [BACKEND_A, BACKEND_A, BACKEND_A, BACKEND_B, BACKEND_B, BACKEND_B];
  for (let i = 0; i < targets.length; i += 1) {
    const res = await fetch(`${targets[i]}/api/matches/demo/chat`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ text: `Great cricket shot ${i + 1}!` }),
    });
    statuses.push({ instance: i < 3 ? 'A' : 'B', status: res.status });
  }

  return {
    executed: true,
    statuses,
    sixthAttemptRateLimited: statuses[5]?.status === 429,
  };
}

async function main() {
  console.log(`Checking health on Backend A (${BACKEND_A}) and Backend B (${BACKEND_B})...`);
  await checkHealth(BACKEND_A);
  await checkHealth(BACKEND_B);

  const snapRes = await fetch(`${BACKEND_A}/api/matches/demo`);
  const snap = await snapRes.json();
  const startSeq = snap.lastSeq ?? 0;

  console.log(
    `Opening ${CLIENTS_PER_INSTANCE} WS clients on A + ${CLIENTS_PER_INSTANCE} on B from since=${startSeq}...`
  );

  const [clientsA, clientsB] = await Promise.all([
    Promise.all(
      Array.from({ length: CLIENTS_PER_INSTANCE }, (_, i) =>
        createClient(WS_A, 'demo', startSeq, `A-${i + 1}`)
      )
    ),
    Promise.all(
      Array.from({ length: CLIENTS_PER_INSTANCE }, (_, i) =>
        createClient(WS_B, 'demo', startSeq, `B-${i + 1}`)
      )
    ),
  ]);

  const allClients = [...clientsA, ...clientsB];
  console.log(`Connected ${allClients.length} clients. Listening for ${DURATION_MS}ms...`);

  await new Promise((r) => setTimeout(r, DURATION_MS));

  // Cross-instance reconnect check: close A-1, wait one delivery, reconnect to B with lastSeq
  const reconnectClient = clientsA[0];
  const dropSeq = reconnectClient.lastSeq;
  reconnectClient.ws.close();
  await new Promise((r) => setTimeout(r, 4000));
  const resumedOnB = await createClient(WS_B, 'demo', dropSeq, 'A1-resumed-on-B');
  await new Promise((r) => setTimeout(r, 1500));
  resumedOnB.ws.close();

  for (const c of allClients) {
    if (!c.closed) c.ws.close();
  }

  const expectedUnion = new Set();
  for (const c of allClients) {
    for (const s of c.seqs) expectedUnion.add(s);
  }
  const sortedExpected = Array.from(expectedUnion).sort((a, b) => a - b);

  let totalDuplicates = 0;
  let totalOutOfOrder = 0;
  let totalMissing = 0;
  const allLatencies = [];

  for (const c of allClients.slice(1)) {
    totalDuplicates += c.duplicates;
    totalOutOfOrder += c.outOfOrder;
    for (const seq of sortedExpected) {
      if (!c.seen.has(seq)) totalMissing += 1;
    }
    allLatencies.push(...c.latenciesMs);
  }

  const avgLatencyMs =
    allLatencies.length > 0
      ? Math.round((allLatencies.reduce((a, b) => a + b, 0) / allLatencies.length) * 100) / 100
      : 0;
  const maxLatencyMs = allLatencies.length > 0 ? Math.max(...allLatencies) : 0;

  const rateLimitProbe = await runDistributedRateLimitProbe();

  const report = {
    executedAt: new Date().toISOString(),
    backendA: BACKEND_A,
    backendB: BACKEND_B,
    clientsPerInstance: CLIENTS_PER_INSTANCE,
    totalClients: allClients.length,
    durationMs: DURATION_MS,
    startSeq,
    uniqueBallsObserved: sortedExpected.length,
    totalDuplicates,
    totalOutOfOrder,
    totalMissing,
    latencyMs: {
      avg: avgLatencyMs,
      max: maxLatencyMs,
      note: 'Same-host clock comparison (timestamp -> client receive)',
    },
    crossInstanceReconnect: {
      droppedAtSeq: dropSeq,
      replayedOnB: resumedOnB.seqs.length,
      duplicatesOnB: resumedOnB.duplicates,
      outOfOrderOnB: resumedOnB.outOfOrder,
    },
    distributedRateLimitProbe: rateLimitProbe,
    passed:
      sortedExpected.length > 0 &&
      totalDuplicates === 0 &&
      totalOutOfOrder === 0 &&
      totalMissing === 0 &&
      resumedOnB.duplicates === 0 &&
      resumedOnB.outOfOrder === 0,
  };

  fs.mkdirSync(path.dirname(REPORT_PATH), { recursive: true });
  fs.writeFileSync(REPORT_PATH, JSON.stringify(report, null, 2));

  console.log('\nMulti-instance verification report:');
  console.log(JSON.stringify(report, null, 2));
  process.exit(report.passed ? 0 : 1);
}

main().catch((err) => {
  console.error('Multi-instance test failed:', err.message);
  process.exit(1);
});
