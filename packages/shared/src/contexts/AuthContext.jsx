/**
 * AuthContext — React context for authentication state.
 *
 * Manages accessToken, user object, login/logout, and 401 auto-refresh.
 * Tokens are held in memory (NOT localStorage) per security requirements.
 */
import { createContext, useContext, useState, useCallback, useMemo, useEffect } from 'react';
import * as authApi from '../api/auth.js';
import { setAccessToken, setRefreshFunction } from '../api/client.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [accessToken, setToken] = useState(null);
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  // Sync the module-level token with component state
  const updateToken = useCallback((token) => {
    setToken(token);
    setAccessToken(token);
  }, []);

  // Try to refresh token on mount (if HttpOnly cookie exists)
  useEffect(() => {
    let cancelled = false;
    const tryRefresh = async () => {
      try {
        const data = await authApi.refreshToken();
        if (!cancelled) {
          updateToken(data.accessToken);
          if (data.user) {
            setUser(data.user);
          }
        }
      } catch {
        // No valid refresh cookie — stay logged out
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };
    tryRefresh();
    return () => {
      cancelled = true;
    };
  }, [updateToken]);

  // Wire up the auto-refresh function for loggedFetch
  useEffect(() => {
    setRefreshFunction(async () => {
      const data = await authApi.refreshToken();
      updateToken(data.accessToken);
      if (data.user) {
        setUser(data.user);
      }
      return data.accessToken;
    });
  }, [updateToken]);

  const login = useCallback(
    async (username, password, workstationId) => {
      const data = await authApi.login(username, password, workstationId);
      updateToken(data.accessToken);
      setUser(data.user);
      return data;
    },
    [updateToken]
  );

  const logout = useCallback(async () => {
    try {
      await authApi.logout();
    } finally {
      updateToken(null);
      setUser(null);
    }
  }, [updateToken]);

  const value = useMemo(
    () => ({
      accessToken,
      user,
      loading,
      isAuthenticated: !!accessToken,
      login,
      logout,
    }),
    [accessToken, user, loading, login, logout]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
