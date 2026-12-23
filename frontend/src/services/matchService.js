import { apiRequest } from './api.js';

/**
 * Fetches all matches via GET /api/matches (public).
 */
export function fetchMatches() {
  return apiRequest('/api/matches', {
    method: 'GET',
    auth: false,
  });
}

/**
 * Fetches the full match snapshot via GET /api/matches/:id (public).
 */
export function fetchMatchSnapshot(matchId = 'demo') {
  return apiRequest(`/api/matches/${encodeURIComponent(matchId)}`, {
    method: 'GET',
    auth: false,
  });
}

/**
 * Fetches replay balls strictly after `since` via GET /api/matches/:id/balls?since=seq.
 */
export function fetchMatchBalls(matchId = 'demo', since = 0) {
  return apiRequest(
    `/api/matches/${encodeURIComponent(matchId)}/balls?since=${encodeURIComponent(since)}`,
    {
      method: 'GET',
      auth: false,
    }
  );
}

/**
 * Triggers one simulated delivery via POST /api/matches/:id/simulate (admin only).
 */
export function simulateNextBall(matchId = 'demo') {
  return apiRequest(`/api/matches/${encodeURIComponent(matchId)}/simulate`, {
    method: 'POST',
    auth: true,
  });
}
