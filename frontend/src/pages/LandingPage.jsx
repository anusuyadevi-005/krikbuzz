import { Link } from 'react-router-dom';
import {
  ArrowRight,
  CheckCircle2,
  LogIn,
  ShieldAlert,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import ConnectionStatus from '../components/ConnectionStatus.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { PLANNED_FEATURES } from '../utils/features.js';

/**
 * Branded landing screen.
 * Shows real backend health status, auth entry points, and clearly labeled planned modules.
 */
export default function LandingPage({ health }) {
  const { isAuthenticated, isAdmin, user } = useAuth();

  return (
    <div className="animate-fade-up space-y-10">
      {/* Hero section */}
      <section className="relative overflow-hidden rounded-3xl border border-border-subtle bg-surface px-6 py-10 sm:px-10 sm:py-14">
        <div
          className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-accent/10 blur-3xl"
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute -bottom-24 -left-24 h-64 w-64 rounded-full bg-danger/5 blur-3xl"
          aria-hidden="true"
        />

        <div className="relative max-w-3xl">
          <div className="inline-flex items-center gap-2 rounded-full border border-accent/30 bg-accent-soft px-3.5 py-1 text-xs font-semibold uppercase tracking-wider text-accent">
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            Phase 4 · Native WebSocket &amp; Replay Active
          </div>

          <h1 className="mt-5 text-3xl font-extrabold tracking-tight text-ink sm:text-5xl">
            Krikbuzz <span className="text-accent">Live</span>
          </h1>

          <p className="mt-2 text-lg font-medium text-ink-muted sm:text-xl">
            Real-Time AI-Powered Cricket Match Centre
          </p>

          <p className="mt-5 max-w-2xl text-sm leading-relaxed text-ink-muted sm:text-base">
            A scalable, mobile-first cricket match centre powered by native WebSockets
            (<code className="font-mono text-accent">/ws</code>), strict monotonic sequence
            replay, automatic reconnection, JWT authentication, and an always-live simulated
            T20 match engine persisted in MongoDB.
          </p>

          {/* Primary Auth / Dashboard CTAs */}
          <div className="mt-7 flex flex-wrap items-center gap-3">
            <Link
              to="/live-match"
              className="inline-flex items-center gap-2 rounded-xl bg-accent px-5 py-2.5 text-sm font-semibold text-canvas transition-colors hover:bg-accent-hover"
            >
              <span>Watch Demo Match</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
            {isAuthenticated ? (
              <Link
                to={isAdmin ? '/admin' : '/dashboard'}
                className="inline-flex items-center gap-2 rounded-xl border border-border-strong bg-surface-elevated px-5 py-2.5 text-sm font-semibold text-ink transition-colors hover:border-accent/60 hover:text-accent"
              >
                <span>Open {isAdmin ? 'Admin' : 'Fan'} Dashboard</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            ) : (
              <>
                <Link
                  to="/signup"
                  className="inline-flex items-center gap-2 rounded-xl border border-border-strong bg-surface-elevated px-5 py-2.5 text-sm font-semibold text-ink transition-colors hover:border-accent/60 hover:text-accent"
                >
                  <UserPlus className="h-4 w-4" aria-hidden="true" />
                  Create Fan Account
                </Link>
                <Link
                  to="/login"
                  className="inline-flex items-center gap-2 rounded-xl border border-border-subtle bg-surface px-5 py-2.5 text-sm font-semibold text-ink-muted transition-colors hover:border-accent/60 hover:text-accent"
                >
                  <LogIn className="h-4 w-4" aria-hidden="true" />
                  Log in
                </Link>
              </>
            )}
          </div>

          <div className="mt-6 flex flex-wrap items-center gap-3 text-xs font-medium">
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-accent/25 bg-accent-soft px-3 py-1.5 text-accent">
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              {isAuthenticated
                ? `Signed in as ${user.name} (${user.role})`
                : 'Health, Auth, RBAC & Match Engine Active'}
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-danger/25 bg-danger-soft px-3 py-1.5 text-danger">
              <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
              WebSockets, Predictions, Chat &amp; AI Coming Soon
            </span>
          </div>
        </div>
      </section>

      {/* Live backend connection status */}
      <ConnectionStatus
        status={health.status}
        latencyMs={health.latencyMs}
        lastChecked={health.lastChecked}
        error={health.error}
        endpoint={health.endpoint}
        onRetry={health.retry}
        variant="card"
      />

      {/* Placeholder navigation / planned modules */}
      <section aria-labelledby="planned-modules-heading" className="space-y-4">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2
              id="planned-modules-heading"
              className="text-xl font-bold tracking-tight text-ink"
            >
              Planned Match Centre Modules
            </h2>
            <p className="mt-1 text-sm text-ink-muted">
              Navigation shells are wired up below. Each feature is intentionally
              unimplemented until its scheduled phase.
            </p>
          </div>
          <span className="text-xs font-medium uppercase tracking-wider text-ink-dim">
            4 Planned Routes
          </span>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {PLANNED_FEATURES.map((feature) => {
            const Icon = feature.icon;
            return (
              <Link
                key={feature.id}
                to={feature.path}
                className="group flex flex-col justify-between rounded-2xl border border-border-subtle bg-surface p-5 transition-all duration-200 hover:-translate-y-0.5 hover:border-accent/50 hover:bg-surface-elevated"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-surface-elevated text-accent ring-1 ring-border-subtle transition-colors group-hover:bg-accent-soft group-hover:ring-accent/30">
                      <Icon className="h-5 w-5" aria-hidden="true" />
                    </span>
                    <span className="rounded-full border border-border-strong bg-canvas px-2.5 py-0.5 text-[11px] font-medium text-ink-dim">
                      {feature.phase}
                    </span>
                  </div>

                  <h3 className="mt-4 text-base font-semibold text-ink">
                    {feature.title}
                  </h3>
                  <p
                    className={`mt-1 inline-block text-[11px] font-semibold uppercase tracking-wider ${
                      feature.implemented ? 'text-accent' : 'text-danger/90'
                    }`}
                  >
                    {feature.statusLabel}
                  </p>
                  <p className="mt-2.5 text-sm leading-relaxed text-ink-muted">
                    {feature.summary}
                  </p>
                </div>

                <div className="mt-5 inline-flex items-center gap-1.5 text-xs font-semibold text-accent">
                  <span>
                    {feature.implemented ? 'Open live match' : 'View planned contract'}
                  </span>
                  <ArrowRight
                    className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5"
                    aria-hidden="true"
                  />
                </div>
              </Link>
            );
          })}
        </div>
      </section>
    </div>
  );
}
