import { apiRequest } from './api.js';

/**
 * Fetches live WebSocket & simulator telemetry for the admin dashboard.
 * Protected endpoint: GET /api/admin/realtime-stats (admin role required).
 */
export function fetchRealtimeStats() {
  return apiRequest('/api/admin/realtime-stats', {
    method: 'GET',
    auth: true,
  });
}
