import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { api, getToken, setToken } from './api';
import type { Role, User } from './types';

type AuthCtx = {
  user: User | null;
  ready: boolean;
  publicDashboard: boolean;
  login: (username: string, password: string) => Promise<void>;
  logout: () => void;
  can: (role: Role) => boolean;
  loginOpen: boolean;
  setLoginOpen: (v: boolean) => void;
};

const Ctx = createContext<AuthCtx>(null as unknown as AuthCtx);
const rank: Record<Role, number> = { viewer: 1, supervisor: 2, admin: 3 };

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);
  const [publicDashboard, setPublic] = useState(true);
  const [loginOpen, setLoginOpen] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const cfg = await api<{ publicDashboard: boolean }>('/config');
        setPublic(cfg.publicDashboard);
        if (getToken()) setUser(await api<User>('/auth/me'));
      } catch {
        setToken(null);
      } finally {
        setReady(true);
      }
    })();
  }, []);

  const login = useCallback(async (username: string, password: string) => {
    const r = await api<{ token: string; user: User }>('/auth/login', { method: 'POST', body: { username, password } });
    setToken(r.token);
    setUser(r.user);
    setLoginOpen(false);
  }, []);

  const logout = useCallback(() => {
    setToken(null);
    setUser(null);
  }, []);

  const can = useCallback((role: Role) => !!user && rank[user.role] >= rank[role], [user]);

  return (
    <Ctx.Provider value={{ user, ready, publicDashboard, login, logout, can, loginOpen, setLoginOpen }}>
      {children}
    </Ctx.Provider>
  );
}

export const useAuth = () => useContext(Ctx);
