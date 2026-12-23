function ExtrasSummary({ extras }) {
  if (!extras) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-border-subtle px-5 py-3 text-xs text-ink-muted">
      <span className="font-semibold text-ink">Extras: {extras.total}</span>
      <span>Wides: {extras.wides}</span>
      <span>No-balls: {extras.noBalls}</span>
      <span>Byes: {extras.byes}</span>
      <span>Leg-byes: {extras.legByes}</span>
    </div>
  );
}

export default function ScorecardTables({ inningsStats, label = 'Active Innings' }) {
  if (!inningsStats) {
    return null;
  }

  const activeBatters = inningsStats.batting.filter((b) => b.status !== 'yet-to-bat');
  const yetToBat = inningsStats.batting.filter((b) => b.status === 'yet-to-bat');
  const activeBowlers = inningsStats.bowling.filter(
    (b) => b.legalBalls > 0 || b.wides > 0 || b.noBalls > 0
  );

  return (
    <div className="space-y-6">
      {/* Batting scorecard */}
      <section className="overflow-hidden rounded-3xl border border-border-subtle bg-surface">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle px-5 py-4">
          <h2 className="text-base font-bold text-ink">
            {inningsStats.battingTeam} Batting{' '}
            <span className="ml-1 text-xs font-medium text-ink-dim">({label})</span>
          </h2>
          <span className="font-mono text-sm font-bold tabular-nums text-accent">
            {inningsStats.runs}/{inningsStats.wickets} ({inningsStats.overs})
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[480px] text-left text-sm">
            <thead>
              <tr className="border-b border-border-subtle bg-canvas/50 text-[11px] uppercase tracking-wider text-ink-dim">
                <th className="px-5 py-2.5 font-semibold">Batter</th>
                <th className="px-3 py-2.5 text-right font-semibold">R</th>
                <th className="px-3 py-2.5 text-right font-semibold">B</th>
                <th className="px-3 py-2.5 text-right font-semibold">4s</th>
                <th className="px-3 py-2.5 text-right font-semibold">6s</th>
                <th className="px-5 py-2.5 text-right font-semibold">SR</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle">
              {activeBatters.map((batter) => (
                <tr key={batter.name} className="hover:bg-surface-elevated/50">
                  <td className="px-5 py-3">
                    <div className="font-medium text-ink">{batter.name}</div>
                    <div
                      className={`text-xs ${
                        batter.status === 'out' ? 'text-danger/90' : 'text-accent'
                      }`}
                    >
                      {batter.status === 'out' ? batter.dismissal : 'not out'}
                    </div>
                  </td>
                  <td className="px-3 py-3 text-right font-mono font-bold tabular-nums text-ink">
                    {batter.runs}
                  </td>
                  <td className="px-3 py-3 text-right font-mono tabular-nums text-ink-muted">
                    {batter.balls}
                  </td>
                  <td className="px-3 py-3 text-right font-mono tabular-nums text-ink-muted">
                    {batter.fours}
                  </td>
                  <td className="px-3 py-3 text-right font-mono tabular-nums text-ink-muted">
                    {batter.sixes}
                  </td>
                  <td className="px-5 py-3 text-right font-mono tabular-nums text-ink-muted">
                    {Number(batter.strikeRate).toFixed(1)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <ExtrasSummary extras={inningsStats.extras} />

        {inningsStats.partnership && inningsStats.status === 'in-progress' && (
          <div className="border-t border-border-subtle bg-canvas/40 px-5 py-3 text-xs text-ink-muted">
            Current partnership:{' '}
            <span className="font-semibold text-ink">
              {inningsStats.partnership.runs} runs ({inningsStats.partnership.balls} balls)
            </span>{' '}
            — {inningsStats.partnership.batter1} &amp; {inningsStats.partnership.batter2}
          </div>
        )}

        {yetToBat.length > 0 && (
          <div className="border-t border-border-subtle px-5 py-3 text-xs text-ink-dim">
            <span className="font-semibold text-ink-muted">Yet to bat: </span>
            {yetToBat.map((b) => b.name).join(', ')}
          </div>
        )}

        {inningsStats.fallOfWickets?.length > 0 && (
          <div className="border-t border-border-subtle px-5 py-3 text-xs text-ink-dim">
            <span className="font-semibold text-danger/90">Fall of wickets: </span>
            {inningsStats.fallOfWickets
              .map((f) => `${f.runs}/${f.wicketNumber} (${f.batter}, ${f.overs})`)
              .join(' · ')}
          </div>
        )}
      </section>

      {/* Bowling scorecard */}
      <section className="overflow-hidden rounded-3xl border border-border-subtle bg-surface">
        <div className="border-b border-border-subtle px-5 py-4">
          <h2 className="text-base font-bold text-ink">
            {inningsStats.bowlingTeam} Bowling
          </h2>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[440px] text-left text-sm">
            <thead>
              <tr className="border-b border-border-subtle bg-canvas/50 text-[11px] uppercase tracking-wider text-ink-dim">
                <th className="px-5 py-2.5 font-semibold">Bowler</th>
                <th className="px-3 py-2.5 text-right font-semibold">O</th>
                <th className="px-3 py-2.5 text-right font-semibold">M</th>
                <th className="px-3 py-2.5 text-right font-semibold">R</th>
                <th className="px-3 py-2.5 text-right font-semibold">W</th>
                <th className="px-5 py-2.5 text-right font-semibold">Econ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle">
              {activeBowlers.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-5 text-center text-xs text-ink-dim">
                    No bowling figures recorded yet.
                  </td>
                </tr>
              ) : (
                activeBowlers.map((bowler) => (
                  <tr key={bowler.name} className="hover:bg-surface-elevated/50">
                    <td className="px-5 py-3 font-medium text-ink">{bowler.name}</td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums text-ink-muted">
                      {bowler.overs}
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums text-ink-muted">
                      {bowler.maidens}
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums text-ink-muted">
                      {bowler.runsConceded}
                    </td>
                    <td className="px-3 py-3 text-right font-mono font-bold tabular-nums text-accent">
                      {bowler.wickets}
                    </td>
                    <td className="px-5 py-3 text-right font-mono tabular-nums text-ink-muted">
                      {Number(bowler.economy).toFixed(2)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
