/**
 * Payments business logic. The server prices the order (the tested
 * start_payment() SQL function), opens SSLCommerz's hosted checkout, and
 * records what SSLCommerz itself says when asked (settle_payment()). The money
 * moves inside those SQL functions, so a retry, a repeated notification or a
 * forged one can't double-credit.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { HttpError } from '../../middleware/error';
import { demoAllowed, gatewayConfig, initialize, LIMITS, verify, type GatewayStatus } from '../../lib/sslcommerz';
import { asServer, payMethodFrom, serverBackend, settleConfirmed, type PayMethod } from '../../lib/supabase';
import type { InitiateBody } from './payments.schema';

export type StartResult = {
  /** test: no gateway on this (development) server; the app shows its test checkout. */
  mode: 'test' | 'gateway';
  merchantTransactionId: string;
  amount: number;
  redirectUrl?: string;
};

export type VerifyResult = {
  mode: 'test' | 'gateway';
  /** paid, or pending (not paid yet, cancelled, failed, or held for review). */
  status?: 'paid' | 'pending';
  amount?: number;
  method?: PayMethod | null;
  providerRef?: string;
  /** Why a payment that went through is being held instead of settled. */
  held?: string;
};

/** Without a database: a time-based, digits-only id, unique per attempt. */
function localTransactionId(): string {
  const d = new Date();
  const p = (n: number, w = 2) => String(n).padStart(w, '0');
  const rand = String(Math.floor(Math.random() * 1e4)).padStart(4, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}${p(d.getMilliseconds(), 3)}${rand}`;
}

/** Starts a payment: prices and records it, then opens SSLCommerz's checkout. */
export async function startPayment(args: { db: SupabaseClient | null; body: InitiateBody; origin: string }): Promise<StartResult> {
  const { db, body, origin } = args;

  let amount = Math.round(Number(body.amount));
  let merchantTransactionId = localTransactionId();
  let productName = String(body.purpose ?? 'LineUp').slice(0, 60);
  const category = body.order?.purpose ?? 'payment';

  if (serverBackend()) {
    if (!db) throw new HttpError(401, 'Sign in to pay.');
    if (!body.order) throw new HttpError(400, 'Say what the payment is for.');
    const { data, error } = await db.rpc('start_payment', {
      purpose: body.order.purpose,
      ref: body.order.ref ?? null,
      asked: Number.isFinite(body.amount) ? Math.round(Number(body.amount)) : null,
    });
    if (error) throw new HttpError(400, error.message);
    const row = (data as { merchant_txn_id: string; amount: number; description: string }[])[0];
    amount = row.amount;
    merchantTransactionId = row.merchant_txn_id;
    productName = row.description.slice(0, 60);
  } else if (!Number.isFinite(amount) || amount < LIMITS.min || amount > LIMITS.max) {
    throw new HttpError(400, 'Amount must be between ৳10 and ৳5,00,000.');
  }

  const c = gatewayConfig();
  if (!c) {
    if (demoAllowed()) return { mode: 'test', merchantTransactionId, amount };
    throw new HttpError(503, 'Payments aren’t set up on this server yet.');
  }
  if (amount < LIMITS.min) throw new HttpError(400, `Online payments start at ৳${LIMITS.min}.`);

  const base = c.publicUrl || origin;
  const back = encodeURIComponent(body.returnTo ?? 'lineup://payments/return');
  try {
    const { redirectUrl } = await initialize(c, {
      tranId: merchantTransactionId,
      amount,
      productName,
      category,
      customer: { name: body.customer?.name || 'LineUp player', phone: body.customer?.phone || '' },
      returnUrl: (outcome) => `${base}/api/payments/return?outcome=${outcome}&txn=${merchantTransactionId}&to=${back}`,
      ipnUrl: `${base}/api/payments/ipn`,
    });
    return { mode: 'gateway', redirectUrl, merchantTransactionId, amount };
  } catch (e) {
    throw new HttpError(502, e instanceof Error ? e.message : 'SSLCommerz couldn’t start the payment.');
  }
}

const result = (v: GatewayStatus): VerifyResult => ({
  mode: 'gateway',
  status: v.status,
  amount: v.amount,
  method: payMethodFrom(v.method),
  providerRef: v.providerRef,
  held: v.held,
});

/** Asks SSLCommerz how a payment went and records the answer. */
async function checkAndSettle(txn: string): Promise<GatewayStatus> {
  const c = gatewayConfig();
  if (!c) throw new HttpError(503, 'Payments aren’t set up on this server.');
  const v = await verify(c, txn);
  if (serverBackend()) await settleConfirmed(txn, v);
  return v;
}

/** Whether a payment went through, for the person who started it. */
export async function verifyPayment(args: { db: SupabaseClient | null; merchantTransactionId: string; test: boolean }): Promise<VerifyResult> {
  const { db, merchantTransactionId: txn, test } = args;

  if (serverBackend()) {
    // Read as the caller: RLS shows only their own payments (or their turf's).
    if (!db) throw new HttpError(401, 'Sign in first.');
    const own = await db.from('payments').select('id').eq('merchant_txn_id', txn).maybeSingle();
    if (!own.data) throw new HttpError(403, 'That isn’t your payment.');
  }

  if (!gatewayConfig()) {
    if (!demoAllowed()) throw new HttpError(503, 'Payments aren’t set up on this server yet.');
    // Development without a gateway: a test payment of your own is marked paid.
    if (serverBackend() && test) {
      if (!asServer()) throw new HttpError(503, 'Set SUPABASE_SECRET_KEY on the dev server to test payments.');
      await settleConfirmed(txn, { status: 'paid', amount: 0, providerRef: `TEST-${txn.slice(-6)}`, method: 'bKash' });
      return { mode: 'test', status: 'paid', method: 'bKash' };
    }
    return { mode: 'test' };
  }

  try {
    return result(await checkAndSettle(txn));
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw new HttpError(502, e instanceof Error ? e.message : 'Couldn’t check the payment.');
  }
}

/**
 * SSLCommerz's server-to-server notification (IPN). It only tells us which
 * payment changed; we ask SSLCommerz for the real status, so a forged
 * notification settles nothing. Throws 5xx so SSLCommerz tries again.
 */
export async function handleIpn(txn: string): Promise<{ received: true; status: string }> {
  if (!gatewayConfig() || !serverBackend()) throw new HttpError(503, 'Payments aren’t set up on this server.');
  const v = await checkAndSettle(txn);
  return { received: true, status: v.status };
}

/**
 * The customer is back from the checkout. If it says success, settle it now
 * (in case the IPN is slow and the app was closed), then bounce to the app.
 * Never throws: the app checks again with verify.
 */
export async function settleOnReturn(outcome: string, txn: string): Promise<void> {
  if (outcome !== 'success' || !/^\d{10,30}$/.test(txn) || !gatewayConfig() || !serverBackend()) return;
  await checkAndSettle(txn).catch(() => undefined);
}

/** Where the checkout's return should bounce to: only LineUp's own destinations. */
export function returnDestination(args: { outcome: string; txn: string; to: string; origin: string }): string {
  const { outcome, txn, to, origin } = args;
  const allowed = /^(lineup|exp|exps):\/\//.test(to) || to.startsWith(`${origin}/`);
  const dest = new URL(allowed ? to : 'lineup://payments/return');
  dest.searchParams.set('status', ['success', 'fail', 'cancel'].includes(outcome) ? outcome : 'fail');
  dest.searchParams.set('merchantTransactionId', txn);
  return dest.toString();
}
