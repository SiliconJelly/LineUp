/**
 * Payments business logic, for three ways to pay online:
 *
 *   sslcommerz  SSLCommerz's hosted checkout (bKash, Nagad, Rocket, cards, banks)
 *   bkash       bKash's own tokenized checkout, straight to the bKash app
 *   banglaqr    a Bangla QR paid from any bank or wallet app; its acquirer notifies us
 *
 * The server prices every payment (the tested start_payment() SQL function,
 * which also records which gateway takes it) and records only what the
 * gateway itself confirms (settle_payment(), which refuses a confirmation from
 * any other gateway and is safe to repeat). A retry, a repeated notification
 * or a forged one can't double-credit.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { env } from '../../config/env.js';
import { notificationOk } from '../../lib/banglaqr.js';
import { Bkash, bkashConfig, BkashError, readPayment } from '../../lib/bkash.js';
import { demoAllowed, gatewayConfig, initialize, LIMITS, verify, type GatewayStatus } from '../../lib/sslcommerz.js';
import { asServer, payMethodFrom, serverBackend, settleConfirmed, type PayMethod } from '../../lib/supabase.js';
import { HttpError } from '../../middleware/error.js';
import { qrNotification, type InitiateBody } from './payments.schema.js';

export type Gateway = 'sslcommerz' | 'bkash' | 'banglaqr';
/** live: real money. test: development server without credentials, the app's test checkout. off: not offered. */
export type Availability = 'live' | 'test' | 'off';

const configured: Record<Gateway, () => boolean> = {
  sslcommerz: () => !!gatewayConfig(),
  bkash: () => !!bkashConfig(),
  banglaqr: () => !!env.banglaQr.webhookSecret,
};

/** Which ways to pay this server offers, so the app only shows those. */
export function methods(): Record<Gateway, Availability> {
  const of = (g: Gateway): Availability => (configured[g]() ? 'live' : demoAllowed() ? 'test' : 'off');
  return { sslcommerz: of('sslcommerz'), bkash: of('bkash'), banglaqr: of('banglaqr') };
}

