import { useCallback, useEffect, useState } from 'react';
import { API_BASE_URL, fetchBackendHealth } from '../services/api.js';

/**
 * Checks live backend connectivity via GET /api/health.
 * Returns accurate real-time connection state with no simulated/mock status.
 */
export function useBackendHealth() {
  const [state, setState] = useState({
    status: 'checking', // 'checking' | 'connected' | 'disconnected'
    latencyMs: null,
    lastChecked: null,
    error: null,
    endpoint: `${API_BASE_URL}/api/health`,
  });

  const checkHealth = useCallback(async () => {
    setState((prev) => ({
      ...prev,
      status: 'checking',
      error: null,
    }));

    try {
      const { data, latencyMs } = await fetchBackendHealth();

      if (data?.status === 'ok') {
        setState({
          status: 'connected',
          latencyMs,
          lastChecked: new Date(),
          error: null,
          endpoint: `${API_BASE_URL}/api/health`,
        });
      } else {
        setState({
          status: 'disconnected',
          latencyMs: null,
          lastChecked: new Date(),
          error: 'Unexpected health payload received from backend',
          endpoint: `${API_BASE_URL}/api/health`,
        });
      }
    } catch (error) {
      setState({
        status: 'disconnected',
        latencyMs: null,
        lastChecked: new Date(),
        error: error.message || 'Unable to reach backend API',
        endpoint: `${API_BASE_URL}/api/health`,
      });
    }
  }, []);

  useEffect(() => {
    checkHealth();
  }, [checkHealth]);

  return { ...state, retry: checkHealth };
}
