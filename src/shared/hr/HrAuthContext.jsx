import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { hrClient, getHrToken, setHrToken } from '@/shared/api/hrClient';

const HrAuthContext = createContext(null);

export function HrAuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  const refresh = async () => {
    if (!getHrToken()) {
      setUser(null);
      setLoading(false);
      return null;
    }
    try {
      const res = await hrClient.get('/auth/me');
      setUser(res.data);
      return res.data;
    } catch {
      setHrToken('');
      setUser(null);
      return null;
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    refresh();
  }, []);

  const login = async (email, password) => {
    const res = await hrClient.post('/auth/login', { email, password });
    setHrToken(res.data.token);
    setUser(res.data.user);
    return res.data.user;
  };

  const logout = () => {
    setHrToken('');
    setUser(null);
  };

  /** May this person use any of these? Keys are the ones on the Department permissions page. */
  const can = useMemo(() => {
    const mine = new Set(user?.perms || []);
    return (...keys) => Boolean(user) && (user.isSuper || keys.some((k) => mine.has(k)));
  }, [user]);

  return (
    <HrAuthContext.Provider value={{ user, loading, can, login, logout, refresh }}>
      {children}
    </HrAuthContext.Provider>
  );
}

export function useHrAuth() {
  const ctx = useContext(HrAuthContext);
  if (!ctx) throw new Error('useHrAuth outside provider');
  return ctx;
}
