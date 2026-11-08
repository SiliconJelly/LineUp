/**
 * Supabase from the app's own API routes (server only; never imported by screens).
 *
 * Environment (EAS environment variables or your host):
 *   EXPO_PUBLIC_SUPABASE_URL, EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY   same as the app
 *   SUPABASE_SECRET_KEY   the project's secret key. Server only: it bypasses row level
 *                         security, and is used for one thing, settling payments EPS confirmed.
 */
import { createClient } from '@supabase/supabase-js';

const url = process.env.SUPABASE_URL || process.env.EXPO_PUBLIC_SUPABASE_URL || '';
const publishable = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY || '';
const secret = process.env.SUPABASE_SECRET_KEY || '';

const options = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };

/** True when this server has a database to record payments in. */
export const serverBackend = () => !!(url && publishable);

/** As the person who sent the request, so their own permissions apply. Null without a token. */
export function asUser(request: Request) {
  const auth = request.headers.get('authorization');
  if (!serverBackend() || !auth?.startsWith('Bearer ')) return null;
  return createClient(url, publishable, { ...options, global: { headers: { Authorization: auth } } });
}

/** As the server itself, past row level security. Only for settling payments. */
export function asServer() {
  if (!url || !secret) return null;
  return createClient(url, secret, options);
}

type PayMethod = 'bKash' | 'Nagad' | 'Rocket' | 'Card' | 'Bank' | 'Bangla QR';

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
 * pending one is left for the next check or EPS's notification.
 */
export async function settleFromEps(txn: string, v: { status: string; amount: number; epsTransactionId?: string; method?: string }) {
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
