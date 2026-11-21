/**
 * Supabase access for the server. Two clients, as in the app's original API
 * routes: one scoped to the caller's JWT (so RLS and the tested SQL functions
 * enforce the caller's own permissions), and one with the secret key that
 * bypasses RLS — used only to settle payments EPS has confirmed.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { env, hasDatabase } from '../config/env';

const options = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } } as const;

/** True when this server has a database to record payments in. */
export const serverBackend = () => hasDatabase();

/** A client acting as the bearer of this token, so their own permissions apply. */
export function clientForToken(token: string | null): SupabaseClient | null {
  if (!serverBackend() || !token) return null;
  return createClient(env.supabase.url, env.supabase.publishableKey, {
    ...options,
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
}

/** As the server itself, past row-level security. Only for settling payments. */
export function asServer(): SupabaseClient | null {
  if (!env.supabase.url || !env.supabase.secretKey) return null;
  return createClient(env.supabase.url, env.supabase.secretKey, options);
}

export type PayMethod = 'bKash' | 'Nagad' | 'Rocket' | 'Card' | 'Bank' | 'Bangla QR';

/** EPS names the wallet or bank used as a "financial entity". */
export function payMethodFrom(entity?: string): PayMethod | null {
  const e = (entity ?? '').toLowerCase();
  if (!e) return null;
  if (e.includes('bkash')) return 'bKash';
  if (e.includes('nagad')) return 'Nagad';
  if (e.includes('rocket')) return 'Rocket';
  if (e.includes('qr')) return 'Bangla QR';
  if (/visa|master|amex|card/.test(e)) return 'Card';
  return 'Bank';
}

/**
 * Records what EPS says about a payment. Only final answers settle it; a
 * pending one is left for the next check or EPS's notification. Delegates the
 * money move to the tested settle_payment() SQL function.
 */
export async function settleFromEps(
  txn: string,
  v: { status: string; amount: number; epsTransactionId?: string; method?: string },
): Promise<string | null> {
  const s = v.status.toLowerCase();
  if (s !== 'success' && s !== 'failed' && s !== 'fail' && s !== 'cancel' && s !== 'cancelled') return null;
  const admin = asServer();
  if (!admin) throw new Error('SUPABASE_SECRET_KEY isn’t set on this server, so payments can’t be recorded.');
  const { data, error } = await admin.rpc('settle_payment', {
    txn,
    ok: s === 'success',
    provider_ref: v.epsTransactionId ?? null,
    paid_amount: s === 'success' && v.amount ? Math.round(v.amount) : null,
    paid_method: payMethodFrom(v.method),
  });
  if (error) throw new Error(error.message);
  return data as string;
}
