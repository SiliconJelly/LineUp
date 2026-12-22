/**
 * SSLCommerz payment gateway, server side (developer.sslcommerz.com/doc/v4).
 * bKash, Nagad, Rocket, cards and bank apps all pay through its hosted page.
 *
 *   1. POST gwprocess/v4/api.php (form-encoded) with the order and our
 *      success/fail/cancel/IPN URLs. The answer has GatewayPageURL, the
 *      hosted checkout to open.
 *   2. The customer pays there. SSLCommerz sends them back to one of our
 *      return URLs, and separately POSTs an IPN to ours.
 *   3. Neither of those is trusted. We ask SSLCommerz ourselves
 *      (merchantTransIDvalidationAPI.php, by our tran_id) and only a VALID or
 *      VALIDATED transaction for the right amount, in taka, settles anything.
 *      So a forged return or IPN can't credit a payment, and we don't depend
 *      on the IPN's verify_sign, whose hash the docs don't specify.
 *
 * Environment (never commit real values):
 *   SSLCOMMERZ_STORE_ID, SSLCOMMERZ_STORE_PASSWORD
 *   SSLCOMMERZ_SANDBOX  "false" for live payments, anything else uses the sandbox
 *   PUBLIC_URL          where this server is reachable, for the return and IPN URLs
 */
import { env } from '../config/env.js';

export type GatewayConfig = {
  storeId: string;
  storePassword: string;
  sandbox: boolean;
  publicUrl: string;
};

export function gatewayConfig(): GatewayConfig | null {
  const c = env.sslcommerz;
  return c.storeId && c.storePassword ? { ...c, publicUrl: env.publicUrl } : null;
}

/** Test mode is only allowed outside production, so a misconfigured live server fails closed. */
export const demoAllowed = () => env.nodeEnv !== 'production';

const base = (c: GatewayConfig) => (c.sandbox ? 'https://sandbox.sslcommerz.com' : 'https://securepay.sslcommerz.com');

/** SSLCommerz's own limits on one payment, in taka. */
export const LIMITS = { min: 10, max: 500_000 } as const;

export type InitInput = {
  /** Our id for the payment (start_payment's merchant_txn_id): 30 characters at most. */
  tranId: string;
  amount: number;
  productName: string;
  /** booking | membership | entry | desk | topup | vend, for SSLCommerz's records. */
  category: string;
  customer: { name: string; phone: string; email?: string };
  /** Where SSLCommerz sends the customer back, by outcome. */
  returnUrl: (outcome: 'success' | 'fail' | 'cancel') => string;
  ipnUrl: string;
};

/** Opens a checkout session. Returns the hosted page to send the customer to. */
export async function initialize(c: GatewayConfig, i: InitInput, fetcher: typeof fetch = fetch): Promise<{ redirectUrl: string; sessionKey?: string }> {
  const form = new URLSearchParams({
    store_id: c.storeId,
    store_passwd: c.storePassword,
    total_amount: i.amount.toFixed(2),
    currency: 'BDT',
    tran_id: i.tranId,
    success_url: i.returnUrl('success'),
    fail_url: i.returnUrl('fail'),
    cancel_url: i.returnUrl('cancel'),
    ipn_url: i.ipnUrl,
    product_name: i.productName.slice(0, 255),
    product_category: i.category.slice(0, 50),
    product_profile: 'non-physical-goods',
    shipping_method: 'NO',
    num_of_item: '1',
    cus_name: (i.customer.name || 'LineUp player').slice(0, 50),
    cus_email: (i.customer.email || 'player@lineup.app').slice(0, 50),
    cus_phone: (i.customer.phone || '01700000000').slice(0, 20),
    cus_add1: 'Dhaka',
    cus_city: 'Dhaka',
    cus_postcode: '1000',
    cus_country: 'Bangladesh',
    value_a: i.tranId,
  });
  const res = await fetcher(`${base(c)}/gwprocess/v4/api.php`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form.toString(),
  });
  const data = (await res.json().catch(() => ({}))) as { status?: string; GatewayPageURL?: string; sessionkey?: string; failedreason?: string };
  if (!res.ok || data.status !== 'SUCCESS' || !data.GatewayPageURL) {
    throw new Error(data.failedreason || `SSLCommerz couldn't start the payment (${res.status})`);
  }
  return { redirectUrl: data.GatewayPageURL, sessionKey: data.sessionkey };
}

