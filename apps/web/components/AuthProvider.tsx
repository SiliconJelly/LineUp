'use client';

import { createContext, useContext, useCallback, useEffect, useState, type ReactNode } from 'react';
import type { PublicUser, Profile, AuthSession } from '@/lib/types';
import {
  getSession, saveSession, clearSession,
  fetchMe, refreshSession, signOut as apiSignOut,
} from '@/lib/auth';

interface AuthState {
  loading: boolean;
  user: PublicUser | null;
  profile: Profile | null;
  token: string | null;
  setAuth: (session: AuthSession, user: PublicUser) => void;
  setProfile: (p: Profile) => void;
  logout: () => Promise<void>;
}

const Ctx = createContext<AuthState>({
  loading: true, user: null, profile: null, token: null,
  setAuth: () => {}, setProfile: () => {}, logout: async () => {},
});

export function useSession() {
  return useContext(Ctx);
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState<PublicUser | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [token, setToken] = useState<string | null>(null);

  const setAuth = useCallback((session: AuthSession, u: PublicUser) => {
    saveSession(session);
    setToken(session.access_token);
    setUser(u);
  }, []);

  const logout = useCallback(async () => {
    const t = getSession()?.access_token;
    clearSession();
    setToken(null);
    setUser(null);
    setProfile(null);
    if (t) {
      try { await apiSignOut(t); } catch {}
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const s = getSession();
      if (!s) { setLoading(false); return; }
      try {
        const me = await fetchMe(s.access_token);
        if (cancelled) return;
        setToken(s.access_token);
        setUser(me.user);
        setProfile(me.profile);
      } catch {
        // token expired — try refresh
        try {
          const fresh = await refreshSession(s.refresh_token);
          if (cancelled) return;
          saveSession(fresh.session);
          setToken(fresh.session.access_token);
          setUser(fresh.user);
          const me = await fetchMe(fresh.session.access_token);
          if (cancelled) return;
          setProfile(me.profile);
        } catch {
          if (cancelled) return;
          clearSession();
        }
      }
      if (!cancelled) setLoading(false);
    })();
    return () => { cancelled = true; };
  }, []);

  // Auto-refresh 30s before expiry
  useEffect(() => {
    const s = getSession();
    if (!s?.expires_at) return;
    const ms = (s.expires_at * 1000) - Date.now() - 30_000;
    if (ms <= 0) return;
    const id = setTimeout(async () => {
      try {
        const fresh = await refreshSession(s.refresh_token);
        saveSession(fresh.session);
        setToken(fresh.session.access_token);
        setUser(fresh.user);
      } catch {
        clearSession();
        setToken(null);
        setUser(null);
        setProfile(null);
      }
    }, ms);
    return () => clearTimeout(id);
  }, [token]);

  return (
    <Ctx value={{ loading, user, profile, token, setAuth, setProfile, logout }}>
      {children}
    </Ctx>
  );
}
