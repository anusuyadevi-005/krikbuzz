import { apiRequest } from './api.js';

/**
 * Fetches authoritative prediction window state (public).
 */
export function fetchPredictionWindow(matchId = 'demo') {
  return apiRequest(`/api/matches/${encodeURIComponent(matchId)}/prediction-window`, {
    method: 'GET',
    auth: false,
  });
}

/**
 * Submits a next-over run-bucket prediction (authenticated).
 * Passes optional x-match-cycle header to prevent stale cross-cycle submissions.
 */
export function submitPredictionRequest({
  matchId = 'demo',
  innings,
  over,
  bucket,
  matchCycle,
}) {
  return apiRequest(`/api/matches/${encodeURIComponent(matchId)}/predictions`, {
    method: 'POST',
    auth: true,
    headers: matchCycle ? { 'x-match-cycle': String(matchCycle) } : {},
    body: JSON.stringify({ innings, over, bucket }),
  });
}

/**
 * Fetches the authenticated user's prediction history and summary.
 */
export function fetchMyPredictions(matchId = 'demo', filters = {}) {
  const params = new URLSearchParams();
  if (filters.matchCycle) params.set('matchCycle', String(filters.matchCycle));
  if (filters.innings) params.set('innings', String(filters.innings));
  if (filters.status) params.set('status', filters.status);
  const qs = params.toString();

  return apiRequest(
    `/api/matches/${encodeURIComponent(matchId)}/predictions/me${qs ? `?${qs}` : ''}`,
    {
      method: 'GET',
      auth: true,
    }
  );
}

/**
 * Fetches the live leaderboard (public).
 */
export function fetchLeaderboard(
  matchId = 'demo',
  { scope = 'cycle', matchCycle = null, page = 1, limit = 50 } = {}
) {
  const params = new URLSearchParams();
  params.set('scope', scope);
  params.set('page', String(page));
  params.set('limit', String(limit));
  if (scope === 'cycle' && matchCycle) {
    params.set('matchCycle', String(matchCycle));
  }

  return apiRequest(
    `/api/matches/${encodeURIComponent(matchId)}/leaderboard?${params.toString()}`,
    {
      method: 'GET',
      auth: false,
    }
  );
}

/**
 * Fetches real prediction & settlement stats for admins.
 */
export function fetchAdminPredictionStats() {
  return apiRequest('/api/admin/prediction-stats', {
    method: 'GET',
    auth: true,
  });
}
