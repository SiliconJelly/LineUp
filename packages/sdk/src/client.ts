import { createClient, type SupabaseClient, type SupabaseClientOptions } from '@supabase/supabase-js';

/**
 * Create the LineUp Supabase client. Each surface calls this with its own env
 * and auth storage — the mobile app with SQLite-backed storage, the web app
 * with cookies via @supabase/ssr — so every client talks to the same project
 * the same way. Row-level security protects the data, so the publishable key
 * is public by design.
 */
export function createLineupClient(url: string, key: string, options?: SupabaseClientOptions<'public'>): SupabaseClient {
  return createClient(url, key, options);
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
export async function rpc<T = unknown>(client: SupabaseClient, fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await client.rpc(fn, args);
  if (error) throw new Error(error.message);
  return data as T;
}

/** Throws a query's error, or returns its rows. */
export function rows<T>(r: { data: T[] | null; error: { message: string } | null }): T[] {
  if (r.error) throw new Error(r.error.message);
  return r.data ?? [];
}