/** One transaction as SSLCommerz's query API returns it. */
type Txn = {
  status?: string;
  tran_id?: string;
  val_id?: string;
  amount?: string;
  currency_amount?: string;
  currency_type?: string;
  currency?: string;
  card_type?: string;
  bank_tran_id?: string;
  risk_level?: string;
};

/** What SSLCommerz says about one of our payments, reduced to what we act on. */
export type GatewayStatus = {
  /** paid: settle it. pending: nothing final yet (or held for review). */
  status: 'paid' | 'pending';
  amount: number;
  /** SSLCommerz's own id for the money movement (bank_tran_id), once paid. */
  providerRef?: string;
  /** The wallet, card or bank used, as SSLCommerz names it (card_type). */
  method?: string;
  /** Set when a paid transaction is held: high risk, or not in taka. */
  held?: string;
};

/**
 * Reads SSLCommerz's answer for a tran_id. A tran_id can carry several
 * attempts (the customer retried in the same session); any VALID or
 * VALIDATED one means the money arrived. Failed attempts are never final
 * here, because a later attempt in the same session can still succeed.
 */
export function readTransactions(data: Txn & { APIConnect?: string; element?: Txn[] }, tranId: string): GatewayStatus {
  if (data.APIConnect && data.APIConnect !== 'DONE') throw new Error(`SSLCommerz refused the status check (${data.APIConnect})`);
  // A list under `element`, or (as the sandbox answered in Dec 2026) the one record itself.
  const list = data.element ?? (data.status ? [data] : []);
  const ok = list.find((t) => (t.status === 'VALID' || t.status === 'VALIDATED') && (t.tran_id ?? tranId) === tranId);
  if (!ok) return { status: 'pending', amount: 0 };
  // Empty strings, not missing fields, when the payment wasn't converted: `||`, not `??`.
  const currency = ok.currency_type || ok.currency || 'BDT';
  const amount = Number(currency === 'BDT' ? ok.currency_amount || ok.amount : ok.amount);
  const base = { amount: Number.isFinite(amount) ? amount : 0, providerRef: ok.bank_tran_id || ok.val_id, method: ok.card_type };
  if (currency !== 'BDT') return { status: 'pending', ...base, held: `Paid in ${currency}, not taka` };
  // SSLCommerz's docs: hold the service when it flags a payment as high risk.
  if (ok.risk_level === '1') return { status: 'pending', ...base, held: 'SSLCommerz flagged it for review' };
  return { status: 'paid', ...base };
}

/** Asks SSLCommerz how one of our payments went. The only source of truth. */
export async function verify(c: GatewayConfig, tranId: string, fetcher: typeof fetch = fetch): Promise<GatewayStatus> {
  const q = new URLSearchParams({ tran_id: tranId, store_id: c.storeId, store_passwd: c.storePassword, format: 'json', v: '1' });
  const res = await fetcher(`${base(c)}/validator/api/merchantTransIDvalidationAPI.php?${q}`);
  if (!res.ok) throw new Error(`SSLCommerz status check failed (${res.status})`);
  return readTransactions((await res.json()) as Txn & { APIConnect?: string; element?: Txn[] }, tranId);
}

/* ---------- Refunds (developer.sslcommerz.com/doc/v4, "Refund API") ---------- */
//
// Both calls are GETs to the same validator endpoint as the status check:
//   initiate  bank_tran_id, refund_trans_id, refund_amount, refund_remarks, refe_id
//             → { APIConnect, bank_tran_id, trans_id, refund_ref_id, status: success | failed | processing, errorReason }
//   status    refund_ref_id
//             → { APIConnect, bank_tran_id, tran_id, refund_ref_id, initiated_on, refunded_on, status: refunded | processing | cancelled, errorReason }
// Live calls only work from a server IP registered with SSLCommerz.

