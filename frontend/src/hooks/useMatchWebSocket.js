import { useCallback, useEffect, useRef, useState } from 'react';
import { API_BASE_URL } from '../services/api.js';
import { fetchMatchBalls, fetchMatchSnapshot } from '../services/matchService.js';
import { loadOfflineScorecard, saveOfflineScorecard } from '../utils/offlineStore.js';

const MAX_FEED_BALLS = 40;
const BASE_BACKOFF_MS = 1000;
const MAX_BACKOFF_MS = 15_000;

/**
 * Derives the WebSocket base URL from VITE_WS_URL (using wss:// in production),
 * falling back to converting VITE_API_URL from http(s) to ws(s).
 */
function resolveWsBaseUrl() {
  const configured = import.meta.env.VITE_WS_URL;
  if (configured && configured.trim()) {
    return configured.trim().replace(/\/+$/, '');
  }

  try {
    const apiUrl = new URL(API_BASE_URL);
    apiUrl.protocol = apiUrl.protocol === 'https:' ? 'wss:' : 'ws:';
    return apiUrl.origin;
  } catch {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${protocol}//${window.location.host}`;
  }
}

export const WS_BASE_URL = resolveWsBaseUrl();

function computeBackoffDelay(attempt) {
  const exp = Math.min(BASE_BACKOFF_MS * 2 ** Math.min(attempt, 5), MAX_BACKOFF_MS);
  const jitter = 0.7 + Math.random() * 0.6;
  return Math.round(exp * jitter);
}

function formatOversLocal(legalBalls) {
  const safe = Math.max(0, Math.trunc(legalBalls));
  return `${Math.floor(safe / 6)}.${safe % 6}`;
}

/**
 * Shared native WebSocket hook for a match (`ws://.../ws?matchId=demo&since=seq`).
 *
 * Lifecycle:
 * 1. Fetch authoritative initial snapshot (`GET /api/matches/:id`).
 * 2. Initialize match state and `lastSeqRef`.
 * 3. Connect ONE native WebSocket with `?matchId=...&since=<lastSeq>`.
 * 4. Replay missed deliveries seamlessly, ignore duplicates, detect gaps,
 *    and reconnect with exponential backoff + jitter on disconnects.
 * 5. Handles React Strict Mode cleanly without duplicate sockets or stale closures.
 *
 * Connection states:
 * 'connecting' | 'live' | 'reconnecting' | 'catching-up' | 'offline' | 'error'
 */
