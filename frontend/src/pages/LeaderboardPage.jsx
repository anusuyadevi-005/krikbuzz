import { useCallback, useEffect, useState } from 'react';
import { Award, Loader2, RefreshCw, ShieldAlert, Trophy } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { useMatchWebSocket } from '../hooks/useMatchWebSocket.js';
import { fetchLeaderboard } from '../services/predictionService.js';

export default function LeaderboardPage() {
  const { user } = useAuth();
  const { leaderboardVersion } = useMatchWebSocket('demo');

  const [scope, setScope] = useState('cycle'); // 'cycle' | 'all'
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadLeaderboard = useCallback(async () => {
    setError('');
    try {
      const { data: res } = await fetchLeaderboard('demo', { scope });
      setData(res);
    } catch (err) {
      setError(err.message || 'Unable to load leaderboard.');
    } finally {
      setLoading(false);
    }
  }, [scope]);

  useEffect(() => {
    setLoading(true);
    loadLeaderboard();
  }, [loadLeaderboard]);

  // Real-time refresh whenever the server emits `leaderboard_update`.
  useEffect(() => {
    if (leaderboardVersion > 0) {
      loadLeaderboard();
    }
  }, [leaderboardVersion, loadLeaderboard]);

  const rows = data?.leaderboard || [];
  const topThree = rows.slice(0, 3);

  return (
    <div className="animate-fade-up space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="inline-flex items-center gap-2.5 text-2xl font-bold tracking-tight text-ink sm:text-3xl">
            <Trophy className="h-7 w-7 text-accent" aria-hidden="true" />
            Live Leaderboard
          </h1>
          <p className="mt-1 text-sm text-ink-muted">
            {scope === 'cycle'
              ? `Current match cycle${data?.matchCycle ? ` (#${data.matchCycle})` : ''} standings`
              : 'All-time standings across all match cycles'}{' '}
            · Updates automatically via WebSocket.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-border-subtle bg-surface p-1">
            {[
              { id: 'cycle', label: 'Current Cycle' },
              { id: 'all', label: 'All-Time' },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setScope(item.id)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                  scope === item.id
                    ? 'bg-accent text-canvas'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={loadLeaderboard}
            className="inline-flex items-center gap-1.5 rounded-xl border border-border-strong bg-surface px-3.5 py-2 text-xs font-semibold text-ink hover:border-accent/50 hover:text-accent"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Refresh
          </button>
        </div>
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
          Loading leaderboard…
        </div>
      ) : rows.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-border-strong bg-surface/60 px-6 py-12 text-center">
          <Trophy className="mx-auto h-9 w-9 text-ink-dim" aria-hidden="true" />
          <p className="mt-3 text-base font-semibold text-ink">No scored predictions yet</p>
          <p className="mt-1 text-sm text-ink-muted">
            Submit a next-over prediction during the live match to claim the #1 spot!
          </p>
          <Link
            to="/live-match"
            className="mt-5 inline-flex items-center rounded-xl bg-accent px-5 py-2.5 text-sm font-semibold text-canvas hover:bg-accent-hover"
          >
            Predict Next Over
          </Link>
        </div>
      ) : (
        <>
          {/* Top 3 podium cards */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            {topThree.map((entry) => {
              const isMe = user?.id === entry.userId;
              const badgeColor =
                entry.rank === 1
                  ? 'border-amber-400/40 bg-amber-400/10 text-amber-300'
                  : entry.rank === 2
                    ? 'border-slate-300/35 bg-slate-300/10 text-slate-200'
                    : 'border-orange-400/35 bg-orange-400/10 text-orange-300';

              return (
                <div
                  key={entry.userId}
                  className={`rounded-2xl border p-5 transition-colors ${
                    isMe
                      ? 'border-accent bg-accent-soft/40'
                      : 'border-border-subtle bg-surface'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span
                      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-bold ${badgeColor}`}
                    >
                      <Award className="h-3.5 w-3.5" aria-hidden="true" />
                      #{entry.rank}
                    </span>
                    {isMe && (
                      <span className="rounded bg-accent-soft px-2 py-0.5 text-[10px] font-bold uppercase text-accent">
                        You
                      </span>
                    )}
                  </div>
                  <p className="mt-3 truncate text-lg font-bold text-ink">
                    {entry.name}
                  </p>
                  <p className="mt-1 font-mono text-2xl font-extrabold tabular-nums text-accent">
                    {entry.points} <span className="text-xs font-medium text-ink-muted">pts</span>
                  </p>
                  <p className="mt-2 text-xs text-ink-muted">
                    {entry.correctPredictions}/{entry.totalPredictions} exact ·{' '}
                    {Number(entry.accuracy).toFixed(1)}% accuracy
                  </p>
                </div>
              );
            })}
          </div>

          {/* Full standings table */}
          <div className="overflow-hidden rounded-3xl border border-border-subtle bg-surface">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] text-left text-sm">
                <thead>
                  <tr className="border-b border-border-subtle bg-canvas/50 text-[11px] uppercase tracking-wider text-ink-dim">
                    <th className="px-5 py-3 font-semibold">Rank</th>
                    <th className="px-3 py-3 font-semibold">Fan</th>
                    <th className="px-3 py-3 text-right font-semibold">Points</th>
                    <th className="px-3 py-3 text-right font-semibold">Exact</th>
                    <th className="px-3 py-3 text-right font-semibold">Scored</th>
                    <th className="px-5 py-3 text-right font-semibold">Accuracy</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-subtle">
                  {rows.map((entry) => {
                    const isMe = user?.id === entry.userId;
                    return (
                      <tr
                        key={entry.userId}
                        className={
                          isMe
                            ? 'bg-accent-soft/45'
                            : 'hover:bg-surface-elevated/50'
                        }
                      >
                        <td className="px-5 py-3 font-mono font-bold tabular-nums text-ink">
                          #{entry.rank}
                        </td>
                        <td className="px-3 py-3 font-medium text-ink">
                          {entry.name}
                          {isMe && (
                            <span className="ml-2 rounded bg-accent-soft px-1.5 py-0.5 text-[10px] font-bold uppercase text-accent">
                              You
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-3 text-right font-mono font-extrabold tabular-nums text-accent">
                          {entry.points}
                        </td>
                        <td className="px-3 py-3 text-right font-mono tabular-nums text-ink-muted">
                          {entry.correctPredictions}
                        </td>
                        <td className="px-3 py-3 text-right font-mono tabular-nums text-ink-muted">
                          {entry.totalPredictions}
                        </td>
                        <td className="px-5 py-3 text-right font-mono tabular-nums text-ink-muted">
                          {Number(entry.accuracy).toFixed(1)}%
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
