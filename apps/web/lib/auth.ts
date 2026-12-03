import type { AuthSession, SignedIn, MeResponse, WorldResponse } from './types';

const BASE = process.env.NEXT_PUBLIC_API_BASE ?? 'http://localhost:8080';

async function post<T>(path: string, body: unknown, token?: string): Promise<T> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers['Authorization'] = `Bearer ${token}`;
  const res = await fetch(`${BASE}${path}`, { method: 'POST', headers, body: JSON.stringify(body) });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error ?? `API ${res.status}`);
  return data as T;
}

async function get<T>(path: string, token: string): Promise<T> {
  const res = await fetch(`${BASE}${path}`, { headers: { 'Authorization': `Bearer ${token}` } });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error ?? `API ${res.status}`);
  return data as T;
}

// ── Auth API calls ──

export const sendOtp = (phone: string, turnstileToken?: string) =>
  post<{ sent: true }>('/api/auth/otp', { phone, turnstileToken });

export const verifyOtp = (phone: string, code: string) =>
  post<SignedIn>('/api/auth/otp/verify', { phone, code });

export const emailSignIn = (email: string, password: string, turnstileToken?: string) =>
  post<SignedIn>('/api/auth/email/signin', { email, password, turnstileToken });

export const emailSignUp = (email: string, password: string, turnstileToken?: string) =>
  post<SignedIn | { needsConfirmation: true }>('/api/auth/email/signup', { email, password, turnstileToken });

export const refreshSession = (refreshToken: string) =>
  post<SignedIn>('/api/auth/refresh', { refreshToken });

export const signOut = (token: string) =>
  post<{ signedOut: true }>('/api/auth/signout', {}, token);

export const fetchMe = (token: string) =>
  get<MeResponse>('/api/auth/me', token);

export const submitOnboarding = (token: string, body: {
  role: 'player' | 'owner' | 'referee';
  name: string;
  area?: string | null;
  position?: string | null;
}) => post<{ created: boolean }>('/api/auth/onboarding', body, token);

// ── Booking + World ──

export const bookSlot = (token: string, turfId: string, night: string, hour: number) =>
  post<{ id: string }>(`/api/turfs/${turfId}/bookings`, { night, hour }, token);

export const fetchWorld = (token: string, night: string) =>
  get<WorldResponse>(`/api/world?night=${night}`, token);

// ── Token storage (memory + localStorage backup) ──

const STORAGE_KEY = 'lineup_session';

let memSession: AuthSession | null = null;

export function getSession(): AuthSession | null {
  if (memSession) return memSession;
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      memSession = JSON.parse(raw) as AuthSession;
      return memSession;
    }
  } catch {}
  return null;
}

export function saveSession(s: AuthSession): void {
  memSession = s;
  if (typeof window === 'undefined') return;
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(s)); } catch {}
}

export function clearSession(): void {
  memSession = null;
  if (typeof window === 'undefined') return;
  try { localStorage.removeItem(STORAGE_KEY); } catch {}
}