export function useMatchWebSocket(matchId = 'demo', { enabled = true } = {}) {
  const [snapshot, setSnapshot] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [connectionState, setConnectionState] = useState('connecting');
  const [lastUpdated, setLastUpdated] = useState(null);
  const [lastBallSeq, setLastBallSeq] = useState(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [predictionWindowEvent, setPredictionWindowEvent] = useState(null);
  const [lastOverResult, setLastOverResult] = useState(null);
  const [leaderboardVersion, setLeaderboardVersion] = useState(0);
  const [incomingChatEvent, setIncomingChatEvent] = useState(null);
  const [removedChatEvent, setRemovedChatEvent] = useState(null);
  const [wsReconnectCount, setWsReconnectCount] = useState(0);
  const [latestInningsSummary, setLatestInningsSummary] = useState(null);
  const [isOfflineSnapshot, setIsOfflineSnapshot] = useState(false);
  const [offlineSyncedAt, setOfflineSyncedAt] = useState(null);

  const wsRef = useRef(null);
  const pendingCommentaryRef = useRef(new Map());
  const reconnectTimerRef = useRef(null);
  const reconnectAttemptRef = useRef(0);
  const lastSeqRef = useRef(0);
  const snapshotRefreshInFlightRef = useRef(false);
  const gapRecoveryInFlightRef = useRef(false);
  const disposedRef = useRef(false);

  const refreshAuthoritativeSnapshot = useCallback(
    async ({ silent = true } = {}) => {
      if (snapshotRefreshInFlightRef.current || disposedRef.current) return null;
      snapshotRefreshInFlightRef.current = true;

      if (!silent) {
        setLoading(true);
      }

      try {
        const { data } = await fetchMatchSnapshot(matchId);
        if (disposedRef.current) return null;

        // Never overwrite a newer live scoreboard with an older HTTP snapshot.
        setSnapshot((prev) => {
          if (prev && data.lastSeq < lastSeqRef.current) {
            return prev;
          }
          return data;
        });

        if (data.lastSeq > lastSeqRef.current) {
          lastSeqRef.current = data.lastSeq;
        }
        setError(null);
        setIsOfflineSnapshot(false);
        setOfflineSyncedAt(null);
        setLastUpdated(new Date());
        // Persist public scorecard snapshot for offline viewing (never tokens or private data).
        saveOfflineScorecard(data);
        return data;
      } catch (err) {
        if (!disposedRef.current) {
          // On initial load failure (or offline), attempt to serve the last synced public scorecard.
          const cached = await loadOfflineScorecard(matchId);
          if (cached?.snapshot) {
            setSnapshot((prev) => prev || cached.snapshot);
            setIsOfflineSnapshot(true);
            setOfflineSyncedAt(cached.syncedAt || null);
            if (!navigator.onLine) {
              setConnectionState('offline');
            }
            setError(null);
          } else {
            setError(err.message || 'Unable to load match snapshot.');
          }
        }
        return null;
      } finally {
        snapshotRefreshInFlightRef.current = false;
        if (!disposedRef.current && !silent) {
          setLoading(false);
        }
      }
    },
    [matchId]
  );

  const applyIncomingBall = useCallback(
    (ball) => {
      if (!ball || ball.type !== 'ball' || !Number.isSafeInteger(ball.seq)) {
        return;
      }

      // Deduplicate already-processed deliveries.
      if (ball.seq <= lastSeqRef.current) {
        return;
      }

      // Detect sequence gap -> recover missing range from REST replay without losing state.
      if (lastSeqRef.current > 0 && ball.seq > lastSeqRef.current + 1) {
        if (!gapRecoveryInFlightRef.current) {
          gapRecoveryInFlightRef.current = true;
          setConnectionState('catching-up');
          fetchMatchBalls(matchId, lastSeqRef.current)
            .then(({ data }) => {
              if (disposedRef.current) return;
              const missed = Array.isArray(data?.balls) ? data.balls : [];
              for (const missedBall of missed) {
                if (missedBall.seq > lastSeqRef.current) {
                  lastSeqRef.current = missedBall.seq;
                }
              }
              refreshAuthoritativeSnapshot({ silent: true });
            })
            .catch(() => {
              // Next reconnect will replay strictly from lastSeqRef.
            })
            .finally(() => {
              gapRecoveryInFlightRef.current = false;
            });
        }
        return;
      }

      lastSeqRef.current = ball.seq;
      setLastBallSeq(ball.seq);
      setLastUpdated(new Date(ball.timestamp || Date.now()));
      setIsOfflineSnapshot(false);
      setOfflineSyncedAt(null);
      setError(null);

      let needsFullSnapshotRefresh = false;

      setSnapshot((prev) => {
        if (!prev?.match) {
          needsFullSnapshotRefresh = true;
          return prev;
        }

        const prevMatch = prev.match;
        const inningsOrCycleChanged =
          ball.innings !== prevMatch.innings || ball.matchCycle !== prevMatch.matchCycle;
        const overCompleted = ball.isLegal && ball.cumulativeLegalBalls % 6 === 0;

        if (inningsOrCycleChanged || overCompleted || ball.isWicket) {
          needsFullSnapshotRefresh = true;
        }

        const existingRecent = Array.isArray(prev.recentBalls) ? prev.recentBalls : [];
        const bufferedCommentary = pendingCommentaryRef.current.get(ball.seq);
        if (bufferedCommentary) {
          pendingCommentaryRef.current.delete(ball.seq);
        }
        const mergedBall = bufferedCommentary
          ? {
              ...ball,
              commentary: bufferedCommentary.commentary,
              commentarySource: bufferedCommentary.source,
              commentaryStatus: 'generated',
            }
          : ball;

        const dedupedRecent = [
          mergedBall,
          ...existingRecent.filter((item) => item.seq !== ball.seq),
        ].slice(0, MAX_FEED_BALLS);

        const nextRuns = ball.cumulativeRuns;
        const nextWickets = ball.cumulativeWickets;
        const nextLegalBalls = ball.cumulativeLegalBalls;
        const nextOvers = formatOversLocal(nextLegalBalls);
        const nextIsFreeHit =
          ball.extrasType === 'no-ball'
            ? true
            : ball.isLegal
              ? false
              : prevMatch.isFreeHit;

        const nextRequired =
          ball.innings === 2 && prevMatch.target !== null
            ? {
                runsRequired: Math.max(0, prevMatch.target - nextRuns),
                ballsRemaining: Math.max(0, 120 - nextLegalBalls),
                requiredRunRate:
                  nextRuns >= prevMatch.target
                    ? 0
                    : 120 - nextLegalBalls > 0
                      ? Math.round(
                          (((prevMatch.target - nextRuns) * 6) / (120 - nextLegalBalls)) *
                            100
                        ) / 100
                      : null,
              }
            : prevMatch.required;

        return {
          ...prev,
          lastSeq: ball.seq,
          match: {
            ...prevMatch,
            matchCycle: ball.matchCycle,
            innings: ball.innings,
            lastSeq: ball.seq,
            isFreeHit: nextIsFreeHit,
            score: {
              runs: nextRuns,
              wickets: nextWickets,
              overs: nextOvers,
              legalBalls: nextLegalBalls,
              runRate: Math.round((ball.runRate ?? 0) * 100) / 100,
            },
            required: nextRequired,
            updatedAt: ball.timestamp,
          },
          recentBalls: dedupedRecent,
          simulator: prev.simulator
            ? {
                ...prev.simulator,
                totalStoredBalls: Math.max(prev.simulator.totalStoredBalls ?? 0, ball.seq),
              }
            : prev.simulator,
        };
      });

      if (needsFullSnapshotRefresh) {
        refreshAuthoritativeSnapshot({ silent: true });
      }
    },
    [matchId, refreshAuthoritativeSnapshot]
  );

  const loadFullHistory = useCallback(async () => {
    setHistoryLoading(true);
    try {
      const { data } = await fetchMatchBalls(matchId, 0);
      if (disposedRef.current || !Array.isArray(data?.balls)) return;

      const sortedDesc = [...data.balls].sort((a, b) => b.seq - a.seq);
      setSnapshot((prev) => {
        if (!prev) return prev;
        // Merge without discarding any newer live balls that arrived during fetch.
        const map = new Map();
        for (const b of sortedDesc) map.set(b.seq, b);
        for (const b of prev.recentBalls || []) map.set(b.seq, b);
        const merged = Array.from(map.values()).sort((a, b) => b.seq - a.seq);
        return { ...prev, recentBalls: merged };
      });
    } catch {
      // Keep existing feed on transient history error.
    } finally {
      if (!disposedRef.current) {
        setHistoryLoading(false);
      }
    }
  }, [matchId]);

  useEffect(() => {
    if (!enabled) return undefined;

    disposedRef.current = false;
    reconnectAttemptRef.current = 0;

    function clearReconnectTimer() {
      if (reconnectTimerRef.current) {
        clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
    }

    function connectSocket() {
      if (disposedRef.current) return;

      // Avoid opening duplicate active sockets.
      if (
        wsRef.current &&
        (wsRef.current.readyState === WebSocket.OPEN ||
          wsRef.current.readyState === WebSocket.CONNECTING)
      ) {
        return;
      }

      if (!navigator.onLine) {
        setConnectionState('offline');
        return;
      }

      setConnectionState((prev) =>
        prev === 'live' || reconnectAttemptRef.current > 0
          ? 'reconnecting'
          : 'connecting'
      );

      const url = `${WS_BASE_URL}/ws?matchId=${encodeURIComponent(matchId)}&since=${lastSeqRef.current}`;
      let ws;
      try {
        ws = new WebSocket(url);
      } catch {
        setConnectionState('error');
        scheduleReconnect();
        return;
      }

      wsRef.current = ws;

      ws.onopen = () => {
        if (disposedRef.current) {
          ws.close();
          return;
        }
        reconnectAttemptRef.current = 0;
        setConnectionState('catching-up');
      };

      ws.onmessage = (event) => {
        if (disposedRef.current) return;

        let msg;
        try {
          msg = JSON.parse(event.data);
        } catch {
          return;
        }

        if (!msg || typeof msg.type !== 'string') return;

        if (msg.type === 'ball') {
          applyIncomingBall(msg);
          return;
        }

        if (msg.type === 'sync') {
          setConnectionState('live');
          setWsReconnectCount((c) => c + 1);
          if (Number.isSafeInteger(msg.lastSeq) && msg.lastSeq > lastSeqRef.current) {
            refreshAuthoritativeSnapshot({ silent: true });
          }
          return;
        }

        if (msg.type === 'match_event') {
          refreshAuthoritativeSnapshot({ silent: true });
          return;
        }

        if (msg.type === 'prediction_window') {
          setPredictionWindowEvent(msg);
          return;
        }

        if (msg.type === 'over_result') {
          setLastOverResult(msg);
          return;
        }

        if (msg.type === 'leaderboard_update') {
          setLeaderboardVersion((v) => v + 1);
          return;
        }

        if (msg.type === 'chat' && msg.message && Number.isSafeInteger(msg.chatSeq)) {
          setIncomingChatEvent({
            ...msg.message,
            matchId: msg.matchId,
            chatSeq: msg.chatSeq,
          });
          return;
        }

        if (msg.type === 'chat_removed' && msg.messageId) {
          setRemovedChatEvent({ messageId: msg.messageId, chatSeq: msg.chatSeq });
          return;
        }

        if (msg.type === 'commentary_update' && Number.isSafeInteger(msg.ballSeq)) {
          setSnapshot((prev) => {
            if (!prev?.recentBalls) {
              pendingCommentaryRef.current.set(msg.ballSeq, msg);
              return prev;
            }
            const found = prev.recentBalls.some((b) => b.seq === msg.ballSeq);
            if (!found) {
              // Buffer in case commentary arrives before ball item is loaded.
              if (pendingCommentaryRef.current.size < 200) {
                pendingCommentaryRef.current.set(msg.ballSeq, msg);
              }
              return prev;
            }
            return {
              ...prev,
              recentBalls: prev.recentBalls.map((b) =>
                b.seq === msg.ballSeq
                  ? {
                      ...b,
                      commentary: msg.commentary,
                      commentarySource: msg.source || 'ai',
                      commentaryStatus: 'generated',
                    }
                  : b
              ),
            };
          });
          return;
        }

        if (msg.type === 'innings_summary') {
          setLatestInningsSummary(msg);
        }
      };

      ws.onerror = () => {
        if (disposedRef.current) return;
        setConnectionState((prev) => (prev === 'offline' ? 'offline' : 'error'));
      };

      ws.onclose = () => {
        if (wsRef.current === ws) {
          wsRef.current = null;
        }
        if (disposedRef.current) return;

        if (!navigator.onLine) {
          setConnectionState('offline');
          return;
        }

        setConnectionState('reconnecting');
        scheduleReconnect();
      };
    }

    function scheduleReconnect() {
      clearReconnectTimer();
      if (disposedRef.current || !navigator.onLine) return;

      const delay = computeBackoffDelay(reconnectAttemptRef.current);
      reconnectAttemptRef.current += 1;

      reconnectTimerRef.current = setTimeout(() => {
        reconnectTimerRef.current = null;
        connectSocket();
      }, delay);
    }

    const handleOnline = () => {
      if (disposedRef.current) return;
      reconnectAttemptRef.current = 0;
      setConnectionState('reconnecting');
      connectSocket();
    };

    const handleOffline = () => {
      if (disposedRef.current) return;
      clearReconnectTimer();
      setConnectionState('offline');
      if (wsRef.current) {
        try {
          wsRef.current.close();
        } catch {
          // ignore
        }
      }
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    (async () => {
      const initial = await refreshAuthoritativeSnapshot({ silent: false });
      if (disposedRef.current) return;
      if (initial) {
        lastSeqRef.current = initial.lastSeq ?? 0;
      }
      connectSocket();
    })();

    return () => {
      disposedRef.current = true;
      clearReconnectTimer();
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      if (wsRef.current) {
        try {
          wsRef.current.close(1000, 'Component unmounted');
        } catch {
          // ignore
        }
        wsRef.current = null;
      }
    };
  }, [enabled, matchId, applyIncomingBall, refreshAuthoritativeSnapshot]);

  return {
    snapshot,
    loading,
    error,
    connectionState,
    lastUpdated,
    lastBallSeq,
    historyLoading,
    predictionWindowEvent,
    lastOverResult,
    leaderboardVersion,
    incomingChatEvent,
    removedChatEvent,
    wsReconnectCount,
    latestInningsSummary,
    isOfflineSnapshot,
    offlineSyncedAt,
    loadFullHistory,
    refresh: () => refreshAuthoritativeSnapshot({ silent: true }),
  };
}
