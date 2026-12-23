import { Activity, Clock3, FlaskConical, RefreshCw } from 'lucide-react';
import TeamBadge from './TeamBadge.jsx';

export default function MatchHeader({ match, lastUpdated, onRefresh }) {
  const isCompleted = match.status === 'completed';

  return (
    <header className="rounded-3xl border border-border-subtle bg-surface p-5 sm:p-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider ${
                isCompleted
                  ? 'border-warning/40 bg-warning-soft text-warning'
                  : 'border-accent/40 bg-accent-soft text-accent'
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  isCompleted ? 'bg-warning' : 'bg-accent animate-status-pulse'
                }`}
                aria-hidden="true"
              />
              {isCompleted ? 'Completed' : 'Live'}
            </span>

            <span className="inline-flex items-center gap-1 rounded-full border border-warning/30 bg-warning-soft px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-warning">
              <FlaskConical className="h-3 w-3" aria-hidden="true" />
              Simulated Match
            </span>

            <span className="rounded-full border border-border-strong bg-canvas px-2.5 py-0.5 text-[11px] font-medium text-ink-muted">
              {match.format} · Cycle #{match.matchCycle} · Innings {match.innings}
            </span>
          </div>

          <div className="flex items-center gap-3">
            <TeamBadge
              code={match.teams.teamA.code}
              shortName={match.teams.teamA.name}
              size="sm"
            />
            <h1 className="text-xl font-extrabold tracking-tight text-ink sm:text-2xl">
              {match.teams.teamA.name}{' '}
              <span className="text-sm font-medium text-ink-dim">vs</span>{' '}
              {match.teams.teamB.name}
            </h1>
            <TeamBadge
              code={match.teams.teamB.code}
              shortName={match.teams.teamB.name}
              size="sm"
            />
          </div>

          <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-dim">
            <span className="inline-flex items-center gap-1">
              <Activity className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
              Temporary HTTP polling (~2s) — native WebSockets arrive in Phase 4
            </span>
            {lastUpdated && (
              <span className="inline-flex items-center gap-1">
                <Clock3 className="h-3.5 w-3.5" aria-hidden="true" />
                Updated {lastUpdated.toLocaleTimeString()}
              </span>
            )}
          </p>
        </div>

        <button
          type="button"
          onClick={onRefresh}
          className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl border border-border-strong bg-surface-elevated px-4 py-2 text-xs font-semibold text-ink transition-colors hover:border-accent/60 hover:text-accent"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          Refresh
        </button>
      </div>
    </header>
  );
}
