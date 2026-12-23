import {
  AlertCircle,
  Loader2,
  RefreshCw,
  Wifi,
  WifiOff,
} from 'lucide-react';

const STATE_CONFIG = {
  connecting: {
    label: 'Connecting…',
    dotClass: 'bg-warning animate-status-pulse',
    badgeClass: 'border-warning/35 bg-warning-soft text-warning',
    icon: Loader2,
    spin: true,
  },
  live: {
    label: 'Live (WebSocket)',
    dotClass: 'bg-accent animate-status-pulse',
    badgeClass: 'border-accent/40 bg-accent-soft text-accent',
    icon: Wifi,
    spin: false,
  },
  reconnecting: {
    label: 'Reconnecting…',
    dotClass: 'bg-warning animate-status-pulse',
    badgeClass: 'border-warning/35 bg-warning-soft text-warning',
    icon: RefreshCw,
    spin: true,
  },
  'catching-up': {
    label: 'Catching up…',
    dotClass: 'bg-warning animate-status-pulse',
    badgeClass: 'border-warning/35 bg-warning-soft text-warning',
    icon: RefreshCw,
    spin: true,
  },
  offline: {
    label: 'Offline (Score may be outdated)',
    dotClass: 'bg-danger',
    badgeClass: 'border-danger/35 bg-danger-soft text-danger',
    icon: WifiOff,
    spin: false,
  },
  error: {
    label: 'Connection error',
    dotClass: 'bg-danger',
    badgeClass: 'border-danger/35 bg-danger-soft text-danger',
    icon: AlertCircle,
    spin: false,
  },
};

/**
 * Accessible WebSocket connection state badge with icon + color + clear text label.
 */
export default function ConnectionBadge({ state = 'connecting' }) {
  const config = STATE_CONFIG[state] || STATE_CONFIG.connecting;
  const Icon = config.icon;

  return (
    <span
      role="status"
      aria-live="polite"
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold tracking-wide ${config.badgeClass}`}
    >
      <span className={`h-2 w-2 rounded-full ${config.dotClass}`} aria-hidden="true" />
      <Icon
        className={`h-3 w-3 ${config.spin ? 'animate-spin' : ''}`}
        aria-hidden="true"
      />
      <span>{config.label}</span>
    </span>
  );
}
