import { useState } from 'react';
import {
  CheckCircle2,
  Loader2,
  LogOut,
  Play,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { testSimulateBoundary } from '../services/authService.js';

export default function AdminDashboardPage() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const [probeState, setProbeState] = useState({
    loading: false,
    status: null,
    message: '',
  });

  function handleLogout() {
    logout();
    navigate('/login');
  }

  async function handleTestSimulationBoundary() {
    setProbeState({ loading: true, status: null, message: '' });
    try {
      const { status, data } = await testSimulateBoundary('demo');
      setProbeState({
        loading: false,
        status,
        message: data?.message || 'Unexpected success response.',
      });
    } catch (error) {
      setProbeState({
        loading: false,
        status: error.status || 'Error',
        message: error.message || 'Request failed.',
      });
    }
  }

  return (
    <div className="animate-fade-up space-y-8">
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
              Access is enforced server-side via JWT verification and{' '}
              <code className="font-mono text-accent">requireRole(&apos;admin&apos;)</code>.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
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

      <section className="rounded-3xl border border-border-subtle bg-surface p-6 sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-ink">
              Match Simulation Control (Coming Soon · Phase 3)
            </h2>
            <p className="mt-1 text-sm text-ink-muted">
              The live cricket engine is not implemented yet. You can verify that your
              admin Bearer token passes the backend RBAC boundary below (expected HTTP{' '}
              <code className="font-mono text-accent">501 Not Implemented</code>).
            </p>
          </div>
          <span className="rounded-full border border-warning/30 bg-warning-soft px-3 py-1 text-xs font-semibold uppercase tracking-wide text-warning">
            Phase 3 Stub
          </span>
        </div>

        <div className="mt-5 flex flex-col gap-4 sm:flex-row sm:items-center">
          <button
            type="button"
            onClick={handleTestSimulationBoundary}
            disabled={probeState.loading}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-accent px-5 py-2.5 text-sm font-semibold text-canvas transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-60"
          >
            {probeState.loading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                Checking endpoint…
              </>
            ) : (
              <>
                <Play className="h-4 w-4" aria-hidden="true" />
                Verify Admin Endpoint Access
              </>
            )}
          </button>
          <span className="font-mono text-xs text-ink-dim">
            POST /api/matches/demo/simulate
          </span>
        </div>

        {probeState.status !== null && (
          <div
            role="status"
            aria-live="polite"
            className={`mt-4 flex items-start gap-2.5 rounded-xl border px-4 py-3 text-sm ${
              probeState.status === 501
                ? 'border-accent/30 bg-accent-soft text-accent'
                : 'border-danger/30 bg-danger-soft text-danger'
            }`}
          >
            {probeState.status === 501 ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            <span>
              <strong>HTTP {probeState.status}:</strong> {probeState.message}
              {probeState.status === 501 &&
                ' (Admin authorization verified; simulation engine arrives in Phase 3.)'}
            </span>
          </div>
        )}
      </section>
    </div>
  );
}
