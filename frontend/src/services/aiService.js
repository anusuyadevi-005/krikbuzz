import { apiRequest } from './api.js';

/**
 * Asks a grounded question about the current match (authenticated).
 * Returns `{ answer, asOfSeq, matchCycle, innings, grounded, source, sourceReferences }`.
 */
export function askMatchQuestion(matchId = 'demo', question) {
  return apiRequest(`/api/matches/${encodeURIComponent(matchId)}/ask`, {
    method: 'POST',
    auth: true,
    body: JSON.stringify({ question }),
  });
}

/**
 * Fetches persisted completed innings summaries (public).
 */
export function fetchInningsSummaries(matchId = 'demo', { matchCycle, innings } = {}) {
  const params = new URLSearchParams();
  if (matchCycle) params.set('matchCycle', String(matchCycle));
  if (innings) params.set('innings', String(innings));
  const qs = params.toString();

  return apiRequest(
    `/api/matches/${encodeURIComponent(matchId)}/summary${qs ? `?${qs}` : ''}`,
    {
      method: 'GET',
      auth: false,
    }
  );
}

/**
 * Fetches real AI commentary, Q&A, summary, and token metrics (admin only).
 */
export function fetchAdminAiStats() {
  return apiRequest('/api/admin/ai-stats', {
    method: 'GET',
    auth: true,
  });
}
