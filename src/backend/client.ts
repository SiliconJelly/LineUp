import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { AppState, Platform } from 'react-native';

import { authStorage } from './storage';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL ?? '';
const key = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? '';

/**
 * True when this build talks to Supabase. Without EXPO_PUBLIC_SUPABASE_URL and
 * EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY the app runs on its demo data, offline.
 * Both values are public by design: row level security protects the data.
 */
export const backendEnabled = !!(url && key);

export const supabase: SupabaseClient | null = backendEnabled
  ? createClient(url, key, {
      auth: { storage: authStorage, autoRefreshToken: true, persistSession: true, detectSessionInUrl: false, flowType: 'pkce' },
    })
  : null;

// Refresh the sign-in only while the app is open, as Supabase recommends on mobile.
if (supabase && Platform.OS !== 'web') {
  AppState.addEventListener('change', (state) => {
    if (state === 'active') supabase.auth.startAutoRefresh();
    else supabase.auth.stopAutoRefresh();
  });
}

export function db(): SupabaseClient {
  if (!supabase) throw new Error('This build has no backend.');
  return supabase;
}

/** What went wrong, in words a person can act on. Database functions already raise those. */
export function problem(e: unknown): string {
  const m = e instanceof Error ? e.message : typeof e === 'object' && e && 'message' in e ? String((e as { message: unknown }).message) : '';
  if (/Failed to fetch|Network request failed|NetworkError/i.test(m)) return 'You’re offline. Check your connection and try again.';
  if (/JWT|not authenticated|Sign in first/i.test(m)) return 'Your sign-in expired. Sign in again.';
  if (/permission denied|row-level security/i.test(m)) return 'You don’t have access to that.';
  return m || 'Something went wrong. Try again.';
}

/** Calls a database function and throws its message on failure. */
export async function rpc<T = unknown>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await db().rpc(fn, args);
  if (error) throw new Error(error.message);
  return data as T;
}

/** Throws a query's error, or returns its rows. */
export function rows<T>(r: { data: T[] | null; error: { message: string } | null }): T[] {
  if (r.error) throw new Error(r.error.message);
  return r.data ?? [];
}

/** The signed-in person's access token, for the app's own API routes. */
export async function accessToken() {
  if (!supabase) return null;
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}
