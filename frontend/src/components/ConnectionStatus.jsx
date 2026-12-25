import { RefreshCw, Server, Wifi, WifiOff } from 'lucide-react';

/**
 * Displays the live result of GET /api/health.
 * Supports compact mode (for the header bar) and detailed card mode (for the landing screen).
 */
export default function ConnectionStatus({
  status,
  latencyMs,
  lastChecked,
  error,
  endpoint,
  onRetry,
  variant = 'card',
}) {
  const isConnected = status === 'connected';
  const isChecking = status === 'checking';

  const statusConfig = isConnected
    ? {
        label: 'Backend Connected',
        shortLabel: 'API Online',
        dotClass: 'bg-accent animate-status-pulse',
        badgeClass: 'border-accent/30 bg-accent-soft text-accent',
        icon: Wifi,
      }
    : isChecking
      ? {
          label: 'Checking Backend…',
          shortLabel: 'Checking…',
          dotClass: 'bg-warning animate-status-pulse',
          badgeClass: 'border-warning/30 bg-warning-soft text-warning',
          icon: Server,
        }
      : {
          label: 'Backend Disconnected',
          shortLabel: 'API Offline',
          dotClass: 'bg-danger',
          badgeClass: 'border-danger/30 bg-danger-soft text-danger',
          icon: WifiOff,
        };

  const StatusIcon = statusConfig.icon;

  if (variant === 'compact') {
    return (
      <div
        className={`inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${statusConfig.badgeClass}`}
        role="status"
        aria-live="polite"
      >
        <span className={`h-2 w-2 rounded-full ${statusConfig.dotClass}`} aria-hidden="true" />
        <span>{statusConfig.shortLabel}</span>
        {isConnected && latencyMs !== null && (
          <span className="font-mono text-[11px] opacity-80">{latencyMs}ms</span>
        )}
      </div>
    );
  }

  return (
    <section
      className="rounded-2xl border border-border-subtle bg-surface p-5 shadow-lg shadow-black/20 sm:p-6"
      aria-labelledby="connection-status-heading"
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3.5">
          <div
            className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${statusConfig.badgeClass}`}
          >
            <StatusIcon className="h-5 w-5" aria-hidden="true" />
          </div>

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <h2
                id="connection-status-heading"
                className="text-base font-semibold text-ink"
              >
                {statusConfig.label}
              </h2>
              <span
                className={`h-2 w-2 rounded-full ${statusConfig.dotClass}`}
                aria-hidden="true"
              />
            </div>

            <p className="mt-1 break-all font-mono text-xs text-ink-muted">
              GET {endpoint}
            </p>

            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-muted" role="status" aria-live="polite">
              {isConnected && (
                <span>
                  Response: <code className="font-mono text-accent">{'{ "status": "ok" }'}</code>
                </span>
              )}
              {isConnected && latencyMs !== null && (
                <span>
                  Latency: <span className="font-mono text-ink">{latencyMs} ms</span>
                </span>
              )}
              {isChecking && <span>Waiting for health response…</span>}
              {!isConnected && !isChecking && (
                <span className="text-danger">{error || 'Backend is unreachable.'}</span>
              )}
              {lastChecked && (
                <span className="text-ink-dim">
                  Last checked: {lastChecked.toLocaleTimeString()}
                </span>
              )}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={onRetry}
          disabled={isChecking}
          className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl border border-border-strong bg-surface-elevated px-4 py-2.5 text-sm font-medium text-ink transition-colors hover:border-accent/60 hover:text-accent disabled:cursor-not-allowed disabled:opacity-60"
        >
          <RefreshCw
            className={`h-4 w-4 ${isChecking ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
          {isChecking ? 'Checking…' : 'Recheck Status'}
        </button>
      </div>
    </section>
  );
}
