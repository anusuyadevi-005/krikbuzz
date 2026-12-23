const DEFAULT_API_URL = 'http://localhost:5000';
const DEFAULT_TIMEOUT_MS = 8000;

export const TOKEN_STORAGE_KEY = 'krikbuzz_auth_token';

/**
 * Normalizes the configured API base URL by trimming trailing slashes.
 */
export const API_BASE_URL = (import.meta.env.VITE_API_URL || DEFAULT_API_URL).replace(
  /\/+$/,
  ''
);

let unauthorizedHandler = null;

/**
 * Registers a callback invoked when an authenticated request returns HTTP 401.
 * Used by AuthContext to clear expired or revoked sessions automatically.
 */
export function setUnauthorizedHandler(handler) {
  unauthorizedHandler = handler;
}

export function getStoredToken() {
  try {
    return window.localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token) {
  try {
    if (token) {
      window.localStorage.setItem(TOKEN_STORAGE_KEY, token);
    } else {
      window.localStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  } catch {
    // Ignore storage failures (e.g., restricted browsing mode)
  }
}

/**
 * Reusable JSON fetch wrapper with timeout protection, optional automatic
 * Bearer token attachment, and safe error handling.
 *
 * @param {string} path - API path starting with '/' (e.g. '/api/health')
 * @param {RequestInit & { timeoutMs?: number, auth?: boolean, token?: string | null }} [options]
 * @returns {Promise<{ data: any, status: number, latencyMs: number }>}
 */
export async function apiRequest(path, options = {}) {
  const {
    timeoutMs = DEFAULT_TIMEOUT_MS,
    headers = {},
    auth = true,
    token: explicitToken,
    ...restOptions
  } = options;

  const controller = new AbortController();
  const timerId = setTimeout(() => controller.abort(), timeoutMs);
  const startedAt = performance.now();

  const bearerToken = auth ? (explicitToken ?? getStoredToken()) : null;

  try {
    const response = await fetch(`${API_BASE_URL}${path}`, {
      ...restOptions,
      headers: {
        Accept: 'application/json',
        ...(restOptions.body ? { 'Content-Type': 'application/json' } : {}),
        ...(bearerToken ? { Authorization: `Bearer ${bearerToken}` } : {}),
        ...headers,
      },
      signal: controller.signal,
    });

    const latencyMs = Math.round(performance.now() - startedAt);
    const contentType = response.headers.get('content-type') || '';
    const data = contentType.includes('application/json')
      ? await response.json()
      : null;

    if (!response.ok) {
      if (response.status === 401 && bearerToken && unauthorizedHandler) {
        unauthorizedHandler();
      }
      const error = new Error(
        data?.message || `Request failed with status ${response.status}`
      );
      error.status = response.status;
      error.data = data;
      throw error;
    }

    return { data, status: response.status, latencyMs };
  } catch (error) {
    if (error.name === 'AbortError') {
      throw new Error('Request timed out. Please check your connection and retry.');
    }
    throw error;
  } finally {
    clearTimeout(timerId);
  }
}

/**
 * Calls the mandatory backend health endpoint: GET /api/health
 */
export function fetchBackendHealth() {
  return apiRequest('/api/health', { auth: false, timeoutMs: 5000 });
}
