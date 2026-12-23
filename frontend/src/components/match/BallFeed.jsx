import { ListOrdered } from 'lucide-react';

function getOutcomeBadge(ball) {
  if (ball.isWicket) {
    return { text: 'W', style: 'bg-danger text-white' };
  }
  if (ball.extrasType === 'wide') {
    return { text: 'WD', style: 'bg-warning-soft text-warning ring-1 ring-warning/40' };
  }
  if (ball.extrasType === 'no-ball') {
    return { text: 'NB', style: 'bg-warning-soft text-warning ring-1 ring-warning/40' };
  }
  if (ball.extrasType === 'bye') {
    return { text: `${ball.extras}B`, style: 'bg-sky-500/15 text-sky-300 ring-1 ring-sky-400/35' };
  }
  if (ball.extrasType === 'leg-bye') {
    return { text: `${ball.extras}LB`, style: 'bg-sky-500/15 text-sky-300 ring-1 ring-sky-400/35' };
  }
  if (ball.runsOffBat === 6) {
    return { text: '6', style: 'bg-accent text-canvas font-extrabold' };
  }
  if (ball.runsOffBat === 4) {
    return { text: '4', style: 'bg-accent-soft text-accent ring-1 ring-accent/40' };
  }
  return {
    text: String(ball.totalRuns),
    style: 'bg-surface-elevated text-ink-muted ring-1 ring-border-subtle',
  };
}

export default function BallFeed({
  balls,
  highlightSeq,
  onLoadHistory,
  historyLoading,
}) {
  return (
    <section
      aria-labelledby="ball-feed-heading"
      className="rounded-3xl border border-border-subtle bg-surface p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ListOrdered className="h-5 w-5 text-accent" aria-hidden="true" />
          <h2 id="ball-feed-heading" className="text-base font-bold text-ink">
            Ball-by-Ball Feed
          </h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-full border border-border-strong bg-canvas px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-ink-dim">
            AI updates asynchronously · Deterministic fallback
          </span>
          {onLoadHistory && (
            <button
              type="button"
              onClick={onLoadHistory}
              disabled={historyLoading}
              className="rounded-lg border border-border-strong bg-surface-elevated px-2.5 py-1 text-[11px] font-semibold text-ink-muted transition-colors hover:border-accent/50 hover:text-accent disabled:opacity-60"
            >
              {historyLoading ? 'Loading…' : 'Load full history'}
            </button>
          )}
        </div>
      </div>

      {!balls || balls.length === 0 ? (
        <div className="mt-5 rounded-2xl border border-dashed border-border-strong bg-canvas/50 px-4 py-8 text-center text-sm text-ink-dim">
          No deliveries persisted yet. Waiting for the simulator to bowl the first ball…
        </div>
      ) : (
        <ul className="mt-4 divide-y divide-border-subtle">
          {balls.map((ball) => {
            const badge = getOutcomeBadge(ball);
            const isHighlighted = ball.seq === highlightSeq;
            const isBoundary = ball.runsOffBat === 4 || ball.runsOffBat === 6;
            return (
              <li
                key={ball.seq}
                className={`flex items-start gap-3.5 py-3.5 transition-colors ${
                  ball.isWicket
                    ? 'rounded-xl bg-danger-soft/45 px-2.5 -mx-2.5'
                    : isHighlighted
                      ? isBoundary
                        ? 'animate-fade-up rounded-xl bg-accent-soft/60 px-2.5 -mx-2.5'
                        : 'animate-fade-up rounded-xl bg-surface-elevated/60 px-2.5 -mx-2.5'
                      : ''
                }`}
              >
                <div className="flex w-14 shrink-0 flex-col items-center gap-1 pt-0.5">
                  <span className="font-mono text-xs font-bold tabular-nums text-ink">
                    {ball.displayOver}
                  </span>
                  <span className="font-mono text-[10px] tabular-nums text-ink-dim">
                    #{ball.seq}
                  </span>
                </div>

                <span
                  className={`mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg font-mono text-xs font-bold ${badge.style}`}
                >
                  {badge.text}
                </span>

                <div className="min-w-0 flex-1">
                  <p className="text-xs font-medium text-ink-muted">
                    <span className="text-ink">{ball.bowler}</span> to{' '}
                    <span className="text-ink">{ball.batter}</span>
                    <span className="ml-2 text-ink-dim">
                      (Inn {ball.innings} · Cycle #{ball.matchCycle})
                    </span>
                  </p>
                  <p className="mt-1 text-sm text-ink">{ball.commentary}</p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] tabular-nums text-ink-dim">
                    <span>
                      Score: {ball.cumulativeRuns}/{ball.cumulativeWickets} · RR{' '}
                      {Number(ball.runRate).toFixed(2)}
                      {!ball.isLegal && ' · Illegal delivery'}
                    </span>
                    {ball.commentarySource === 'ai' ? (
                      <span className="rounded bg-accent-soft px-1.5 py-0.5 font-sans text-[9px] font-bold uppercase tracking-wide text-accent">
                        AI Commentary
                      </span>
                    ) : ball.commentaryStatus === 'pending' || ball.commentaryStatus === 'processing' ? (
                      <span className="rounded bg-warning-soft px-1.5 py-0.5 font-sans text-[9px] font-semibold uppercase tracking-wide text-warning">
                        Fallback · AI Pending
                      </span>
                    ) : (
                      <span className="rounded bg-surface-elevated px-1.5 py-0.5 font-sans text-[9px] font-semibold uppercase tracking-wide text-ink-dim">
                        Deterministic
                      </span>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
