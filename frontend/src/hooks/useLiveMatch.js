import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchMatchSnapshot } from '../services/matchService.js';

const POLL_INTERVAL_MS = 2000;

/**
 * Polls GET /api/matches/:id every ~2 seconds during Phase 3.
 * Uses an in-flight guard to prevent overlapping requests and cleans up timers on unmount.
 *
 * NOTE: HTTP polling is temporary and will be replaced by native WebSockets in Phase 4.
 */
export function useLiveMatch(matchId = 'demo', { enabled = true } = {}) {
  const [snapshot, setSnapshot] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [lastUpdated, setLastUpdated] = useState(null);

  const inFlightRef = useRef(false);
  const mountedRef = useRef(true);

  const loadSnapshot = useCallback(
    async ({ silent = false } = {}) => {
      if (inFlightRef.current) return;
      inFlightRef.current = true;

      if (!silent) {
        setLoading(true);
      }

      try {
        const { data } = await fetchMatchSnapshot(matchId);
        if (!mountedRef.current) return;
        setSnapshot(data);
        setError(null);
        setLastUpdated(new Date());
      } catch (err) {
        if (!mountedRef.current) return;
        setError(err.message || 'Unable to load match data.');
      } finally {
        inFlightRef.current = false;
        if (mountedRef.current && !silent) {
          setLoading(false);
        }
      }
    },
    [matchId]
  );

  useEffect(() => {
    mountedRef.current = true;
    if (!enabled) return undefined;

    loadSnapshot({ silent: false });

    const intervalId = setInterval(() => {
      loadSnapshot({ silent: true });
    }, POLL_INTERVAL_MS);

    return () => {
      mountedRef.current = false;
      clearInterval(intervalId);
    };
  }, [enabled, loadSnapshot]);

  return {
    snapshot,
    loading,
    error,
    lastUpdated,
    pollIntervalMs: POLL_INTERVAL_MS,
    refresh: () => loadSnapshot({ silent: true }),
  };
}
