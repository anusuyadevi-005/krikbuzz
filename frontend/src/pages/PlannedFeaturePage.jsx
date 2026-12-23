import { Link } from 'react-router-dom';
import { ArrowLeft, Construction } from 'lucide-react';

/**
 * Explicit placeholder screen for unimplemented future-phase routes.
 * Displays the planned scope and preserved API contract without fake data.
 */
export default function PlannedFeaturePage({ feature }) {
  const Icon = feature.icon;

  return (
    <div className="animate-fade-up mx-auto max-w-2xl">
      <Link
        to="/"
        className="inline-flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm font-medium text-ink-muted transition-colors hover:text-accent"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        Back to overview
      </Link>

      <section className="mt-4 rounded-3xl border border-border-subtle bg-surface p-6 sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-accent-soft text-accent ring-1 ring-accent/30">
            <Icon className="h-6 w-6" aria-hidden="true" />
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-danger/30 bg-danger-soft px-3 py-1 text-xs font-semibold uppercase tracking-wide text-danger">
            <Construction className="h-3.5 w-3.5" aria-hidden="true" />
            Not Implemented · {feature.phase}
          </span>
        </div>

        <h1 className="mt-5 text-2xl font-bold tracking-tight text-ink sm:text-3xl">
          {feature.title}
        </h1>

        <p className="mt-3 text-sm leading-relaxed text-ink-muted sm:text-base">
          {feature.summary}
        </p>

        <div className="mt-6 rounded-2xl border border-border-subtle bg-canvas p-4">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-ink-dim">
            Preserved API Contract (Future Phase)
          </h2>
          <ul className="mt-3 space-y-2">
            {feature.endpoints.map((endpoint) => (
              <li
                key={endpoint}
                className="break-all rounded-lg border border-border-subtle bg-surface px-3 py-2 font-mono text-xs text-accent"
              >
                {endpoint}
              </li>
            ))}
          </ul>
        </div>

        <p className="mt-6 text-xs text-ink-dim">
          This placeholder displays no mock match data, fake users, or simulated chat
          messages. Implementation begins after Phase 1 approval.
        </p>
      </section>
    </div>
  );
}
