/**
 * Supabase access for the server. Two clients, as in the app's original API
 * routes: one scoped to the caller's JWT (so RLS and the tested SQL functions
 * enforce the caller's own permissions), and one with the secret key that
 * bypasses RLS — used only to settle payments the gateway has confirmed.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { env, hasDatabase } from '../config/env.js';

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

/**
 * A fresh signed-out client for starting a sign-in (send a code, verify it,
 * exchange a password or a Google/Apple ID token). Nothing is stored: the
 * session it gets back is handed to the caller, who keeps it.
 */
export function anonClient(): SupabaseClient | null {
  if (!serverBackend()) return null;
  return createClient(env.supabase.url, env.supabase.publishableKey, options);
}

/**
 * Supabase Auth's REST API, as the bearer of `token`. For the calls that act
 * on the caller's own sign-in (sign out, add an email) and need only their
 * JWT, not a stored session. Returns the JSON body, or throws its message.
 */
export async function authRest<T = unknown>(path: string, init: { method: string; token: string; body?: unknown }): Promise<T> {
  const res = await fetch(`${env.supabase.url}/auth/v1${path}`, {
    method: init.method,
    headers: {
      apikey: env.supabase.publishableKey,
      Authorization: `Bearer ${init.token}`,
      ...(init.body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const text = await res.text();
  const json = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  if (!res.ok) throw Object.assign(new Error(String(json.msg ?? json.message ?? json.error_description ?? json.error ?? 'Auth request failed.')), { status: res.status });
  return json as T;
}

/** As the server itself, past row-level security. Only for settling payments. */
export function asServer(): SupabaseClient | null {
  if (!env.supabase.url || !env.supabase.secretKey) return null;
  return createClient(env.supabase.url, env.supabase.secretKey, options);
}

export type PayMethod = 'bKash' | 'Nagad' | 'Rocket' | 'Card' | 'Bank' | 'Bangla QR';

/**
 * The wallet, card or bank SSLCommerz says was used (its card_type, such as
 * "BKash", "DBBL Mobile Banking" or "VISA-Dutch Bangla"), in LineUp's words.
 */
export function payMethodFrom(cardType?: string): PayMethod | null {
  const e = (cardType ?? '').toLowerCase();
  if (!e) return null;
  if (e.includes('bkash')) return 'bKash';
  if (e.includes('nagad')) return 'Nagad';
  // Rocket is Dutch-Bangla Bank's mobile banking.
  if (e.includes('rocket') || /dbbl\s*mobile/.test(e)) return 'Rocket';
  if (e.includes('qr')) return 'Bangla QR';
  if (/visa|master|amex|nexus|unionpay|card/.test(e)) return 'Card';
  return 'Bank';
}

/**
 * Records a payment the gateway has confirmed. Only a paid answer settles it;
 * anything else is left pending for the next check or notification. The
 * money moves inside the tested settle_payment() SQL function, which is safe
 * to call more than once for the same payment.
 */
export async function settleConfirmed(
  txn: string,
  v: { status: 'paid' | 'pending'; amount: number; providerRef?: string; method?: string },
  /** The gateway confirming it; the SQL refuses a payment that went to another one. Null: development only. */
  via: 'sslcommerz' | 'bkash' | 'banglaqr' | null,
): Promise<string | null> {
  if (v.status !== 'paid') return null;
  const admin = asServer();
  if (!admin) throw new Error("SUPABASE_SECRET_KEY isn't set on this server, so payments can't be recorded.");
  const { data, error } = await admin.rpc('settle_payment', {
    txn,
    ok: true,
    provider_ref: v.providerRef ?? null,
    paid_amount: v.amount ? Math.round(v.amount) : null,
    paid_method: payMethodFrom(v.method),
    via,
  });
  if (error) throw new Error(error.message);
  return data as string;
}
