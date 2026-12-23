import { useCallback, useEffect, useMemo, useState } from 'react';
import { Loader2, RefreshCw, ShieldAlert, Target } from 'lucide-react';
import { Link } from 'react-router-dom';
import { fetchMyPredictions } from '../services/predictionService.js';

const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'pending', label: 'Pending' },
  { id: 'correct', label: 'Correct (10)' },
  { id: 'adjacent', label: 'Adjacent (3)' },
  { id: 'incorrect', label: 'Incorrect (0)' },
  { id: 'cancelled', label: 'Cancelled' },
];

export default function MyPredictionsPage() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('all');

  const loadHistory = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const { data: res } = await fetchMyPredictions('demo');
      setData(res);
    } catch (err) {
      setError(err.message || 'Unable to load prediction history.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  const filtered = useMemo(() => {
    const items = data?.predictions || [];
    if (filter === 'all') return items;
    if (filter === 'pending') return items.filter((p) => p.status === 'pending' || p.status === 'locked');
    if (filter === 'cancelled') return items.filter((p) => p.status === 'cancelled');
    return items.filter((p) => p.status === 'scored' && p.outcome === filter);
  }, [data, filter]);

  const summary = data?.summary;

  return (
    <div className="animate-fade-up space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="inline-flex items-center gap-2.5 text-2xl font-bold tracking-tight text-ink sm:text-3xl">
            <Target className="h-7 w-7 text-accent" aria-hidden="true" />
            My Predictions
          </h1>
          <p className="mt-1 text-sm text-ink-muted">
            Your persisted next-over predictions and server-calculated points.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadHistory}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-xl border border-border-strong bg-surface px-3.5 py-2 text-xs font-semibold text-ink hover:border-accent/50 hover:text-accent disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            Refresh
          </button>
          <Link
            to="/live-match"
            className="inline-flex items-center rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-canvas hover:bg-accent-hover"
          >
            Go to Live Match
          </Link>
        </div>
      </div>

      {/* Summary cards */}
      {summary && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          <div className="rounded-2xl border border-border-subtle bg-surface p-4">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-dim">
              Total Points
            </p>
            <p className="mt-1 font-mono text-2xl font-extrabold tabular-nums text-accent">
              {summary.totalPoints}
            </p>
          </div>
          <div className="rounded-2xl border border-border-subtle bg-surface p-4">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-dim">
              Submitted
            </p>
            <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-ink">
              {summary.totalSubmitted}
            </p>
          </div>
          <div className="rounded-2xl border border-border-subtle bg-surface p-4">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-dim">
              Correct
            </p>
            <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-accent">
              {summary.correctPredictions}
            </p>
          </div>
          <div className="rounded-2xl border border-border-subtle bg-surface p-4">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-dim">
              Accuracy
            </p>
            <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-ink">
              {Number(summary.accuracy).toFixed(1)}%
            </p>
          </div>
          <div className="rounded-2xl border border-border-subtle bg-surface p-4">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-dim">
              Current Cycle Rank
            </p>
            <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-warning">
              {summary.currentCycleRank ? `#${summary.currentCycleRank}` : '—'}
            </p>
          </div>
        </div>
      )}

      {/* Filter pills */}
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Filter predictions">
        {FILTERS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={filter === item.id}
            onClick={() => setFilter(item.id)}
            className={`rounded-xl px-3.5 py-1.5 text-xs font-semibold transition-colors ${
              filter === item.id
                ? 'bg-accent text-canvas'
                : 'border border-border-subtle bg-surface text-ink-muted hover:border-border-strong hover:text-ink'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {error && (
        <div role="alert" className="flex items-center gap-2 rounded-2xl border border-danger/30 bg-danger-soft px-4 py-3 text-sm text-danger">
          <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {loading && !data ? (
        <div className="flex items-center justify-center gap-2 rounded-3xl border border-border-subtle bg-surface py-12 text-sm text-ink-muted">
          <Loader2 className="h-5 w-5 animate-spin text-accent" aria-hidden="true" />
          Loading your predictions…
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-border-strong bg-surface/60 px-6 py-12 text-center">
          <p className="text-sm font-medium text-ink">No predictions found</p>
          <p className="mt-1 text-xs text-ink-dim">
            {filter === 'all'
              ? 'Head to the Live Match page to predict the next over.'
              : 'No predictions match this filter.'}
          </p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-3xl border border-border-subtle bg-surface">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[600px] text-left text-sm">
              <thead>
                <tr className="border-b border-border-subtle bg-canvas/50 text-[11px] uppercase tracking-wider text-ink-dim">
                  <th className="px-5 py-3 font-semibold">Cycle</th>
                  <th className="px-3 py-3 font-semibold">Inn / Over</th>
                  <th className="px-3 py-3 font-semibold">Predicted</th>
                  <th className="px-3 py-3 font-semibold">Actual</th>
                  <th className="px-3 py-3 text-right font-semibold">Points</th>
                  <th className="px-5 py-3 text-right font-semibold">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle">
                {filtered.map((p) => (
                  <tr key={p.id} className="hover:bg-surface-elevated/50">
                    <td className="px-5 py-3 font-mono text-xs text-ink-muted">
                      #{p.matchCycle}
                    </td>
                    <td className="px-3 py-3 font-medium text-ink">
                      Inn {p.innings} · Ov {p.over}
                    </td>
                    <td className="px-3 py-3">
                      <span className="rounded-lg border border-border-strong bg-canvas px-2 py-0.5 font-mono text-xs font-semibold text-ink">
                        {p.bucket}
                      </span>
                    </td>
                    <td className="px-3 py-3 font-mono text-xs text-ink-muted">
                      {p.actualRuns !== null && p.actualBucket
                        ? `${p.actualRuns} runs (${p.actualBucket})`
                        : '—'}
                    </td>
                    <td className="px-3 py-3 text-right font-mono font-bold tabular-nums">
                      {p.status === 'scored' ? (
                        <span
                          className={
                            p.points === 10
                              ? 'text-accent'
                              : p.points === 3
                                ? 'text-warning'
                                : 'text-ink-dim'
                          }
                        >
                          +{p.points}
                        </span>
                      ) : (
                        <span className="text-ink-dim">—</span>
                      )}
                    </td>
                    <td className="px-5 py-3 text-right">
                      <span
                        className={`inline-block rounded-full px-2.5 py-0.5 text-[11px] font-semibold capitalize ${
                          p.status === 'scored'
                            ? p.outcome === 'correct'
                              ? 'bg-accent-soft text-accent'
                              : p.outcome === 'adjacent'
                                ? 'bg-warning-soft text-warning'
                                : 'bg-surface-elevated text-ink-dim'
                            : p.status === 'locked'
                              ? 'bg-danger-soft text-danger'
                              : p.status === 'cancelled'
                                ? 'bg-surface-elevated text-ink-dim'
                                : 'bg-accent-soft/70 text-accent'
                        }`}
                      >
                        {p.status === 'scored' ? p.outcome : p.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
