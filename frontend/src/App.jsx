import { Link, Route, Routes } from 'react-router-dom';
import AppLayout from './components/AppLayout.jsx';
import ProtectedRoute from './components/ProtectedRoute.jsx';
import { AuthProvider } from './context/AuthContext.jsx';
import { useBackendHealth } from './hooks/useBackendHealth.js';
import AdminDashboardPage from './pages/AdminDashboardPage.jsx';
import FanDashboardPage from './pages/FanDashboardPage.jsx';
import LandingPage from './pages/LandingPage.jsx';
import LeaderboardPage from './pages/LeaderboardPage.jsx';
import LiveMatchPage from './pages/LiveMatchPage.jsx';
import LoginPage from './pages/LoginPage.jsx';
import MyPredictionsPage from './pages/MyPredictionsPage.jsx';
import PlannedFeaturePage from './pages/PlannedFeaturePage.jsx';
import SignupPage from './pages/SignupPage.jsx';
import UnauthorizedPage from './pages/UnauthorizedPage.jsx';
import { PLANNED_FEATURES } from './utils/features.js';

function NotFoundPage() {
  return (
    <div className="mx-auto max-w-lg rounded-3xl border border-border-subtle bg-surface p-8 text-center">
      <p className="font-mono text-sm font-semibold text-danger">404</p>
      <h1 className="mt-2 text-2xl font-bold text-ink">Page not found</h1>
      <p className="mt-2 text-sm text-ink-muted">
        The route you requested does not exist in Krikbuzz Live.
      </p>
      <Link
        to="/"
        className="mt-6 inline-flex items-center justify-center rounded-xl bg-accent px-5 py-2.5 text-sm font-semibold text-canvas transition-colors hover:bg-accent-hover"
      >
        Return Home
      </Link>
    </div>
  );
}

export default function App() {
  const health = useBackendHealth();

  return (
    <AuthProvider>
      <Routes>
        <Route element={<AppLayout health={health} />}>
          <Route path="/" element={<LandingPage health={health} />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/signup" element={<SignupPage />} />
          <Route path="/unauthorized" element={<UnauthorizedPage />} />

          <Route
            path="/dashboard"
            element={
              <ProtectedRoute>
                <FanDashboardPage />
              </ProtectedRoute>
            }
          />

          <Route
            path="/admin"
            element={
              <ProtectedRoute requiredRole="admin">
                <AdminDashboardPage />
              </ProtectedRoute>
            }
          />

          <Route path="/live-match" element={<LiveMatchPage />} />
          <Route path="/leaderboard" element={<LeaderboardPage />} />
          <Route
            path="/predictions"
            element={
              <ProtectedRoute>
                <MyPredictionsPage />
              </ProtectedRoute>
            }
          />

          {PLANNED_FEATURES.filter(
            (feature) =>
              !['live-match', 'predictions', 'leaderboard'].includes(feature.id)
          ).map((feature) => (
            <Route
              key={feature.id}
              path={feature.path}
              element={<PlannedFeaturePage feature={feature} />}
            />
          ))}

          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Routes>
    </AuthProvider>
  );
}
