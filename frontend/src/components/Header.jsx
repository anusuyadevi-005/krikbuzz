import { useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  LogOut,
  Menu,
  Radio,
  ShieldCheck,
  User,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import ConnectionStatus from './ConnectionStatus.jsx';
import PwaInstallButton from './PwaInstallButton.jsx';
import { PLANNED_FEATURES } from '../utils/features.js';

/**
 * Responsive navigation header with Krikbuzz Live brand mark,
 * placeholder section links, live backend status pill, and auth actions.
 */
export default function Header({ health }) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const { user, isAuthenticated, isAdmin, logout } = useAuth();
  const navigate = useNavigate();

  const navLinkClass = ({ isActive }) =>
    [
      'inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-2 text-sm font-medium transition-colors',
      isActive
        ? 'bg-accent-soft text-accent'
        : 'text-ink-muted hover:bg-surface-elevated hover:text-ink',
    ].join(' ');

  const dashboardPath = isAdmin ? '/admin' : '/dashboard';

  function handleLogout() {
    logout();
    setMobileMenuOpen(false);
    navigate('/login');
  }

  return (
    <header className="sticky top-0 z-40 border-b border-border-subtle bg-canvas/90 backdrop-blur-md">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3 sm:px-6 lg:px-8">
        {/* Brand logo */}
        <Link
          to="/"
          onClick={() => setMobileMenuOpen(false)}
          className="inline-flex shrink-0 items-center gap-2.5 rounded-lg py-1 pr-2 transition-opacity hover:opacity-90"
        >
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent/15 text-accent ring-1 ring-accent/30">
            <Radio className="h-5 w-5" aria-hidden="true" />
          </span>
          <span className="flex flex-col leading-none">
            <span className="text-base font-bold tracking-tight text-ink">
              Krikbuzz <span className="text-accent">Live</span>
            </span>
            <span className="mt-0.5 text-[10px] font-medium uppercase tracking-widest text-ink-dim">
              Phase 9 · Distributed
            </span>
          </span>
        </Link>

        {/* Desktop navigation */}
        <nav aria-label="Primary" className="hidden items-center gap-0.5 lg:flex">
          {PLANNED_FEATURES.map((item) => (
            <NavLink key={item.id} to={item.path} className={navLinkClass}>
              <span>{item.title}</span>
              <span
                className={`hidden rounded px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide 2xl:inline-block ${
                  item.implemented
                    ? 'bg-accent-soft text-accent'
                    : 'bg-surface-elevated text-ink-dim'
                }`}
              >
                {item.implemented ? 'Live' : 'Soon'}
              </span>
            </NavLink>
          ))}
        </nav>

        {/* Status pill + Auth actions + mobile toggle */}
        <div className="flex items-center gap-2">
          <div className="hidden xl:block">
            <ConnectionStatus {...health} variant="compact" />
          </div>

          <div className="hidden sm:block">
            <PwaInstallButton />
          </div>

          <div className="hidden items-center gap-2 sm:flex">
            {isAuthenticated ? (
              <>
                <NavLink to={dashboardPath} className={navLinkClass}>
                  {isAdmin ? (
                    <ShieldCheck className="h-4 w-4 text-accent" aria-hidden="true" />
                  ) : (
                    <LayoutDashboard className="h-4 w-4" aria-hidden="true" />
                  )}
                  <span className="max-w-[120px] truncate">{user.name}</span>
                  <span
                    className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                      isAdmin
                        ? 'bg-danger-soft text-danger'
                        : 'bg-accent-soft text-accent'
                    }`}
                  >
                    {user.role}
                  </span>
                </NavLink>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-border-subtle bg-surface px-3 py-2 text-sm font-medium text-ink-muted transition-colors hover:border-danger/50 hover:text-danger"
                >
                  <LogOut className="h-4 w-4" aria-hidden="true" />
                  <span>Log out</span>
                </button>
              </>
            ) : (
              <>
                <NavLink to="/login" className={navLinkClass}>
                  Log in
                </NavLink>
                <Link
                  to="/signup"
                  className="inline-flex shrink-0 items-center whitespace-nowrap rounded-lg bg-accent px-3.5 py-2 text-sm font-semibold text-canvas transition-colors hover:bg-accent-hover"
                >
                  Sign up
                </Link>
              </>
            )}
          </div>

          <button
            type="button"
            onClick={() => setMobileMenuOpen((open) => !open)}
            className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-border-subtle bg-surface text-ink-muted transition-colors hover:border-border-strong hover:text-ink lg:hidden"
            aria-expanded={mobileMenuOpen}
            aria-controls="mobile-navigation"
            aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
          >
            {mobileMenuOpen ? (
              <X className="h-5 w-5" aria-hidden="true" />
            ) : (
              <Menu className="h-5 w-5" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {/* Mobile navigation drawer */}
      {mobileMenuOpen && (
        <nav
          id="mobile-navigation"
          aria-label="Mobile"
          className="border-t border-border-subtle bg-surface px-4 pb-4 pt-3 lg:hidden"
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 xl:hidden">
            <ConnectionStatus {...health} variant="compact" />
            <PwaInstallButton />
          </div>

          <div className="flex flex-col gap-1">
            {PLANNED_FEATURES.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.id}
                  to={item.path}
                  onClick={() => setMobileMenuOpen(false)}
                  className={navLinkClass}
                >
                  <Icon className="h-4 w-4" aria-hidden="true" />
                  <span className="flex-1">{item.title}</span>
                  <span className="rounded bg-canvas px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-ink-dim">
                    {item.phase}
                  </span>
                </NavLink>
              );
            })}
          </div>

          <div className="mt-3 border-t border-border-subtle pt-3 sm:hidden">
            {isAuthenticated ? (
              <div className="flex flex-col gap-2">
                <NavLink
                  to={dashboardPath}
                  onClick={() => setMobileMenuOpen(false)}
                  className={navLinkClass}
                >
                  <User className="h-4 w-4" aria-hidden="true" />
                  <span className="flex-1 truncate">{user.name}</span>
                  <span className="rounded bg-accent-soft px-2 py-0.5 text-[10px] font-semibold uppercase text-accent">
                    {user.role}
                  </span>
                </NavLink>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-danger/40 bg-danger-soft px-3 py-2 text-sm font-medium text-danger"
                >
                  <LogOut className="h-4 w-4" aria-hidden="true" />
                  Log out
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <Link
                  to="/login"
                  onClick={() => setMobileMenuOpen(false)}
                  className="inline-flex items-center justify-center rounded-lg border border-border-strong bg-surface-elevated px-3 py-2.5 text-sm font-medium text-ink"
                >
                  Log in
                </Link>
                <Link
                  to="/signup"
                  onClick={() => setMobileMenuOpen(false)}
                  className="inline-flex items-center justify-center rounded-lg bg-accent px-3 py-2.5 text-sm font-semibold text-canvas"
                >
                  Sign up
                </Link>
              </div>
            )}
          </div>
        </nav>
      )}
    </header>
  );
}
