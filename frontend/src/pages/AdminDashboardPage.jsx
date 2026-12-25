import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Database,
  Loader2,
  LogOut,
  Play,
  Radio,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { useMatchWebSocket } from '../hooks/useMatchWebSocket.js';
import { fetchRealtimeStats } from '../services/adminService.js';
import { fetchAdminAiStats } from '../services/aiService.js';
import { fetchAdminChatStats } from '../services/chatService.js';
import { simulateNextBall } from '../services/matchService.js';
import { fetchAdminPredictionStats } from '../services/predictionService.js';

export default function AdminDashboardPage() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const { snapshot, loading: matchLoading, error: matchError, connectionState, refresh } =
    useMatchWebSocket('demo');

  const [simState, setSimState] = useState({
    loading: false,
    lastBall: null,
    error: '',
  });

  const [realtimeStats, setRealtimeStats] = useState(null);
  const [predictionStats, setPredictionStats] = useState(null);
  const [chatStats, setChatStats] = useState(null);
  const [aiStats, setAiStats] = useState(null);
  const [statsLoading, setStatsLoading] = useState(false);

  const loadRealtimeStats = useCallback(async () => {
    setStatsLoading(true);
    try {
      const [{ data: rt }, { data: ps }, { data: cs }, { data: ai }] = await Promise.all([
        fetchRealtimeStats(),
        fetchAdminPredictionStats(),
        fetchAdminChatStats(),
        fetchAdminAiStats(),
      ]);
      setRealtimeStats(rt);
      setPredictionStats(ps);
      setChatStats(cs);
      setAiStats(ai);
    } catch {
      // Keep last known metrics visible
    } finally {
      setStatsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadRealtimeStats();
    const id = setInterval(loadRealtimeStats, 5000);
    return () => clearInterval(id);
  }, [loadRealtimeStats]);

  function handleLogout() {
    logout();
    navigate('/login');
  }

  async function handleGenerateNextBall() {
    setSimState({ loading: true, lastBall: null, error: '' });
    try {
      const { data } = await simulateNextBall('demo');
      setSimState({
        loading: false,
        lastBall: data?.ball || null,
        error: '',
      });
      refresh();
      loadRealtimeStats();
    } catch (error) {
      setSimState({
        loading: false,
        lastBall: null,
        error: error.message || 'Unable to generate next delivery.',
      });
    }
  }

  const match = snapshot?.match;
  const simulator = realtimeStats?.simulator || snapshot?.simulator;

  return (
    <div className="animate-fade-up space-y-8">
      {/* Admin header card */}
      <section className="flex flex-col gap-5 rounded-3xl border border-danger/25 bg-surface p-6 sm:flex-row sm:items-center sm:justify-between sm:p-8">
        <div className="flex items-start gap-4">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-danger-soft text-danger ring-1 ring-danger/30">
            <ShieldCheck className="h-6 w-6" aria-hidden="true" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-2xl font-bold tracking-tight text-ink">
                Admin Dashboard
              </h1>
              <span className="rounded-full border border-danger/30 bg-danger-soft px-2.5 py-0.5 text-xs font-semibold uppercase tracking-wide text-danger">
                {user.role}
              </span>
            </div>
            <p className="mt-1 text-sm text-ink-muted">
              Signed in as <span className="font-medium text-ink">{user.name}</span> ({user.email})
            </p>
            <p className="mt-1 text-xs text-ink-dim">
              Metrics &amp; simulation endpoints are enforced server-side via JWT +{' '}
              <code className="font-mono text-accent">requireRole(&apos;admin&apos;)</code>.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Link
            to="/live-match"
            className="inline-flex items-center gap-2 rounded-xl border border-accent/40 bg-accent-soft px-4 py-2.5 text-sm font-semibold text-accent transition-colors hover:bg-accent/20"
          >
            <Activity className="h-4 w-4" aria-hidden="true" />
            Live Match
          </Link>
          <Link
            to="/dashboard"
            className="inline-flex items-center rounded-xl border border-border-strong bg-surface-elevated px-4 py-2.5 text-sm font-medium text-ink transition-colors hover:border-accent/50 hover:text-accent"
          >
            Fan View
          </Link>
          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex items-center gap-2 rounded-xl border border-border-strong bg-surface-elevated px-4 py-2.5 text-sm font-medium text-ink transition-colors hover:border-danger/50 hover:text-danger"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            Log out
          </button>
        </div>
      </section>

      {/* Real-time WebSocket Monitoring */}
      <section className="rounded-3xl border border-border-subtle bg-surface p-6 sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="inline-flex items-center gap-2 text-lg font-bold text-ink">
              <Radio className="h-5 w-5 text-accent" aria-hidden="true" />
              Real-Time WebSocket Metrics
            </h2>
            <p className="mt-1 text-xs text-ink-dim">
              Live data from <code className="font-mono text-accent">GET /api/admin/realtime-stats</code>{' '}
              · Broadcast duration measures server send loop only (not end-to-end client latency).
            </p>
          </div>
          <button
            type="button"
            onClick={loadRealtimeStats}
            disabled={statsLoading}
            className="inline-flex items-center gap-1.5 rounded-xl border border-border-strong bg-surface-elevated px-3.5 py-2 text-xs font-semibold text-ink hover:border-accent/50 hover:text-accent disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${statsLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
            Refresh Metrics
          </button>
        </div>

        <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          <div className="rounded-2xl border border-border-subtle bg-canvas p-4">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-dim">
              Active WS Clients
            </p>
            <p className="mt-1 font-mono text-xl font-bold tabular-nums text-accent">
              {realtimeStats?.activeConnections ?? '—'}
            </p>
            <p className="mt-0.5 text-[11px] text-ink-dim">
              demo: {realtimeStats?.connectionsPerMatch?.demo ?? 0}
            </p>
          </div>

          <div className="rounded-2xl border border-border-subtle bg-canvas p-4">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-dim">
              Committed / Last Seq
            </p>
            <p className="mt-1 font-mono text-xl font-bold tabular-nums text-ink">
              {realtimeStats?.totalCommittedDeliveries ?? '—'} / #{realtimeStats?.lastCommittedSeq ?? 0}
            </p>
          </div>

          <div className="rounded-2xl border border-border-subtle bg-canvas p-4">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-dim">
              Replayed Deliveries
            </p>
            <p className="mt-1 font-mono text-xl font-bold tabular-nums text-ink">
              {realtimeStats?.totalReplayedDeliveries ?? '—'}
            </p>
            <p className="mt-0.5 text-[11px] text-ink-dim">
              Reconnects (since&gt;0): {realtimeStats?.reconnectionCount ?? 0}
            </p>
          </div>

          <div className="rounded-2xl border border-border-subtle bg-canvas p-4">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-dim">
              Slow-Client Drops
            </p>
            <p className="mt-1 font-mono text-xl font-bold tabular-nums text-ink">
              {realtimeStats?.slowClientDisconnects ?? '—'}
            </p>
          </div>

          <div className="rounded-2xl border border-border-subtle bg-canvas p-4">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-dim">
              Server Broadcast (Last)
            </p>
            <p className="mt-1 font-mono text-xl font-bold tabular-nums text-accent">
              {realtimeStats ? `${realtimeStats.broadcastDurationMs.last} ms` : '—'}
            </p>
            <p className="mt-0.5 text-[11px] text-ink-dim">
              Avg: {realtimeStats ? `${realtimeStats.broadcastDurationMs.average} ms` : '—'}
            </p>
          </div>

          <div className="rounded-2xl border border-border-subtle bg-canvas p-4">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-dim">
              Backend Uptime
            </p>
            <p className="mt-1 font-mono text-xl font-bold tabular-nums text-ink">
              {realtimeStats ? `${realtimeStats.uptimeSeconds}s` : '—'}
            </p>
          </div>

          <div className="rounded-2xl border border-border-subtle bg-canvas p-4">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-dim">
              Simulator Status
            </p>
            <p className="mt-1 text-base font-bold text-ink">
              {simulator?.running ? 'Running' : 'Idle'}
            </p>
            <p className="mt-0.5 font-mono text-[11px] text-ink-dim">
              {simulator?.intervalMs ?? 2500}ms interval
            </p>
          </div>

          <div className="rounded-2xl border border-border-subtle bg-canvas p-4">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-dim">
              Dashboard Socket
            </p>
            <p className="mt-1 text-base font-bold capitalize text-accent">
              {connectionState}
            </p>
          </div>
        </div>
      </section>

      {/* Distributed Cluster & Redis Health */}
      <section className="rounded-3xl border border-border-subtle bg-surface p-6 sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-bold text-ink">Distributed Cluster &amp; Redis</h2>
            <p className="mt-1 text-xs text-ink-dim">
              Multi-instance coordination telemetry (Redis Pub/Sub, lease leadership &amp; presence TTL).
              Active WebSocket connections count browser tabs/clients, not unique authenticated users.
            </p>
          </div>
          <span
            className={`rounded-full border px-3 py-1 text-xs font-semibold uppercase ${
              realtimeStats?.redis?.connected
                ? 'border-accent/40 bg-accent-soft text-accent'
                : 'border-warning/40 bg-warning-soft text-warning'
            }`}
          >
            Redis:{' '}
            {!realtimeStats?.redis?.enabled
              ? 'Disabled (Single)'
              : realtimeStats.redis.connected
                ? 'Connected'
                : 'Disconnected'}
          </span>
        </div>

        <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {[
            { label: 'Cluster Mode', value: realtimeStats?.cluster?.mode ?? 'single-instance' },
            { label: 'Active Instances', value: realtimeStats?.cluster?.activeInstances ?? 1 },
            {
              label: 'Distributed WS Total',
              value:
                realtimeStats?.cluster?.totalDistributedConnections ??
                realtimeStats?.activeConnections ??
                '—',
            },
            { label: 'Leader Instance', value: realtimeStats?.cluster?.leaderInstanceId || 'local' },
            { label: 'PubSub Published', value: realtimeStats?.pubsub?.published ?? 0 },
            { label: 'Peer Events In', value: realtimeStats?.pubsub?.receivedFromPeers ?? 0 },
          ].map((stat) => (
            <div key={stat.label} className="rounded-2xl border border-border-subtle bg-canvas p-4">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-dim">
                {stat.label}
              </p>
              <p className="mt-1 truncate font-mono text-base font-bold tabular-nums text-ink">
                {stat.value}
              </p>
            </div>
          ))}
        </div>

        {Array.isArray(realtimeStats?.cluster?.instances) &&
          realtimeStats.cluster.instances.length > 0 && (
            <div className="mt-4 space-y-2">
              <p className="text-xs font-semibold text-ink-muted">Instance Heartbeats</p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {realtimeStats.cluster.instances.map((inst) => (
                  <div
                    key={inst.instanceId}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border-subtle bg-canvas px-3.5 py-2.5 text-xs"
                  >
                    <span className="font-mono font-semibold text-ink">{inst.instanceId}</span>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-ink-muted">
                        WS: {inst.localConnections ?? 0}
                      </span>
                      {inst.isLeader && (
                        <span className="rounded-full bg-accent-soft px-2 py-0.5 text-[10px] font-bold uppercase text-accent">
                          Leader
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
      </section>

      {/* Prediction & Settlement Metrics */}
      <section className="rounded-3xl border border-border-subtle bg-surface p-6 sm:p-8">
        <h2 className="text-lg font-bold text-ink">Prediction &amp; Settlement Metrics</h2>
        <p className="mt-1 text-xs text-ink-dim">
          Live operational counts from <code className="font-mono text-accent">GET /api/admin/prediction-stats</code>{' '}
          (no PII or manual point edits).
        </p>

        <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {[
            { label: 'Total Predictions', value: predictionStats?.totalPredictions ?? '—' },
            { label: 'Pending', value: predictionStats?.pendingPredictions ?? '—' },
            { label: 'Locked', value: predictionStats?.lockedPredictions ?? '—' },
            { label: 'Scored', value: predictionStats?.scoredPredictions ?? '—' },
            { label: 'Cancelled', value: predictionStats?.cancelledPredictions ?? '—' },
            { label: 'Points Awarded', value: predictionStats?.totalPointsAwarded ?? '—' },
            { label: 'Popular Bucket', value: predictionStats?.mostPopularBucket ?? '—' },
            { label: 'Unsettled Overs', value: predictionStats?.unsettledOvers ?? '—' },
            { label: 'Settlement Failures', value: predictionStats?.settlementFailures ?? '—' },
          ].map((stat) => (
            <div key={stat.label} className="rounded-2xl border border-border-subtle bg-canvas p-4">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-dim">
                {stat.label}
              </p>
              <p className="mt-1 font-mono text-xl font-bold tabular-nums text-ink">
                {stat.value}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Fan Chat & AI Moderation Metrics */}
      <section className="rounded-3xl border border-border-subtle bg-surface p-6 sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-bold text-ink">Fan Chat &amp; AI Moderation Metrics</h2>
            <p className="mt-1 text-xs text-ink-dim">
              Real telemetry from <code className="font-mono text-accent">GET /api/admin/chat-stats</code>{' '}
              (no API keys or abusive text exposed).
            </p>
          </div>
          <span
            className={`rounded-full border px-3 py-1 text-xs font-semibold uppercase ${
              chatStats?.serviceStatus === 'configured'
                ? 'border-accent/40 bg-accent-soft text-accent'
                : 'border-warning/40 bg-warning-soft text-warning'
            }`}
          >
            Gemini: {chatStats?.serviceStatus === 'configured' ? 'Configured' : 'Missing Key'}
          </span>
        </div>

        <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {[
            { label: 'Approved Messages', value: chatStats?.totalApprovedMessages ?? '—' },
            { label: 'Rejected Messages', value: chatStats?.totalRejectedMessages ?? '—' },
            { label: 'Rate-Limit Drops', value: chatStats?.rateLimitRejections ?? '—' },
            { label: 'Gemini Requests', value: chatStats?.geminiRequests ?? '—' },
            { label: 'Moderation Failures', value: chatStats?.moderationFailures ?? '—' },
            { label: 'Avg Mod Latency', value: chatStats ? `${chatStats.avgModerationResponseMs} ms` : '—' },
            { label: 'Deterministic Blocks', value: chatStats?.rejectionSources?.deterministic ?? 0 },
            { label: 'AI Blocks', value: chatStats?.rejectionSources?.gemini ?? 0 },
          ].map((stat) => (
            <div key={stat.label} className="rounded-2xl border border-border-subtle bg-canvas p-4">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-dim">
                {stat.label}
              </p>
              <p className="mt-1 font-mono text-xl font-bold tabular-nums text-ink">
                {stat.value}
              </p>
            </div>
          ))}
        </div>

        {chatStats?.rejectionCategories && Object.keys(chatStats.rejectionCategories).length > 0 && (
          <div className="mt-4 flex flex-wrap items-center gap-2 text-xs text-ink-muted">
            <span className="font-semibold text-ink">Rejection categories:</span>
            {Object.entries(chatStats.rejectionCategories).map(([cat, count]) => (
              <span
                key={cat}
                className="rounded-full border border-danger/30 bg-danger-soft px-2.5 py-0.5 font-mono text-[11px] text-danger"
              >
                {cat}: {count}
              </span>
            ))}
          </div>
        )}
      </section>

      {/* AI Commentary, Q&A & Token Metrics */}
      <section className="rounded-3xl border border-border-subtle bg-surface p-6 sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-bold text-ink">AI Commentary, Q&amp;A &amp; Summaries</h2>
            <p className="mt-1 text-xs text-ink-dim">
              Real metrics from <code className="font-mono text-accent">GET /api/admin/ai-stats</code>{' '}
              · Model: <code className="font-mono text-ink">{aiStats?.gemini?.model ?? 'gemini-3.5-flash-lite'}</code>
            </p>
          </div>
          <span
            className={`rounded-full border px-3 py-1 text-xs font-semibold uppercase ${
              aiStats?.gemini?.configured
                ? 'border-accent/40 bg-accent-soft text-accent'
                : 'border-warning/40 bg-warning-soft text-warning'
            }`}
          >
            {aiStats?.gemini?.configured ? 'Gemini Connected' : 'API Key Missing'}
          </span>
        </div>

        <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {[
            { label: 'Commentary Jobs', value: aiStats?.commentary?.totalJobs ?? '—' },
            { label: 'AI Generated', value: aiStats?.commentary?.generatedCount ?? '—' },
            { label: 'Pending / Backlog', value: aiStats?.commentary?.queueBacklog ?? '—' },
            { label: 'Failed Jobs', value: aiStats?.commentary?.failedCount ?? '—' },
            { label: 'AI Coverage', value: aiStats ? `${aiStats.commentary.coveragePercent}%` : '—' },
            { label: 'Avg AI Latency', value: aiStats ? `${aiStats.commentary.avgGenerationLatencyMs} ms` : '—' },
            { label: 'Q&A Requests', value: aiStats?.qa?.totalRequests ?? '—' },
            { label: 'Grounded Answers', value: aiStats?.qa?.groundedAnswers ?? '—' },
            { label: 'Refusals', value: aiStats?.qa?.unsupportedRefusals ?? '—' },
            { label: 'Innings Summaries', value: aiStats?.summaries?.generatedCount ?? '—' },
            { label: 'Total Tokens', value: aiStats?.gemini?.tokenUsage?.totalTokens ?? 0 },
            { label: 'Quota Errors', value: aiStats?.gemini?.quotaErrors ?? 0 },
          ].map((stat) => (
            <div key={stat.label} className="rounded-2xl border border-border-subtle bg-canvas p-4">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-dim">
                {stat.label}
              </p>
              <p className="mt-1 font-mono text-xl font-bold tabular-nums text-ink">
                {stat.value}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Demo Match Controls */}
      <section className="rounded-3xl border border-border-subtle bg-surface p-6 sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-bold text-ink">Manual Ball Simulation Control</h2>
            <p className="mt-1 text-sm text-ink-muted">
              Uses the same serialized persistence and WebSocket broadcast pipeline as the automatic simulator.
            </p>
          </div>
          {match && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-accent/30 bg-accent-soft px-3 py-1 font-mono text-xs font-semibold text-accent">
              <Database className="h-3.5 w-3.5" aria-hidden="true" />
              {match.score.runs}/{match.score.wickets} ({match.score.overs}) · #{match.lastSeq}
            </span>
          )}
        </div>

        {matchLoading && !match ? (
          <div className="mt-5 flex items-center gap-2 text-sm text-ink-muted">
            <Loader2 className="h-4 w-4 animate-spin text-accent" aria-hidden="true" />
            Connecting to demo match…
          </div>
        ) : matchError && !match ? (
          <div className="mt-5 flex items-start gap-2.5 rounded-xl border border-danger/30 bg-danger-soft px-4 py-3 text-sm text-danger">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{matchError}</span>
          </div>
        ) : null}

        <div className="mt-6 flex flex-col gap-4 sm:flex-row sm:items-center">
          <button
            type="button"
            onClick={handleGenerateNextBall}
            disabled={simState.loading}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-accent px-5 py-2.5 text-sm font-semibold text-canvas transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-60"
          >
            {simState.loading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                Generating delivery…
              </>
            ) : (
              <>
                <Play className="h-4 w-4" aria-hidden="true" />
                Generate Next Ball
              </>
            )}
          </button>
          <span className="font-mono text-xs text-ink-dim">
            POST /api/matches/demo/simulate
          </span>
        </div>

        {simState.lastBall && (
          <div
            role="status"
            aria-live="polite"
            className="mt-4 flex items-start gap-2.5 rounded-xl border border-accent/30 bg-accent-soft px-4 py-3 text-sm text-accent"
          >
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              <strong>Committed Seq #{simState.lastBall.seq}</strong> (Over{' '}
              {simState.lastBall.displayOver}): {simState.lastBall.commentary}
            </span>
          </div>
        )}

        {simState.error && (
          <div
            role="alert"
            className="mt-4 flex items-start gap-2.5 rounded-xl border border-danger/30 bg-danger-soft px-4 py-3 text-sm text-danger"
          >
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{simState.error}</span>
          </div>
        )}
      </section>
    </div>
  );
}
