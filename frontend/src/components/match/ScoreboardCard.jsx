import { Trophy, Zap } from 'lucide-react';
import TeamBadge from './TeamBadge.jsx';

function getBallChipStyle(ball) {
  if (ball.isWicket) {
    return {
      label: 'W',
      className: 'border-danger/50 bg-danger text-white font-bold',
    };
  }
  if (ball.extrasType === 'wide') {
    return {
      label: ball.extras > 1 ? `Wd+${ball.extras - 1}` : 'Wd',
      className: 'border-warning/40 bg-warning-soft text-warning font-semibold',
    };
  }
  if (ball.extrasType === 'no-ball') {
    return {
      label: ball.runsOffBat > 0 ? `Nb+${ball.runsOffBat}` : 'Nb',
      className: 'border-warning/40 bg-warning-soft text-warning font-semibold',
    };
  }
  if (ball.extrasType === 'bye') {
    return {
      label: `${ball.extras}B`,
      className: 'border-sky-400/35 bg-sky-500/15 text-sky-300 font-semibold',
    };
  }
  if (ball.extrasType === 'leg-bye') {
    return {
      label: `${ball.extras}LB`,
      className: 'border-sky-400/35 bg-sky-500/15 text-sky-300 font-semibold',
    };
  }
  if (ball.runsOffBat === 6) {
    return {
      label: '6',
      className: 'border-emerald-400/60 bg-accent text-canvas font-extrabold',
    };
  }
  if (ball.runsOffBat === 4) {
    return {
      label: '4',
      className: 'border-accent/50 bg-accent-soft text-accent font-bold',
    };
  }
  if (ball.totalRuns === 0) {
    return {
      label: '•',
      className: 'border-border-strong bg-canvas text-ink-dim',
    };
  }
  return {
    label: String(ball.totalRuns),
    className: 'border-border-strong bg-surface-elevated text-ink font-semibold',
  };
}