export type StartResult = {
  /** test: no credentials for this gateway on this (development) server; the app shows its test checkout. */
  mode: 'test' | 'gateway';
  gateway: Gateway;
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

function admin(): SupabaseClient {
  const a = asServer();
  if (!a) throw new HttpError(503, 'Set SUPABASE_SECRET_KEY on this server to take payments.');
  return a;
}

/** Prices and records a payment for a gateway (or, without a database, takes the amount asked). */
async function price(db: SupabaseClient | null, body: InitiateBody, gateway: Gateway) {
  if (!serverBackend()) {
    const amount = Math.round(Number(body.amount));
    if (!Number.isFinite(amount) || amount < LIMITS.min || amount > LIMITS.max) throw new HttpError(400, 'Amount must be between ৳10 and ৳5,00,000.');
    return { txn: localTransactionId(), amount, description: String(body.purpose ?? 'LineUp').slice(0, 60) };
  }
  if (!db) throw new HttpError(401, 'Sign in to pay.');
  if (!body.order) throw new HttpError(400, 'Say what the payment is for.');
  const { data, error } = await db.rpc('start_payment', {
    purpose: body.order.purpose,
    ref: body.order.ref ?? null,
    asked: Number.isFinite(body.amount) ? Math.round(Number(body.amount)) : null,
    gateway,
  });
  if (error) throw new HttpError(400, error.message);
  const row = (data as { merchant_txn_id: string; amount: number; description: string }[])[0];
  return { txn: row.merchant_txn_id, amount: row.amount, description: row.description.slice(0, 60) };
}

const backTo = (body: InitiateBody) => encodeURIComponent(body.returnTo ?? 'lineup://payments/return');

/** Starts a payment through SSLCommerz's checkout. */
export async function startPayment(args: { db: SupabaseClient | null; body: InitiateBody; origin: string }): Promise<StartResult> {
  const { db, body, origin } = args;
  const { txn, amount, description } = await price(db, body, 'sslcommerz');
  const c = gatewayConfig();
  if (!c) {
    if (demoAllowed()) return { mode: 'test', gateway: 'sslcommerz', merchantTransactionId: txn, amount };
    throw new HttpError(503, 'Payments aren’t set up on this server yet.');
  }
  if (amount < LIMITS.min) throw new HttpError(400, `Online payments start at ৳${LIMITS.min}.`);
  const base = c.publicUrl || origin;
  try {
    const { redirectUrl } = await initialize(c, {
      tranId: txn,
      amount,
      productName: description,
      category: body.order?.purpose ?? 'payment',
      customer: { name: body.customer?.name || 'LineUp player', phone: body.customer?.phone || '' },
      returnUrl: (outcome) => `${base}/api/payments/return?outcome=${outcome}&txn=${txn}&to=${backTo(body)}`,
      ipnUrl: `${base}/api/payments/ipn`,
    });
    return { mode: 'gateway', gateway: 'sslcommerz', redirectUrl, merchantTransactionId: txn, amount };
  } catch (e) {
    throw new HttpError(502, e instanceof Error ? e.message : 'SSLCommerz couldn’t start the payment.');
  }
}

/** Starts a payment through bKash's own checkout. */
export async function startBkash(args: { db: SupabaseClient | null; body: InitiateBody; origin: string }): Promise<StartResult> {
  const { db, body, origin } = args;
  const { txn, amount } = await price(db, body, 'bkash');
  const c = bkashConfig();
  if (!c) {
    if (demoAllowed()) return { mode: 'test', gateway: 'bkash', merchantTransactionId: txn, amount };
    throw new HttpError(503, 'bKash isn’t set up on this server yet.');
  }
  const base = env.publicUrl || origin;
  try {
    const { paymentId, bkashURL } = await new Bkash(c).create({
      txn,
      amount,
      payerReference: body.customer?.phone || 'LineUp',
      callbackURL: `${base}/api/payments/bkash/callback?txn=${txn}&to=${backTo(body)}`,
    });
    // Kept so the server can ask bKash about this payment later.
    if (serverBackend()) await admin().from('payments').update({ gateway_ref: paymentId }).eq('merchant_txn_id', txn).eq('status', 'pending');
    return { mode: 'gateway', gateway: 'bkash', redirectUrl: bkashURL, merchantTransactionId: txn, amount };
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw new HttpError(502, e instanceof Error ? e.message : 'bKash couldn’t start the payment.');
  }
}

/** Asks SSLCommerz how a payment went and records the answer. */
async function checkSslcommerz(txn: string): Promise<GatewayStatus> {
  const c = gatewayConfig();
  if (!c) throw new HttpError(503, 'Payments aren’t set up on this server.');
  const v = await verify(c, txn);
  if (serverBackend()) await settleConfirmed(txn, v, 'sslcommerz');
  return v;
}

/** Asks bKash how a payment went and records the answer. */
async function checkBkash(txn: string, paymentId: string, execute: boolean) {
  const c = bkashConfig();
  if (!c) throw new HttpError(503, 'bKash isn’t set up on this server.');
  const client = new Bkash(c);
  const v = readPayment(execute ? await client.executeOrQuery(paymentId) : await client.query(paymentId), txn);
  if (serverBackend()) await settleConfirmed(txn, v, 'bkash');
  return v;
}

const result = (v: { status: 'paid' | 'pending'; amount: number; method?: string; providerRef?: string; held?: string }): VerifyResult => ({
  mode: 'gateway',
  status: v.status,
  amount: v.amount,
  method: payMethodFrom(v.method),
  providerRef: v.providerRef,
  held: v.held,
});

type PaymentRow = { provider: string; gateway_ref: string | null; status: string; method: string; provider_txn_id: string | null; amount: number };

/** Whether a payment went through, for the person who started it. */
export async function verifyPayment(args: { db: SupabaseClient | null; merchantTransactionId: string; test: boolean }): Promise<VerifyResult> {
  const { db, merchantTransactionId: txn, test } = args;

  let row: PaymentRow | null = null;
  if (serverBackend()) {
    // Read as the caller: RLS shows only their own payments (or their turf's).
    if (!db) throw new HttpError(401, 'Sign in first.');
    const own = await db.from('payments').select('id').eq('merchant_txn_id', txn).maybeSingle();
    if (!own.data) throw new HttpError(403, 'That isn’t your payment.');
    const { data } = await admin().from('payments').select('provider, gateway_ref, status, method, provider_txn_id, amount').eq('merchant_txn_id', txn).single();
    row = data as PaymentRow;
    if (row.status === 'paid') {
      return { mode: configured[row.provider as Gateway]?.() ? 'gateway' : 'test', status: 'paid', amount: row.amount, method: row.method as PayMethod, providerRef: row.provider_txn_id ?? undefined };
    }
  }
  const gateway = (row?.provider ?? 'sslcommerz') as Gateway;

  if (!configured[gateway]?.()) {
    if (!demoAllowed()) throw new HttpError(503, 'Payments aren’t set up on this server yet.');
    // Development without credentials: a test payment of your own is marked paid, as the gateway would.
    if (serverBackend() && test) {
      admin();
      const method = gateway === 'banglaqr' ? 'Bangla QR' : 'bKash';
      await settleConfirmed(txn, { status: 'paid', amount: 0, providerRef: `TEST-${txn.slice(-6)}`, method }, null);
      return { mode: 'test', status: 'paid', method: payMethodFrom(method) };
    }
    return { mode: 'test' };
  }

  try {
    if (gateway === 'sslcommerz') return result(await checkSslcommerz(txn));
    if (gateway === 'bkash') return row?.gateway_ref ? result(await checkBkash(txn, row.gateway_ref, false)) : { mode: 'gateway', status: 'pending' };
    // A Bangla QR settles only when its acquirer tells us (banglaQrNotify).
    return { mode: 'gateway', status: 'pending' };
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
  const v = await checkSslcommerz(txn);
  return { received: true, status: v.status };
}

/**
 * The customer is back from SSLCommerz. If it says success, settle it now (in
 * case the IPN is slow and the app was closed), then bounce to the app. Never
 * throws: the app checks again with verify.
 */
export async function settleOnReturn(outcome: string, txn: string): Promise<void> {
  if (outcome !== 'success' || !/^\d{10,30}$/.test(txn) || !gatewayConfig() || !serverBackend()) return;
  await checkSslcommerz(txn).catch(() => undefined);
}

/**
 * bKash sends the player back here after they approve (or don't). On success
 * the server completes the payment with bKash (execute, once) and records it;
 * the callback's own word counts for nothing. Returns where to send the
 * player. Never throws: the app checks again with verify.
 */
export async function bkashCallback(q: { paymentId: string; status: string; txn: string }): Promise<'success' | 'fail' | 'cancel'> {
  if (q.status === 'cancel') return 'cancel';
  if (q.status !== 'success' || !/^\d{10,30}$/.test(q.txn) || !q.paymentId || !bkashConfig()) return 'fail';
  try {
    if (serverBackend()) {
      // Only the bKash payment the server opened for this order.
      const { data } = await admin().from('payments').select('gateway_ref').eq('merchant_txn_id', q.txn).maybeSingle();
      if ((data as { gateway_ref: string | null } | null)?.gateway_ref !== q.paymentId) return 'fail';
    }
    const v = await checkBkash(q.txn, q.paymentId, true);
    return v.status === 'paid' ? 'success' : 'fail';
  } catch (e) {
    if (!(e instanceof BkashError)) console.error('bKash callback', e);
    return 'fail';
  }
}

/**
 * A Bangla QR's acquirer (through its adapter) says a QR was paid. Signed
 * with BANGLA_QR_WEBHOOK_SECRET; the SQL checks the amount and that it really
 * is a Bangla QR payment. Unknown or wrong payments answer 4xx so the
 * acquirer stops retrying; anything else is 5xx so it tries again.
 */
export async function banglaQrNotify(h: { ts: string; sig: string; raw: string; body: unknown }): Promise<{ received: true; status: string }> {
  const secret = env.banglaQr.webhookSecret;
  if (!secret || !serverBackend()) throw new HttpError(503, 'Bangla QR payments aren’t set up on this server.');
  const check = notificationOk(secret, h);
  if (check === 'stale') throw new HttpError(401, 'The notification is too old, or its clock is off.');
  if (check !== 'ok') throw new HttpError(401, 'Bad signature.');
  const n = qrNotification.safeParse(h.body);
  if (!n.success) throw new HttpError(400, 'reference, amount, status and acquirerRef are required.');
  const { reference, amount, currency, status, acquirerRef, payerApp } = n.data;
  // Failed attempts aren't final: the payer can scan the same QR again.
  if (status !== 'success') return { received: true, status: 'ignored' };
  if (currency !== 'BDT') throw new HttpError(422, 'Bangla QR payments are in taka.');
  try {
    const settled = await settleConfirmed(reference, { status: 'paid', amount, providerRef: acquirerRef, method: payerApp }, 'banglaqr');
    return { received: true, status: settled ?? 'pending' };
  } catch (e) {
    const m = e instanceof Error ? e.message : '';
    if (/Unknown payment/.test(m)) throw new HttpError(404, 'Unknown payment.');
    if (/isn.t paid through|reports ৳/.test(m)) throw new HttpError(409, m);
    throw new HttpError(500, 'Couldn’t record the payment. Try again.');
  }
}

/**
 * The reconcile job (modules/jobs): checkout payments still pending a few
 * minutes after they started, asked about again. The IPN or the player's
 * return usually settles a payment within seconds; this catches the ones
 * where neither arrived (the app was closed, the IPN was lost). Only a
 * gateway's "paid" changes anything, through the same settle_payment as
 * every other path, so asking twice is harmless. A payment is never marked
 * failed here: if the player pays later after all, it still has to settle.
 *
 * Each run takes the payments asked about longest ago (checked_at), so
 * abandoned checkouts don't crowd out newer ones, and stops starting new
 * checks once its time is up, to stay inside a serverless time limit.
 * Bangla QRs aren't asked about: their acquirer notifies us.
 */
export const RECONCILE = {
  /** Give the IPN and the return this long first. */
  afterMs: 5 * 60_000,
  /** Checkout sessions are long gone after this; stop asking. */
  withinMs: 3 * 24 * 60 * 60_000,
  batch: 50,
  /** Checks at once, so one slow gateway answer doesn't hold up the rest. */
  parallel: 5,
  budgetMs: 8_000,
} as const;

export type ReconcileResult = { checked: number; settled: number; pending: number; skipped: number; errors: number };

export async function reconcilePending(opts: Partial<typeof RECONCILE> = {}): Promise<ReconcileResult & { error?: string }> {
  const o = { ...RECONCILE, ...opts };
  const db = admin();
  const now = Date.now();
  const picked = await db
    .from('payments')
    .select('merchant_txn_id, provider, gateway_ref')
    .eq('status', 'pending')
    .in('provider', ['sslcommerz', 'bkash'])
    .lt('created_at', new Date(now - o.afterMs).toISOString())
    .gt('created_at', new Date(now - o.withinMs).toISOString())
    .order('checked_at', { ascending: true, nullsFirst: true })
    .order('created_at', { ascending: true })
    .limit(o.batch);
  if (picked.error) throw new Error(picked.error.message);
  const rows = (picked.data ?? []) as { merchant_txn_id: string; provider: Gateway; gateway_ref: string | null }[];
  const out: ReconcileResult & { error?: string } = { checked: 0, settled: 0, pending: 0, skipped: 0, errors: 0 };
  if (!rows.length) return out;
  // Marked first, so a run that overlaps this one picks others.
  const marked = await db.from('payments').update({ checked_at: new Date(now).toISOString() }).in('merchant_txn_id', rows.map((r) => r.merchant_txn_id));
  if (marked.error) throw new Error(marked.error.message);

  const deadline = now + o.budgetMs;
  const queue = [...rows];
  const one = async (p: (typeof rows)[number]) => {
    // A gateway without credentials (test mode) has nobody to ask.
    if (!configured[p.provider]() || (p.provider === 'bkash' && !p.gateway_ref)) {
      out.skipped++;
      return;
    }
    try {
      const v = p.provider === 'sslcommerz' ? await checkSslcommerz(p.merchant_txn_id) : await checkBkash(p.merchant_txn_id, p.gateway_ref!, false);
      out.checked++;
      if (v.status === 'paid') out.settled++;
      else out.pending++;
    } catch (e) {
      out.errors++;
      out.error ??= `${p.provider} ${p.merchant_txn_id}: ${e instanceof Error ? e.message : String(e)}`.slice(0, 300);
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(o.parallel, queue.length) }, async () => {
      for (let p = queue.shift(); p; p = queue.shift()) {
        if (Date.now() > deadline) {
          out.skipped += queue.length + 1;
          queue.length = 0;
          return;
        }
        await one(p);
      }
    }),
  );
  return out;
}

/** Where a checkout's return should bounce to: only LineUp's own destinations. */
export function returnDestination(args: { outcome: string; txn: string; to: string; origin: string }): string {
  const { outcome, txn, to, origin } = args;
  const allowed = /^(lineup|exp|exps):\/\//.test(to) || to.startsWith(`${origin}/`);
  const dest = new URL(allowed ? to : 'lineup://payments/return');
  dest.searchParams.set('status', ['success', 'fail', 'cancel'].includes(outcome) ? outcome : 'fail');
  dest.searchParams.set('merchantTransactionId', txn);
  return dest.toString();
}
