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
      auth: { storage: authStorage, autoRefreshToken: true, persistSession: true, detectSessionInUrl: false },
    })
  : null;

// Refresh the sign-in only while the app is open, as Supabase recommends on mobile.
if (supabase && Platform.OS !== 'web') {
  AppState.addEventListener('change', (state) => {
    if (state === 'active') supabase.auth.startAutoRefresh();
    else supabase.auth.stopAutoRefresh();
  });
}

/**
 * The Supabase client, for the two things the app still does with it
 * directly: keep the sign-in session (src/auth) and listen on the realtime
 * channel (src/realtime/supabase.ts). Reading and writing the app's data
 * goes through the backend API (./api.ts), never through this.
 */
export function db(): SupabaseClient {
  if (!supabase) throw new Error('This build has no backend.');
  return supabase;
}

/** What went wrong, in words a person can act on. Database functions already raise those. */
export function problem(e: unknown): string {
  const m = e instanceof Error ? e.message : typeof e === 'object' && e && 'message' in e ? String((e as { message: unknown }).message) : '';
  if (/Failed to fetch|Network request failed|NetworkError/i.test(m)) return 'You’re offline. Check your connection and try again.';
  if ((e instanceof Error && e.name === 'AbortError') || /aborted/i.test(m)) return 'The connection is too slow right now. Try again.';
  if (/JWT|not authenticated|Sign in first/i.test(m)) return 'Your sign-in expired. Sign in again.';
  if (/permission denied|row-level security/i.test(m)) return 'You don’t have access to that.';
  return m || 'Something went wrong. Try again.';
}

/** The signed-in person's access token, sent to the backend API. Null when signed out or the sign-in can't be renewed. */
export async function accessToken() {
  if (!supabase) return null;
  const { data } = await supabase.auth.getSession();
  if (data.session) return data.session.access_token;
  // getSession() gives null (no throw) when an expired sign-in's renewal fails, often on a
  // dropped connection; the sign-in is still stored, so try renewing it once more.
  const { data: again } = await supabase.auth.refreshSession();
  return again.session?.access_token ?? null;
}
