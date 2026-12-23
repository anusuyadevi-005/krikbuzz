import {
  Activity,
  LogOut,
  MessageSquare,
  ShieldCheck,
  Sparkles,
  Target,
  Trophy,
  User,
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';

const FAN_UPCOMING_FEATURES = [
  {
    title: 'Live Match Centre',
    phase: 'Phase 3',
    icon: Activity,
    description: 'Always-live simulated match with real-time WebSocket updates.',
  },
  {
    title: 'Next-Over Predictions',
    phase: 'Phase 4',
    icon: Target,
    description: 'Predict upcoming overs before locking and earn leaderboard points.',
  },
  {
    title: 'Live Leaderboard',
    phase: 'Phase 4',
    icon: Trophy,
    description: 'Track real-time standings as over predictions are scored.',
  },
  {
    title: 'Moderated Fan Chat',
    phase: 'Phase 5',
    icon: MessageSquare,
    description: 'Chat with fellow fans under rate limits and AI moderation.',
  },
  {
    title: 'Ask the Match (AI Q&A)',
    phase: 'Phase 5',
    icon: Sparkles,
    description: 'Grounded Gemini AI answers backed by persisted match stats.',
  },
];

export default function FanDashboardPage() {
  const { user, isAdmin, logout } = useAuth();
  const navigate = useNavigate();

  function handleLogout() {
    logout();
    navigate('/login');
  }

  return (
    <div className="animate-fade-up space-y-8">
      <section className="flex flex-col gap-5 rounded-3xl border border-border-subtle bg-surface p-6 sm:flex-row sm:items-center sm:justify-between sm:p-8">
        <div className="flex items-start gap-4">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-accent-soft text-accent ring-1 ring-accent/30">
            <User className="h-6 w-6" aria-hidden="true" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-2xl font-bold tracking-tight text-ink">
                Fan Dashboard
              </h1>
              <span className="rounded-full border border-accent/30 bg-accent-soft px-2.5 py-0.5 text-xs font-semibold uppercase tracking-wide text-accent">
                {user.role}
              </span>
            </div>
            <p className="mt-1 text-sm text-ink-muted">
              Signed in as <span className="font-medium text-ink">{user.name}</span> ({user.email})
            </p>
            <p className="mt-1 font-mono text-xs text-ink-dim">
              Account ID: {user.id}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {isAdmin && (
            <Link
              to="/admin"
              className="inline-flex items-center gap-2 rounded-xl border border-accent/40 bg-accent-soft px-4 py-2.5 text-sm font-semibold text-accent transition-colors hover:bg-accent/20"
            >
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              Admin Dashboard
            </Link>
          )}
          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex items-center gap-2 rounded-xl border border-border-strong bg-surface-elevated px-4 py-2.5 text-sm font-medium text-ink transition-colors hover:border-danger/50 hover:text-danger"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            Log out
          </button>
        </div>
      </section>

      <section aria-labelledby="fan-features-heading" className="space-y-4">
        <div>
          <h2 id="fan-features-heading" className="text-lg font-bold text-ink">
            Upcoming Fan Features
          </h2>
          <p className="mt-1 text-sm text-ink-muted">
            Your JWT authentication session is active. Match features below are clearly
            scheduled for upcoming phases.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {FAN_UPCOMING_FEATURES.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.title}
                className="rounded-2xl border border-border-subtle bg-surface p-5"
              >
                <div className="flex items-center justify-between">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-surface-elevated text-accent ring-1 ring-border-subtle">
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <span className="rounded-full border border-border-strong bg-canvas px-2.5 py-0.5 text-[11px] font-medium text-ink-dim">
                    Coming Soon · {item.phase}
                  </span>
                </div>
                <h3 className="mt-4 text-base font-semibold text-ink">{item.title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-ink-muted">
                  {item.description}
                </p>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
