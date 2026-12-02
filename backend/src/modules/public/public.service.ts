/**
 * Public reads: verified turfs and tonight's slots, via the anon Supabase
 * client. The database's RLS ("Anyone sees verified turfs") and column grants
 * enforce what's exposed — this service never widens them.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { env } from '../../config/env.js';

const SAFE_TURF_COLS = 'id, name, area, address, rooftop, formats, price_per_hour, rating, amenities, slot_hours, lat, lng' as const;

let _anon: SupabaseClient | null = null;
function anon(): SupabaseClient | null {
  if (!env.supabase.url || !env.supabase.publishableKey) return null;
  _anon ??= createClient(env.supabase.url, env.supabase.publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  return _anon;
}

export async function listTurfs() {
  const db = anon();
  if (!db) return [];
  const { data, error } = await db.from('turfs').select(SAFE_TURF_COLS).not('verified_at', 'is', null).order('rating', { ascending: false });
  if (error) throw new Error(error.message);
  return data ?? [];
}

export async function listSlots(night: string) {
  const db = anon();
  if (!db) return [];
  const { data, error } = await db.rpc('turf_nights', { n: night });
  if (error) throw new Error(error.message);
  return (data ?? []) as { turf_id: string; hour: number; taken: boolean }[];
}
