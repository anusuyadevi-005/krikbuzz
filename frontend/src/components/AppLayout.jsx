import { Outlet } from 'react-router-dom';
import Header from './Header.jsx';

/**
 * Shared responsive application shell with accessible skip link,
 * sticky header, main landmark, and minimal footer.
 */
export default function AppLayout({ health }) {
  return (
    <div className="flex min-h-screen flex-col bg-canvas text-ink">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-accent focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-canvas"
      >
        Skip to main content
      </a>

      <Header health={health} />

      <main
        id="main-content"
        className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 sm:py-12 lg:px-8"
      >
        <Outlet />
      </main>

      <footer className="border-t border-border-subtle bg-surface/40">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-5 text-xs text-ink-dim sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
          <p>Krikbuzz Live — Phase 1 Foundation Build</p>
          <p>No live match data, auth, predictions, or AI features are active yet.</p>
        </div>
      </footer>
    </div>
  );
}
