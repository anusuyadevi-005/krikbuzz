import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Loader2,
  Lock,
  LogIn,
  ShieldAlert,
  Target,
  Trophy,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext.jsx';
import {
  fetchMyPredictions,
  fetchPredictionWindow,
  submitPredictionRequest,
} from '../../services/predictionService.js';

const BUCKET_OPTIONS = [
  { id: '0-5', title: '0–5 runs', subtitle: 'Low-scoring over' },
  { id: '6-10', title: '6–10 runs', subtitle: 'Balanced over' },
  { id: '11+', title: '11+ runs', subtitle: 'High-scoring over' },
];

export default function PredictionPanel({
  matchId = 'demo',
  predictionWindowEvent,
  lastOverResult,
  isOffline = false,
}) {
  const { isAuthenticated } = useAuth();

  const [windowInfo, setWindowInfo] = useState(null);
  const [selectedBucket, setSelectedBucket] = useState(null);
  const [myPredictions, setMyPredictions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadState = useCallback(async () => {
    try {
      const { data: win } = await fetchPredictionWindow(matchId);
      setWindowInfo(win);

      if (isAuthenticated) {
        const { data: mine } = await fetchMyPredictions(matchId, {
          matchCycle: win?.matchCycle,
        });
        setMyPredictions(mine?.predictions || []);
      } else {
        setMyPredictions([]);
      }
    } catch {
      // Keep last known authoritative window state
    } finally {
      setLoading(false);
    }
  }, [matchId, isAuthenticated]);

  useEffect(() => {
    loadState();
  }, [loadState]);

  // Refresh authoritative window & user predictions on WS events.
  useEffect(() => {
    if (predictionWindowEvent || lastOverResult) {
      loadState();
    }
  }, [predictionWindowEvent, lastOverResult, loadState]);

  const currentWindowPrediction =
    windowInfo?.status === 'open' && windowInfo.over !== null
      ? myPredictions.find(
          (p) =>
            p.matchCycle === windowInfo.matchCycle &&
            p.innings === windowInfo.innings &&
            p.over === windowInfo.over
        )
      : null;

  const latestScored = myPredictions.find((p) => p.status === 'scored') || null;
  const isLocked = !windowInfo || windowInfo.status !== 'open' || windowInfo.over === null;

  async function handleSubmit() {
    if (!selectedBucket || isLocked || currentWindowPrediction || submitting || isOffline) return;

    setSubmitting(true);
    setError('');
    setNotice('');

    try {
      const { data } = await submitPredictionRequest({
        matchId,
        innings: windowInfo.innings,
        over: windowInfo.over,
        bucket: selectedBucket,
        matchCycle: windowInfo.matchCycle,
      });

      setMyPredictions((prev) => [data.prediction, ...prev]);
      setNotice(
        `Locked in "${data.prediction.bucket}" for Innings ${data.prediction.innings}, Over ${data.prediction.over}.`
      );
      setSelectedBucket(null);
    } catch (err) {
      setError(err.message || 'Could not submit prediction.');
      // On 409 (duplicate, locked, or cycle rollover), refresh authoritative server state immediately.
      if (err.status === 409) {
        await loadState();
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section
      aria-labelledby="prediction-panel-heading"
      className="rounded-3xl border border-border-subtle bg-surface p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Target className="h-5 w-5 text-accent" aria-hidden="true" />
            <h2
              id="prediction-panel-heading"
              className="text-base font-bold text-ink"
            >
              Next-Over Prediction
            </h2>
          </div>
          <p className="mt-1 text-xs text-ink-muted">
            Exact bucket: <strong className="text-accent">10 pts</strong> · Adjacent:{' '}
            <strong className="text-warning">3 pts</strong> · Non-adjacent: 0 pts (includes all extras)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {loading ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-border-strong bg-canvas px-3 py-1 text-xs text-ink-dim">
              <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
              Checking window…
            </span>
          ) : isLocked ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-danger/35 bg-danger-soft px-3 py-1 text-xs font-semibold text-danger">
              <Lock className="h-3 w-3" aria-hidden="true" />
              Window Locked
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-accent/35 bg-accent-soft px-3 py-1 text-xs font-semibold text-accent">
              Inn {windowInfo.innings} · Over {windowInfo.over} Open
            </span>
          )}
          <Link
            to="/predictions"
            className="text-xs font-semibold text-accent hover:underline"
          >
            My History
          </Link>
        </div>
      </div>

      {/* Latest completed over result banner */}
      {lastOverResult && (
        <div
          role="status"
          aria-live="polite"
          className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border-strong bg-canvas px-4 py-2.5 text-xs text-ink-muted"
        >
          <span>
            Last settled: <strong className="text-ink">Inn {lastOverResult.innings}, Over {lastOverResult.over}</strong> —{' '}
            <strong className="text-accent">{lastOverResult.actualRuns} runs</strong> ({lastOverResult.actualBucket})
          </span>
          {latestScored &&
            latestScored.innings === lastOverResult.innings &&
            latestScored.over === lastOverResult.over && (
              <span className="inline-flex items-center gap-1 font-semibold text-accent">
                <Trophy className="h-3.5 w-3.5" aria-hidden="true" />
                You earned {latestScored.points} pts ({latestScored.outcome})
              </span>
            )}
        </div>
      )}

      {/* Bucket selection grid */}
      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
        {BUCKET_OPTIONS.map((option) => {
          const isChosen =
            currentWindowPrediction?.bucket === option.id ||
            (!currentWindowPrediction && selectedBucket === option.id);
          const disabled =
            !isAuthenticated ||
            isLocked ||
            Boolean(currentWindowPrediction) ||
            submitting ||
            isOffline;

          return (
            <button
              key={option.id}
              type="button"
              disabled={disabled}
              onClick={() => {
                setSelectedBucket(option.id);
                setError('');
              }}
              aria-pressed={isChosen}
              className={`rounded-2xl border p-4 text-left transition-all ${
                isChosen
                  ? 'border-accent bg-accent-soft ring-1 ring-accent/40'
                  : 'border-border-subtle bg-canvas/80 hover:border-accent/50'
              } disabled:cursor-not-allowed disabled:opacity-60`}
            >
              <div className="flex items-center justify-between">
                <span className="text-base font-bold text-ink">{option.title}</span>
                {isChosen && (
                  <CheckCircle2 className="h-4 w-4 text-accent" aria-hidden="true" />
                )}
              </div>
              <p className="mt-1 text-xs text-ink-muted">{option.subtitle}</p>
            </button>
          );
        })}
      </div>

      {/* Feedback messages */}
      {notice && (
        <div
          role="status"
          aria-live="polite"
          className="mt-4 flex items-center gap-2 rounded-xl border border-accent/30 bg-accent-soft px-4 py-2.5 text-xs font-medium text-accent"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{notice}</span>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="mt-4 flex items-center gap-2 rounded-xl border border-danger/30 bg-danger-soft px-4 py-2.5 text-xs font-medium text-danger"
        >
          <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {/* Action bar */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        {!isAuthenticated ? (
          <Link
            to="/login"
            className="inline-flex items-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-canvas transition-colors hover:bg-accent-hover"
          >
            <LogIn className="h-4 w-4" aria-hidden="true" />
            Log in to submit predictions
          </Link>
        ) : currentWindowPrediction ? (
          <div className="inline-flex items-center gap-2 rounded-xl border border-accent/35 bg-accent-soft px-4 py-2 text-xs font-semibold text-accent">
            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
            Predicted <strong>{currentWindowPrediction.bucket}</strong> for Over{' '}
            {currentWindowPrediction.over} ({currentWindowPrediction.status})
          </div>
        ) : (
          <button
            type="button"
            disabled={!selectedBucket || isLocked || submitting || isOffline}
            onClick={handleSubmit}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-accent px-5 py-2.5 text-sm font-semibold text-canvas transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-50"
          >
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                Submitting…
              </>
            ) : isOffline ? (
              'Unavailable Offline'
            ) : isLocked ? (
              'Prediction Window Locked'
            ) : (
              `Submit Prediction${selectedBucket ? ` (${selectedBucket})` : ''}`
            )}
          </button>
        )}

        <span className="text-[11px] text-ink-dim">
          Locks immediately when the over&apos;s first delivery (incl. wide/no-ball) is bowled.
        </span>
      </div>
    </section>
  );
}
