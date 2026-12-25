import {
  Activity,
  ArrowRight,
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

const FAN_LIVE_FEATURES = [
  {
    title: 'Live Match Centre',
    badge: 'Live',
    to: '/live-match',
    icon: Activity,
    description: 'Always-live simulated match with real-time WebSocket updates and AI commentary.',
  },
  {
    title: 'Next-Over Predictions',
    badge: 'Live',
    to: '/predictions',
    icon: Target,
    description: 'Predict upcoming overs (0–5, 6–10, 11+) before locking and earn points.',
  },
  {
    title: 'Live Leaderboard',
    badge: 'Live',
    to: '/leaderboard',
    icon: Trophy,
    description: 'Track real-time ranked standings as over predictions are settled.',
  },
  {
    title: 'Moderated Fan Chat',
    badge: 'Live',
    to: '/fan-chat',
    icon: MessageSquare,
    description: 'Chat with fellow fans under 5/10s rate limits and Gemini AI moderation.',
  },
  {
    title: 'Ask the Match (AI Q&A)',
    badge: 'Live',
    to: '/live-match',
    icon: Sparkles,
    description: 'Grounded Gemini AI answers backed by persisted match stats — with voice input.',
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
            Match Centre Features
          </h2>
          <p className="mt-1 text-sm text-ink-muted">
            Your JWT session is active. Jump straight into any live feature below.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {FAN_LIVE_FEATURES.map((item) => {
            const Icon = item.icon;
            return (
              <Link
                key={item.title}
                to={item.to}
                className="group flex flex-col justify-between rounded-2xl border border-border-subtle bg-surface p-5 transition-all duration-200 hover:-translate-y-0.5 hover:border-accent/50 hover:bg-surface-elevated"
              >
                <div>
                  <div className="flex items-center justify-between">
                    <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-surface-elevated text-accent ring-1 ring-border-subtle transition-colors group-hover:bg-accent-soft group-hover:ring-accent/30">
                      <Icon className="h-5 w-5" aria-hidden="true" />
                    </span>
                    <span className="rounded-full border border-accent/30 bg-accent-soft px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-accent">
                      {item.badge}
                    </span>
                  </div>
                  <h3 className="mt-4 text-base font-semibold text-ink">{item.title}</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-ink-muted">
                    {item.description}
                  </p>
                </div>

                <div className="mt-4 inline-flex items-center gap-1.5 text-xs font-semibold text-accent">
                  <span>Open</span>
                  <ArrowRight
                    className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5"
                    aria-hidden="true"
                  />
                </div>
              </Link>
            );
          })}
        </div>
      </section>
    </div>
  );
}
