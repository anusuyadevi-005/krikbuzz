import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import {
  getStoredToken,
  setStoredToken,
  setUnauthorizedHandler,
} from '../services/api.js';
import {
  fetchCurrentUser,
  loginRequest,
  signupRequest,
} from '../services/authService.js';

const AuthContext = createContext(null);

/**
 * Manages Bearer JWT authentication state across the app.
 *
 * Security note on localStorage persistence:
 * The evaluation API contract uses `Authorization: Bearer <token>`.
 * Only the JWT string is persisted in localStorage (never passwords). Because
 * localStorage is readable by JavaScript in the same origin, production deployments
 * should prevent XSS strictly (React escaping, Helmet/CSP, no untrusted HTML).
 * On every page reload, the stored token is re-verified with GET /api/auth/me.
 */
export function AuthProvider({ children }) {
  const [token, setToken] = useState(() => getStoredToken());
  const [user, setUser] = useState(null);
  const [isLoading, setIsLoading] = useState(() => Boolean(getStoredToken()));

  const clearSession = useCallback(() => {
    setStoredToken(null);
    setToken(null);
    setUser(null);
  }, []);

  const persistSession = useCallback((nextToken, nextUser) => {
    setStoredToken(nextToken);
    setToken(nextToken);
    setUser(nextUser);
  }, []);

  // Automatically clear session if any authenticated API request returns 401.
  useEffect(() => {
    setUnauthorizedHandler(clearSession);
    return () => setUnauthorizedHandler(null);
  }, [clearSession]);

  // Restore session on initial mount / page reload.
  useEffect(() => {
    let active = true;
    const savedToken = getStoredToken();

    if (!savedToken) {
      setIsLoading(false);
      return undefined;
    }

    (async () => {
      try {
        const { data } = await fetchCurrentUser(savedToken);
        if (active && data?.user) {
          setToken(savedToken);
          setUser(data.user);
        } else if (active) {
          clearSession();
        }
      } catch {
        if (active) {
          clearSession();
        }
      } finally {
        if (active) {
          setIsLoading(false);
        }
      }
    })();

    return () => {
      active = false;
    };
  }, [clearSession]);

  const signup = useCallback(
    async ({ name, email, password }) => {
      const { data } = await signupRequest({ name, email, password });
      persistSession(data.token, data.user);
      return data.user;
    },
    [persistSession]
  );

  const login = useCallback(
    async ({ email, password }) => {
      const { data } = await loginRequest({ email, password });
      persistSession(data.token, data.user);
      return data.user;
    },
    [persistSession]
  );

  const logout = useCallback(() => {
    clearSession();
  }, [clearSession]);

  const value = useMemo(
    () => ({
      user,
      token,
      isAuthenticated: Boolean(user && token),
      isAdmin: user?.role === 'admin',
      isLoading,
      signup,
      login,
      logout,
    }),
    [user, token, isLoading, signup, login, logout]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside an AuthProvider');
  }
  return ctx;
}