export default function ScoreboardCard({ match, recentBalls }) {
  const battingTeamObj =
    match.teams.teamA.name === match.battingTeam
      ? match.teams.teamA
      : match.teams.teamB;
  const { striker, nonStriker, bowler } = match.currentPlayers || {};

  // Show oldest -> newest left-to-right for the recent ball strip.
  const orderedRecent = [...(recentBalls || [])].slice(0, 12).reverse();

  return (
    <section
      aria-label="Live scoreboard"
      className="sticky top-[65px] z-20 rounded-3xl border border-border-subtle bg-surface/95 p-5 shadow-xl shadow-black/30 backdrop-blur-md sm:static sm:p-6"
    >
      {/* Result banner when a match cycle completes */}
      {match.result && (
        <div
          role="status"
          className="mb-4 flex items-center gap-2.5 rounded-2xl border border-accent/40 bg-accent-soft px-4 py-3 text-sm font-semibold text-accent"
        >
          <Trophy className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{match.result.summary} — Next cycle begins automatically.</span>
        </div>
      )}

      {/* Main score row */}
      <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div className="flex items-center gap-3.5">
          <TeamBadge code={battingTeamObj.code} shortName={battingTeamObj.name} />
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-ink-dim">
              {battingTeamObj.name} · Innings {match.innings}
              {match.isFreeHit && (
                <span className="ml-2 inline-flex items-center gap-1 rounded bg-warning-soft px-1.5 py-0.5 text-[10px] font-bold text-warning">
                  <Zap className="h-3 w-3" aria-hidden="true" />
                  FREE HIT
                </span>
              )}
            </p>
            <div className="mt-1 flex flex-wrap items-baseline gap-2.5">
              <span className="text-3xl font-extrabold tabular-nums tracking-tight text-ink sm:text-5xl">
                {match.score.runs}/{match.score.wickets}
              </span>
              <span className="text-base font-medium tabular-nums text-ink-muted sm:text-xl">
                ({match.score.overs} ov)
              </span>
            </div>
          </div>
        </div>

        {/* Rates & Chase Info */}
        <div className="flex flex-wrap gap-3 text-xs sm:text-sm">
          <div className="rounded-xl border border-border-subtle bg-canvas px-3.5 py-2">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-dim">
              CRR
            </p>
            <p className="mt-0.5 font-mono font-bold tabular-nums text-accent">
              {Number(match.score.runRate ?? 0).toFixed(2)}
            </p>
          </div>

          {match.target !== null && (
            <div className="rounded-xl border border-border-subtle bg-canvas px-3.5 py-2">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-dim">
                Target
              </p>
              <p className="mt-0.5 font-mono font-bold tabular-nums text-ink">
                {match.target}
              </p>
            </div>
          )}

          {match.required && (
            <>
              <div className="rounded-xl border border-border-subtle bg-canvas px-3.5 py-2">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-dim">
                  Need
                </p>
                <p className="mt-0.5 font-mono font-bold tabular-nums text-warning">
                  {match.required.runsRequired} in {match.required.ballsRemaining}b
                </p>
              </div>
              <div className="rounded-xl border border-border-subtle bg-canvas px-3.5 py-2">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-dim">
                  RRR
                </p>
                <p className="mt-0.5 font-mono font-bold tabular-nums text-danger">
                  {match.required.requiredRunRate !== null
                    ? Number(match.required.requiredRunRate).toFixed(2)
                    : '—'}
                </p>
              </div>
            </>
          )}

          <div className="rounded-xl border border-border-subtle bg-canvas px-3.5 py-2">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-dim">
              Last Seq
            </p>
            <p className="mt-0.5 font-mono font-bold tabular-nums text-ink">
              #{match.lastSeq}
            </p>
          </div>
        </div>
      </div>

      {/* Innings 1 summary bar while chasing */}
      {match.innings1Summary && (
        <p className="mt-3 text-xs text-ink-muted">
          1st Innings: <span className="font-semibold text-ink">{match.innings1Summary.battingTeam}</span>{' '}
          {match.innings1Summary.runs}/{match.innings1Summary.wickets} ({match.innings1Summary.overs} ov)
        </p>
      )}

      {/* Active crease batters & bowler */}
      <div className="mt-5 grid grid-cols-1 gap-3 border-t border-border-subtle pt-4 md:grid-cols-3">
        <div className="rounded-2xl border border-accent/25 bg-canvas/80 px-4 py-3">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-accent">
            Striker *
          </p>
          <p className="mt-1 truncate text-sm font-semibold text-ink">
            {striker?.name || '—'}
          </p>
          <p className="mt-0.5 font-mono text-xs tabular-nums text-ink-muted">
            {striker ? `${striker.runs} (${striker.balls}) · SR ${Number(striker.strikeRate).toFixed(1)}` : '—'}
          </p>
        </div>

        <div className="rounded-2xl border border-border-subtle bg-canvas/80 px-4 py-3">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-dim">
            Non-Striker
          </p>
          <p className="mt-1 truncate text-sm font-semibold text-ink">
            {nonStriker?.name || '—'}
          </p>
          <p className="mt-0.5 font-mono text-xs tabular-nums text-ink-muted">
            {nonStriker
              ? `${nonStriker.runs} (${nonStriker.balls}) · SR ${Number(nonStriker.strikeRate).toFixed(1)}`
              : '—'}
          </p>
        </div>

        <div className="rounded-2xl border border-border-subtle bg-canvas/80 px-4 py-3">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-dim">
            Bowler
          </p>
          <p className="mt-1 truncate text-sm font-semibold text-ink">
            {bowler?.name || '—'}
          </p>
          <p className="mt-0.5 font-mono text-xs tabular-nums text-ink-muted">
            {bowler
              ? `${bowler.wickets}-${bowler.runsConceded} (${bowler.overs}) · Econ ${Number(bowler.economy).toFixed(2)}`
              : '—'}
          </p>
        </div>
      </div>

      {/* Recent deliveries strip */}
      <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-border-subtle pt-4">
        <span className="mr-1 text-[11px] font-semibold uppercase tracking-wider text-ink-dim">
          Recent:
        </span>
        {orderedRecent.length === 0 ? (
          <span className="text-xs text-ink-dim">Waiting for first delivery…</span>
        ) : (
          orderedRecent.map((ball) => {
            const chip = getBallChipStyle(ball);
            return (
              <span
                key={ball.seq}
                title={`Seq #${ball.seq} · Over ${ball.displayOver}: ${ball.commentary}`}
                className={`inline-flex h-8 min-w-[2rem] items-center justify-center rounded-full border px-2 font-mono text-xs tabular-nums transition-transform hover:scale-105 ${chip.className}`}
              >
                {chip.label}
              </span>
            );
          })
        )}
      </div>
    </section>
  );
}
