import { ShieldBan } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';

export default function UnauthorizedPage() {
  const { isAuthenticated, isAdmin } = useAuth();

  return (
    <div className="animate-fade-up mx-auto max-w-lg rounded-3xl border border-danger/30 bg-surface p-8 text-center">
      <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-danger-soft text-danger ring-1 ring-danger/30">
        <ShieldBan className="h-6 w-6" aria-hidden="true" />
      </div>
      <p className="mt-4 font-mono text-sm font-semibold text-danger">403 · Forbidden</p>
      <h1 className="mt-2 text-2xl font-bold text-ink">Access denied</h1>
      <p className="mt-2 text-sm leading-relaxed text-ink-muted">
        You do not have permission to view this page. Administrative controls require
        an admin account and are enforced strictly by the backend API.
      </p>

      <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
        {isAuthenticated ? (
          <Link
            to={isAdmin ? '/admin' : '/dashboard'}
            className="inline-flex items-center justify-center rounded-xl bg-accent px-5 py-2.5 text-sm font-semibold text-canvas transition-colors hover:bg-accent-hover"
          >
            Go to my dashboard
          </Link>
        ) : (
          <Link
            to="/login"
            className="inline-flex items-center justify-center rounded-xl bg-accent px-5 py-2.5 text-sm font-semibold text-canvas transition-colors hover:bg-accent-hover"
          >
            Log in
          </Link>
        )}
        <Link
          to="/"
          className="inline-flex items-center justify-center rounded-xl border border-border-strong bg-surface-elevated px-5 py-2.5 text-sm font-medium text-ink transition-colors hover:border-accent/50"
        >
          Back to overview
        </Link>
      </div>
    </div>
  );
}
