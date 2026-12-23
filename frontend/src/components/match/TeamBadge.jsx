const TEAM_STYLES = {
  IN: 'bg-sky-500/20 text-sky-300 ring-sky-400/40',
  AU: 'bg-amber-400/20 text-amber-300 ring-amber-400/40',
};

const TEAM_FLAGS = {
  IN: '🇮🇳',
  AU: '🇦🇺',
};

/**
 * Displays a crisp accessible team code & flag badge without relying on external assets.
 */
export default function TeamBadge({ code, shortName, size = 'md' }) {
  const styleClass =
    TEAM_STYLES[code] || 'bg-accent-soft text-accent ring-accent/30';
  const sizeClass =
    size === 'sm' ? 'h-7 w-7 text-[11px]' : 'h-10 w-10 text-sm';

  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center rounded-xl font-bold ring-1 ${styleClass} ${sizeClass}`}
      aria-label={shortName || code}
      title={shortName || code}
    >
      <span aria-hidden="true">{TEAM_FLAGS[code] || code}</span>
    </span>
  );
}
