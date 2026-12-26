import { useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { getStoredToken, setStoredToken } from '../lib/storage.js';

export function useAuth() {
  const [user, setUser] = useState(null);
  const [token, setToken] = useState(() => getStoredToken());
  const [checking, setChecking] = useState(() => Boolean(getStoredToken()));

  useEffect(() => {
    const existing = getStoredToken();
    if (!existing) {
      setChecking(false);
      return;
    }
    let cancelled = false;
    api
      .me(existing)
      .then((res) => {
        if (!cancelled) {
          setUser(res.user);
          setToken(existing);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setStoredToken(null);
          setToken(null);
          setUser(null);
        }
      })
      .finally(() => {
        if (!cancelled) setChecking(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const login = useCallback(async (email, password) => {
    const res = await api.login({ email, password });
    setStoredToken(res.token);
    setToken(res.token);
    setUser(res.user);
    return res.user;
  }, []);

  const signup = useCallback(async (name, email, password) => {
    const res = await api.signup({ name, email, password });
    setStoredToken(res.token);
    setToken(res.token);
    setUser(res.user);
    return res.user;
  }, []);

  const logout = useCallback(() => {
    setStoredToken(null);
    setToken(null);
    setUser(null);
  }, []);

  return {
    user,
    token,
    checking,
    isAuthenticated: Boolean(user),
    isAdmin: user?.role === 'admin',
    login,
    signup,
    logout,
  };
}
