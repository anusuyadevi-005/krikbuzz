import { apiRequest } from './api.js';

/**
 * Registers a new fan account via POST /api/auth/signup.
 */
export function signupRequest({ name, email, password }) {
  return apiRequest('/api/auth/signup', {
    method: 'POST',
    auth: false,
    body: JSON.stringify({ name, email, password }),
  });
}

/**
 * Authenticates an existing user via POST /api/auth/login.
 */
export function loginRequest({ email, password }) {
  return apiRequest('/api/auth/login', {
    method: 'POST',
    auth: false,
    body: JSON.stringify({ email, password }),
  });
}

/**
 * Restores and validates the current session via GET /api/auth/me.
 */
export function fetchCurrentUser(token) {
  return apiRequest('/api/auth/me', {
    method: 'GET',
    auth: true,
    token,
  });
}

/**
 * Calls the Phase 2 admin-protected authorization boundary (returns 501 for admins).
 */
export function testSimulateBoundary(matchId = 'demo') {
  return apiRequest(`/api/matches/${encodeURIComponent(matchId)}/simulate`, {
    method: 'POST',
    auth: true,
  });
}