export type RefundInput = {
  /** SSLCommerz's id for the money movement we're returning: the payment's provider_txn_id. */
  bankTranId: string;
  amount: number;
  /** Why, in words (SSLCommerz requires it; 255 characters at most). */
  remarks: string;
  /** Our own reference for reconciliation (refe_id, 50 at most): the refunds row id. */
  refId: string;
  /**
   * Our unique id for this refund (refund_trans_id, 30 at most; required since
   * February 2025). One refund per payment, so "R" + the payment's merchant_txn_id.
   */
  refundTransId: string;
};

/** What a refund request came to. "sent": SSLCommerz took it and is processing it. */
export type RefundAnswer =
  | { outcome: 'sent'; ref?: string }
  | { outcome: 'done'; ref?: string }
  | { outcome: 'refused'; error: string; retry: boolean };

type RefundReply = { APIConnect?: string; status?: string; refund_ref_id?: string; errorReason?: string };

/**
 * Reads SSLCommerz's answer to a refund request. "processing" means one was
 * already started for this transaction, so it counts as sent, never as a
 * reason to send again. A connection that wasn't accepted (bad credentials,
 * inactive store) started nothing, so it can be retried once that's fixed.
 */
export function readRefund(data: RefundReply): RefundAnswer {
  if (data.APIConnect !== 'DONE') {
    return { outcome: 'refused', error: `SSLCommerz refused the refund request (${data.APIConnect ?? 'no answer'})`, retry: data.APIConnect !== 'INVALID_REQUEST' };
  }
  const ref = data.refund_ref_id || undefined;
  if (data.status === 'success' || data.status === 'processing') return { outcome: 'sent', ref };
  return { outcome: 'refused', error: data.errorReason || `SSLCommerz couldn't start the refund (${data.status ?? 'no status'})`, retry: false };
}

/** Sends one refund to SSLCommerz. Throws only when the outcome is unknown (no answer, or not JSON). */
export async function refund(c: GatewayConfig, r: RefundInput, fetcher: typeof fetch = fetch): Promise<RefundAnswer> {
  const q = new URLSearchParams({
    bank_tran_id: r.bankTranId,
    refund_trans_id: r.refundTransId.slice(0, 30),
    refund_amount: r.amount.toFixed(2),
    refund_remarks: r.remarks.slice(0, 255) || 'Refund',
    refe_id: r.refId.slice(0, 50),
    store_id: c.storeId,
    store_passwd: c.storePassword,
    format: 'json',
    v: '1',
  });
  const res = await fetcher(`${base(c)}/validator/api/merchantTransIDvalidationAPI.php?${q}`);
  if (!res.ok) throw new Error(`SSLCommerz refund request failed (${res.status})`);
  return readRefund((await res.json()) as RefundReply);
}

/** Where a refund has got to. "done": the money is back with the payer. */
export type RefundState = { state: 'done' | 'pending' | 'cancelled'; ref?: string; error?: string };

type RefundStatusReply = RefundReply & { refunded_on?: string };

export function readRefundStatus(data: RefundStatusReply): RefundState {
  if (data.APIConnect !== 'DONE') throw new Error(`SSLCommerz refused the refund status check (${data.APIConnect ?? 'no answer'})`);
  const ref = data.refund_ref_id || undefined;
  if (data.status === 'refunded') return { state: 'done', ref };
  if (data.status === 'cancelled') return { state: 'cancelled', ref, error: data.errorReason || 'SSLCommerz cancelled the refund' };
  return { state: 'pending', ref };
}

/** Asks SSLCommerz about a refund it accepted, by the refund_ref_id it gave us. */
export async function refundStatus(c: GatewayConfig, refundRefId: string, fetcher: typeof fetch = fetch): Promise<RefundState> {
  const q = new URLSearchParams({ refund_ref_id: refundRefId, store_id: c.storeId, store_passwd: c.storePassword, format: 'json' });
  const res = await fetcher(`${base(c)}/validator/api/merchantTransIDvalidationAPI.php?${q}`);
  if (!res.ok) throw new Error(`SSLCommerz refund status check failed (${res.status})`);
  return readRefundStatus((await res.json()) as RefundStatusReply);
}
