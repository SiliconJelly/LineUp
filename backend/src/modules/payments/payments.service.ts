/**
 * Payments business logic. Ported from the app's EPS API routes: the server
 * prices the order (via the tested start_payment() SQL function), opens EPS's
 * checkout, and records EPS's answer (settle_payment()). The money moves inside
 * those SQL functions, so a retry or a forged notification can't double-credit.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { HttpError } from '../../middleware/error';
import { demoAllowed, epsConfig, initialize, newTransactionId, verify } from '../../lib/eps';
import { asServer, serverBackend, settleFromEps } from '../../lib/supabase';
import type { InitiateBody } from './payments.schema';

export type StartResult = {
  mode: 'demo' | 'eps';
  merchantTransactionId: string;
  amount: number;
  redirectUrl?: string;
};

export type VerifyResult = {
  mode: 'demo' | 'eps';
  status?: string;
  amount?: number;
  epsTransactionId?: string;
  method?: string;
};

/** Starts a payment: prices and records it, then opens EPS's checkout. */
export async function startPayment(args: {
  db: SupabaseClient | null;
  body: InitiateBody;
  origin: string;
}): Promise<StartResult> {
  const { db, body, origin } = args;

  let amount = Math.round(Number(body.amount));
  let merchantTransactionId = newTransactionId();
  let productName = String(body.purpose ?? 'LineUp').slice(0, 60);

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
  } else if (!Number.isFinite(amount) || amount < 10 || amount > 100000) {
    throw new HttpError(400, 'Amount must be between ৳10 and ৳1,00,000.');
  }

  const c = epsConfig();
  if (!c) {
    if (demoAllowed()) return { mode: 'demo', merchantTransactionId, amount };
    throw new HttpError(503, 'Payments aren’t set up on this server yet.');
  }

  const base = c.publicUrl || origin;
  const back = encodeURIComponent(body.returnTo ?? 'lineup://payments/return');
  try {
    const { redirectUrl } = await initialize(c, {
      merchantTransactionId,
      orderId: String(body.order?.ref ?? body.orderId ?? merchantTransactionId).slice(0, 40),
      amount,
      productName,
      customer: { name: body.customer?.name || 'LineUp player', phone: body.customer?.phone || '' },
      returnUrl: (status) =>
        `${base}/api/payments/eps/return?status=${status}&merchantTransactionId=${merchantTransactionId}&to=${back}`,
    });
    return { mode: 'eps', redirectUrl, merchantTransactionId, amount };
  } catch (e) {
    throw new HttpError(502, e instanceof Error ? e.message : 'EPS couldn’t start the payment.');
  }
}

/** The source of truth for whether a payment went through: asks EPS, records it. */
export async function verifyPayment(args: {
  db: SupabaseClient | null;
  merchantTransactionId: string;
  test: boolean;
}): Promise<VerifyResult> {
  const { db, merchantTransactionId: id, test } = args;
  const c = epsConfig();

  if (!c) {
    if (!demoAllowed()) throw new HttpError(503, 'Payments aren’t set up on this server yet.');
    // Development without EPS: a signed-in test payment of your own is marked paid.
    if (serverBackend() && test) {
      const own = db ? await db.from('payments').select('id').eq('merchant_txn_id', id).maybeSingle() : null;
      if (!own?.data) throw new HttpError(403, 'That isn’t your payment.');
      if (!asServer()) throw new HttpError(503, 'Set SUPABASE_SECRET_KEY on the dev server to test payments.');
      await settleFromEps(id, { status: 'Success', amount: 0, epsTransactionId: `TEST-${id.slice(-6)}`, method: 'bKash' });
      return { mode: 'demo', status: 'Success' };
    }
    return { mode: 'demo' };
  }

  try {
    const v = await verify(c, id);
    if (serverBackend()) await settleFromEps(id, v);
    return { mode: 'eps', ...v };
  } catch (e) {
    throw new HttpError(502, e instanceof Error ? e.message : 'Couldn’t check the payment.');
  }
}

/**
 * EPS's server-to-server notification. The body only hints which payment
 * changed; we ask EPS for the real status, so a forged notification settles
 * nothing. Throws 5xx so EPS retries.
 */
export async function handleIpn(txn: string): Promise<{ received: true; status: string }> {
  const c = epsConfig();
  if (!c || !serverBackend()) throw new HttpError(503, 'Payments aren’t set up on this server.');
  const v = await verify(c, txn);
  const status = await settleFromEps(txn, v);
  return { received: true, status: status ?? v.status };
}

/** Where EPS's browser return should bounce to — only LineUp's own destinations. */
export function returnDestination(args: { status: string; txn: string; to: string; origin: string }): string {
  const { status, txn, to, origin } = args;
  const allowed = /^(lineup|exp|exps):\/\//.test(to) || to.startsWith(`${origin}/`);
  const dest = new URL(allowed ? to : 'lineup://payments/return');
  dest.searchParams.set('status', status);
  dest.searchParams.set('merchantTransactionId', txn);
  return dest.toString();
}
