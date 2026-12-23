import { apiRequest } from './api.js';

/**
 * Fetches approved public chat history.
 * Supports `?since=chatSeq` (recovery), `?before=chatSeq` (older), and `?limit=N`.
 */
export function fetchChatHistory(matchId = 'demo', { since, before, limit = 50 } = {}) {
  const params = new URLSearchParams();
  params.set('limit', String(limit));
  if (since !== undefined && since !== null) params.set('since', String(since));
  if (before !== undefined && before !== null) params.set('before', String(before));

  return apiRequest(
    `/api/matches/${encodeURIComponent(matchId)}/chat?${params.toString()}`,
    {
      method: 'GET',
      auth: false,
    }
  );
}

/**
 * Sends a chat message through server-side validation, rate limit, and Gemini moderation.
 */
export function sendChatMessage(matchId = 'demo', text) {
  return apiRequest(`/api/matches/${encodeURIComponent(matchId)}/chat`, {
    method: 'POST',
    auth: true,
    body: JSON.stringify({ text }),
  });
}

/**
 * Fetches real chat & moderation operational metrics (admin only).
 */
export function fetchAdminChatStats() {
  return apiRequest('/api/admin/chat-stats', {
    method: 'GET',
    auth: true,
  });
}
