import { useCallback, useEffect, useState } from 'react';
import { Award, CheckCircle2, Sparkles } from 'lucide-react';
import { fetchInningsSummaries } from '../../services/aiService.js';

/**
 * Displays completed innings summaries with exactly 3 factual highlights.
 * Clearly distinguishes AI-generated summaries from deterministic fallbacks.
 */
export default function InningsInsightsCard({
  matchId = 'demo',
  latestInningsSummary,
}) {
  const [summaries, setSummaries] = useState([]);

  const loadSummaries = useCallback(async () => {
    try {
      const { data } = await fetchInningsSummaries(matchId);
      setSummaries(data?.summaries || []);
    } catch {
      // Keep last known summaries cleanly
    }
  }, [matchId]);

  useEffect(() => {
    loadSummaries();
  }, [loadSummaries]);

  useEffect(() => {
    if (latestInningsSummary) {
      loadSummaries();
    }
  }, [latestInningsSummary, loadSummaries]);

  if (summaries.length === 0) {
    return null;
  }

  return (
    <section
      aria-labelledby="innings-insights-heading"
      className="rounded-3xl border border-border-subtle bg-surface p-5 sm:p-6"
    >
      <div className="flex items-center gap-2">
        <Sparkles className="h-5 w-5 text-accent" aria-hidden="true" />
        <h2 id="innings-insights-heading" className="text-base font-bold text-ink">
          AI Match Insights &amp; Innings Summaries
        </h2>
      </div>

      <div className="mt-4 space-y-4">
        {summaries.slice(0, 2).map((item) => (
          <article
            key={`${item.matchCycle}-${item.innings}`}
            className="rounded-2xl border border-border-subtle bg-canvas/80 p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-bold text-ink">
                  {item.battingTeam} — Innings {item.innings} (Cycle #{item.matchCycle})
                </span>
                <span className="font-mono text-xs font-bold text-accent">
                  {item.finalScore.runs}/{item.finalScore.wickets} ({item.finalScore.overs})
                </span>
              </div>

              <span
                className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                  item.source === 'ai'
                    ? 'bg-accent-soft text-accent'
                    : 'bg-surface-elevated text-ink-dim'
                }`}
              >
                {item.source === 'ai' ? 'AI Generated' : 'Deterministic Summary'}
              </span>
            </div>

            <p className="mt-2.5 text-sm leading-relaxed text-ink-muted">
              {item.summary}
            </p>

            {item.highlights?.length > 0 && (
              <ul className="mt-3 space-y-1.5">
                {item.highlights.map((hl, idx) => (
                  <li
                    key={idx}
                    className="flex items-start gap-2 text-xs text-ink"
                  >
                    <CheckCircle2
                      className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent"
                      aria-hidden="true"
                    />
                    <span>{hl}</span>
                  </li>
                ))}
              </ul>
            )}

            <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 border-t border-border-subtle pt-2.5 text-[11px] text-ink-dim">
              {item.topBatter?.name && (
                <span className="inline-flex items-center gap-1">
                  <Award className="h-3 w-3 text-accent" aria-hidden="true" />
                  Top Batter: <strong className="text-ink-muted">{item.topBatter.name}</strong> ({item.topBatter.runs} off {item.topBatter.balls})
                </span>
              )}
              {item.topBowler?.name && (
                <span>
                  Top Bowler: <strong className="text-ink-muted">{item.topBowler.name}</strong> ({item.topBowler.wickets}-{item.topBowler.runsConceded})
                </span>
              )}
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
