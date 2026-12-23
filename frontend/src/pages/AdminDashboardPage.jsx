import { useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Database,
  Loader2,
  LogOut,
  Play,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { useLiveMatch } from '../hooks/useLiveMatch.js';
import { simulateNextBall } from '../services/matchService.js';

export default function AdminDashboardPage() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const { snapshot, loading: matchLoading, error: matchError, refresh } =
    useLiveMatch('demo');

  const [simState, setSimState] = useState({
    loading: false,
    lastBall: null,
    error: '',
  });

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
    } catch (error) {
      setSimState({
        loading: false,
        lastBall: null,
        error: error.message || 'Unable to generate next delivery.',
      });
    }
  }

  const match = snapshot?.match;
  const simulator = snapshot?.simulator;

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
              Simulation endpoint is protected server-side via JWT +{' '}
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

      {/* Live Demo Match Telemetry */}
      <section className="rounded-3xl border border-border-subtle bg-surface p-6 sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-bold text-ink">Demo Match Simulator Telemetry</h2>
            <p className="mt-1 text-sm text-ink-muted">
              Real-time state from <code className="font-mono text-accent">GET /api/matches/demo</code>{' '}
              (temporary ~2s polling).
            </p>
          </div>
          <span
            className={`rounded-full border px-3 py-1 text-xs font-semibold uppercase tracking-wide ${
              simulator?.running
                ? 'border-accent/40 bg-accent-soft text-accent'
                : 'border-warning/40 bg-warning-soft text-warning'
            }`}
          >
            {simulator?.running ? 'Simulator Running' : 'Simulator Idle / Stopped'}
          </span>
        </div>

        {matchLoading && !match ? (
          <div className="mt-6 flex items-center gap-2 text-sm text-ink-muted">
            <Loader2 className="h-4 w-4 animate-spin text-accent" aria-hidden="true" />
            Loading demo match telemetry…
          </div>
        ) : matchError && !match ? (
          <div className="mt-5 flex items-start gap-2.5 rounded-xl border border-danger/30 bg-danger-soft px-4 py-3 text-sm text-danger">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{matchError}</span>
          </div>
        ) : match ? (
          <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <div className="rounded-2xl border border-border-subtle bg-canvas p-4">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-dim">
                Match Status
              </p>
              <p className="mt-1 text-base font-bold capitalize text-ink">
                {match.status}
              </p>
            </div>

            <div className="rounded-2xl border border-border-subtle bg-canvas p-4">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-dim">
                Innings / Cycle
              </p>
              <p className="mt-1 text-base font-bold text-ink">
                Inn {match.innings} · #{match.matchCycle}
              </p>
            </div>

            <div className="rounded-2xl border border-border-subtle bg-canvas p-4">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-dim">
                Score
              </p>
              <p className="mt-1 font-mono text-base font-bold tabular-nums text-accent">
                {match.score.runs}/{match.score.wickets} ({match.score.overs})
              </p>
            </div>

            <div className="rounded-2xl border border-border-subtle bg-canvas p-4">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-dim">
                Last Seq
              </p>
              <p className="mt-1 font-mono text-base font-bold tabular-nums text-ink">
                #{match.lastSeq}
              </p>
            </div>

            <div className="rounded-2xl border border-border-subtle bg-canvas p-4">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-dim">
                Stored Balls
              </p>
              <p className="mt-1 inline-flex items-center gap-1.5 font-mono text-base font-bold tabular-nums text-ink">
                <Database className="h-4 w-4 text-accent" aria-hidden="true" />
                {simulator?.totalStoredBalls ?? 0}
              </p>
            </div>

            <div className="rounded-2xl border border-border-subtle bg-canvas p-4">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-dim">
                Interval
              </p>
              <p className="mt-1 font-mono text-base font-bold tabular-nums text-ink">
                {simulator?.intervalMs ?? 2500}ms
              </p>
            </div>
          </div>
        ) : null}

        {/* Manual single-ball trigger */}
        <div className="mt-6 flex flex-col gap-4 border-t border-border-subtle pt-5 sm:flex-row sm:items-center">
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
            POST /api/matches/demo/simulate · Serialized &amp; replay-safe (no destructive reset)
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
