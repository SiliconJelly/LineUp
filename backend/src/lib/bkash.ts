/**
 * bKash's tokenized checkout, server side (developer.bka.sh, API v2). The
 * player pays in the bKash app (or bKash's page) without going through a
 * multi-wallet gateway.
 *
 *   1. auth/grant-token (username + password headers, app key + secret body)
 *      gives an id_token for an hour and a refresh token for 30 days. bKash
 *      allows only two grants an hour, so the token is kept in the database
 *      (gateway_tokens) and shared by every server instance, and renewed with
 *      auth/refresh-token instead of granted again.
 *   2. payment/create with our id as merchantInvoiceNumber and our callback
 *      URL. The answer has bKashURL, where the player approves the payment.
 *   3. bKash sends the player back to the callback with paymentID and a status.
 *      That isn't trusted: on "success" the server calls payment/execute (once;
 *      bKash refuses a second execute) and, if that times out or was already
 *      done, query/payment. Only "Completed" for our invoice, in taka, settles.
 *
 * Environment (never commit real values):
 *   BKASH_APP_KEY, BKASH_APP_SECRET, BKASH_USERNAME, BKASH_PASSWORD
 *   BKASH_BASE_URL  defaults to the sandbox, https://tokenized.sandbox.bka.sh/v2/tokenized-checkout
 *
 * To confirm in the sandbox: bKash's reference table says Authorization is
 * "Bearer <id_token>", its curl sample sends the bare id_token. We send the
 * bare token, as the sample does (BKASH_AUTH_BEARER=1 switches).
 */
import { env } from '../config/env.js';
import { asServer } from './supabase.js';

export type BkashConfig = typeof env.bkash;

export function bkashConfig(): BkashConfig | null {
  const c = env.bkash;
  return c.appKey && c.appSecret && c.username && c.password ? c : null;
}

/** Every bKash call must answer within 30 seconds (their limit too). */
const TIMEOUT_MS = 30_000;

export class BkashError extends Error {
  constructor(
    message: string,
    readonly code?: string,
  ) {
    super(message);
  }
}

/** bKash's codes for "that payment was already executed". Then we ask for its status instead. */
const ALREADY_EXECUTED = new Set(['2062', '2068', '2117']);

export type Token = { token: string; refreshToken: string | null; expiresAt: number; refreshExpiresAt: number | null };

/** Where the shared token lives. The database in production; memory in tests. */
export type TokenStore = { get(): Promise<Token | null>; set(t: Token): Promise<void> };

export function memoryTokenStore(): TokenStore {
  let t: Token | null = null;
  return { get: async () => t, set: async (v) => void (t = v) };
}

/** gateway_tokens, as the server. Falls back to memory when there's no database key. */
export function databaseTokenStore(): TokenStore {
  const fallback = memoryTokenStore();
  return {
    async get() {
      const admin = asServer();
      if (!admin) return fallback.get();
      const { data } = await admin.from('gateway_tokens').select('token, refresh_token, expires_at, refresh_expires_at').eq('gateway', 'bkash').maybeSingle();
      const r = data as { token: string; refresh_token: string | null; expires_at: string; refresh_expires_at: string | null } | null;
      return r ? { token: r.token, refreshToken: r.refresh_token, expiresAt: Date.parse(r.expires_at), refreshExpiresAt: r.refresh_expires_at ? Date.parse(r.refresh_expires_at) : null } : null;
    },
    async set(t) {
      const admin = asServer();
      if (!admin) return fallback.set(t);
      await admin.from('gateway_tokens').upsert({
        gateway: 'bkash',
        token: t.token,
        refresh_token: t.refreshToken,
        expires_at: new Date(t.expiresAt).toISOString(),
        refresh_expires_at: t.refreshExpiresAt ? new Date(t.refreshExpiresAt).toISOString() : null,
        updated_at: new Date().toISOString(),
      });
    },
  };
}

type Json = Record<string, unknown>;
const s = (v: unknown) => (v === undefined || v === null ? undefined : String(v));

/** bKash reports errors several ways: statusCode other than 0000, errorCode, or externalCode. */
function failure(data: Json): BkashError | null {
  const code = s(data.statusCode) ?? s(data.errorCode) ?? s(data.externalCode);
  if (code && code !== '0000') return new BkashError(s(data.statusMessage) ?? s(data.errorMessage) ?? s(data.errorMessageEn) ?? `bKash error ${code}`, code);
  return null;
}

export type Payment = {
  paymentId?: string;
  trxId?: string;
  transactionStatus?: string;
  amount?: string;
  currency?: string;
  merchantInvoiceNumber?: string;
  merchantInvoice?: string;
  payerAccount?: string;
};

/** The answer we act on, in the same shape as SSLCommerz's (lib/sslcommerz.ts). */
export type BkashStatus = { status: 'paid' | 'pending'; amount: number; providerRef?: string; method?: string; held?: string };

/**
 * Reads an execute or query answer for our payment. "Completed" is the only
 * success; it must be for our invoice (our payment id) and in taka.
 */
export function readPayment(p: Payment, txn: string): BkashStatus {
  if (p.transactionStatus !== 'Completed') return { status: 'pending', amount: 0 };
  const invoice = p.merchantInvoiceNumber ?? p.merchantInvoice;
  const amount = Number(p.amount);
  const base = { amount: Number.isFinite(amount) ? amount : 0, providerRef: p.trxId, method: 'bKash' };
  if (invoice !== txn) return { status: 'pending', ...base, held: 'bKash completed a different invoice' };
  if ((p.currency ?? 'BDT') !== 'BDT') return { status: 'pending', ...base, held: `Paid in ${p.currency}, not taka` };
  return { status: 'paid', ...base };
}

export class Bkash {
  constructor(
    private readonly c: BkashConfig,
    private readonly store: TokenStore = databaseTokenStore(),
    private readonly fetcher: typeof fetch = fetch,
    private readonly now: () => number = Date.now,
  ) {}

  private async post(path: string, body: Json, headers: Record<string, string>): Promise<Json> {
    const res = await this.fetcher(`${this.c.baseUrl}/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const data = (await res.json().catch(() => ({}))) as Json;
    const err = failure(data);
    if (err) throw err;
    if (!res.ok) throw new BkashError(`bKash answered ${res.status}`, String(res.status));
    return data;
  }

  private remember(data: Json, previousRefresh: Token | null): Token {
    const token = s(data.id_token);
    if (!token) throw new BkashError('bKash didn’t return a token');
    const life = Number(data.expires_in ?? 3600) * 1000;
    const refreshToken = s(data.refresh_token) ?? previousRefresh?.refreshToken ?? null;
    const freshRefresh = !!s(data.refresh_token) && s(data.refresh_token) !== previousRefresh?.refreshToken;
    return {
      token,
      refreshToken,
      // Renew 10 minutes early (bKash suggests the 50th–55th minute).
      expiresAt: this.now() + life - 10 * 60_000,
      refreshExpiresAt: freshRefresh || !previousRefresh ? this.now() + 29 * 24 * 3600_000 : previousRefresh.refreshExpiresAt,
    };
  }

  /** A valid id_token: the shared one, renewed with the refresh token, or (rarely) a new grant. */
  async token(): Promise<string> {
    const t = await this.store.get();
    if (t && t.expiresAt > this.now()) return t.token;
    const auth = { username: this.c.username, password: this.c.password };
    let next: Token | null = null;
    if (t?.refreshToken && (t.refreshExpiresAt ?? 0) > this.now()) {
      try {
        next = this.remember(await this.post('auth/refresh-token', { app_key: this.c.appKey, app_secret: this.c.appSecret, refresh_token: t.refreshToken }, auth), t);
      } catch {
        next = null;
      }
    }
    next ??= this.remember(await this.post('auth/grant-token', { app_key: this.c.appKey, app_secret: this.c.appSecret }, auth), null);
    await this.store.set(next);
    return next.token;
  }

  private async authed(path: string, body: Json): Promise<Json> {
    const token = await this.token();
    const authorization = process.env.BKASH_AUTH_BEARER === '1' ? `Bearer ${token}` : token;
    return this.post(path, body, { Authorization: authorization, 'X-App-Key': this.c.appKey });
  }

  /** Opens a payment. Returns bKash's id for it and the page where the player approves it. */
  async create(i: { txn: string; amount: number; payerReference: string; callbackURL: string }): Promise<{ paymentId: string; bkashURL: string }> {
    const d = await this.authed('payment/create', {
      payerReference: i.payerReference.replace(/[<>&]/g, '').slice(0, 255) || 'LineUp',
      callbackURL: i.callbackURL,
      amount: i.amount.toFixed(2),
      currency: 'BDT',
      intent: 'sale',
      merchantInvoiceNumber: i.txn,
    });
    const paymentId = s(d.paymentId) ?? s(d.paymentID);
    const bkashURL = s(d.bKashURL) ?? s(d.bkashURL);
    if (!paymentId || !bkashURL) throw new BkashError('bKash didn’t return a payment page');
    return { paymentId, bkashURL };
  }

  /** Where a payment has got to. Safe to call any number of times. */
  async query(paymentId: string): Promise<Payment> {
    return (await this.authed('query/payment', { paymentId })) as Payment;
  }

  /**
   * Completes a payment the player approved. bKash allows one execute per
   * payment; if it was already executed, or the answer doesn't come in time,
   * we ask for the status instead.
   */
  async executeOrQuery(paymentId: string): Promise<Payment> {
    try {
      return (await this.authed('payment/execute', { paymentId })) as Payment;
    } catch (e) {
      const known = e instanceof BkashError && e.code && ALREADY_EXECUTED.has(e.code);
      const timedOut = e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError');
      if (known || timedOut || !(e instanceof BkashError)) return this.query(paymentId);
      throw e;
    }
  }

  /**
   * Gives back (part of) a completed payment. bKash's advice: if this doesn't
   * answer within 30 seconds, ask refundStatus before trying again, since the
   * refund may have gone through. So a timeout is thrown, never retried here.
   */
  async refund(i: { paymentId: string; trxId: string; amount: number; reason: string; sku: string }): Promise<RefundAnswer> {
    try {
      return readRefund(
        (await this.authed('refund/payment/transaction', {
          paymentId: i.paymentId,
          trxId: i.trxId,
          refundAmount: i.amount.toFixed(2),
          sku: i.sku.replace(/[<>&]/g, '').slice(0, 255) || 'lineup',
          reason: i.reason.replace(/[<>&]/g, '').slice(0, 255) || 'Refund',
        })) as RefundReply,
      );
    } catch (e) {
      // bKash answered with a reason: that's final for this attempt.
      if (e instanceof BkashError && e.code) return { outcome: 'refused', error: e.message, retry: !REFUND_FINAL.has(e.code) };
      throw e;
    }
  }

  /** The refunds bKash has made against a payment, by its paymentId and original trxId. */
  async refundStatus(i: { paymentId: string; trxId: string }): Promise<RefundState> {
    return readRefundStatus((await this.authed('refund/payment/status', { paymentId: i.paymentId, trxId: i.trxId })) as RefundStatusReply);
  }
}

/* ---------- Refunds (developer.bka.sh/docs/refund, /refund-status, /refund-error-codes) ---------- */
//
// API v2, under the same base URL as checkout:
//   refund/payment/transaction  { paymentId, trxId, refundAmount, sku, reason }
//                               → { originalTrxId, refundTrxId, refundTransactionStatus: "Completed", refundAmount, completedTime, ... }
//   refund/payment/status       { paymentId, trxId }
//                               → { originalTrxId, refundTransactions: [{ refundTrxId, refundTransactionStatus, refundAmount, completedTime }] }
// Errors come back as { externalCode, errorMessageEn }. Up to 10 refunds per
// payment within 60 days, and no duplicate within 10 minutes.

/** Refusals that won't change by asking again. The rest (2023 low balance, 2079 token, 2127 not completed) may. */
const REFUND_FINAL = new Set(['2071', '2072', '2073', '2074', '2075', '2076', '2077', '2078', '2080', '2081', '2082', '3045']);

/** The same shapes as SSLCommerz's refund answers (lib/sslcommerz.ts). */
export type RefundAnswer =
  | { outcome: 'sent'; ref?: string }
  | { outcome: 'done'; ref?: string }
  | { outcome: 'refused'; error: string; retry: boolean };
/** none: bKash has no refund for this payment at all. */
export type RefundState = { state: 'done' | 'pending' | 'none'; ref?: string };

type RefundReply = { refundTrxId?: string; refundTrxID?: string; refundTransactionStatus?: string; transactionStatus?: string };
type RefundStatusReply = { refundTransactions?: RefundReply[] } & RefundReply;

export function readRefund(d: RefundReply): RefundAnswer {
  const ref = s(d.refundTrxId) ?? s(d.refundTrxID);
  const status = d.refundTransactionStatus ?? d.transactionStatus;
  if (status === 'Completed') return { outcome: 'done', ref };
  // Accepted but not completed yet: refundStatus will tell.
  return { outcome: 'sent', ref };
}

export function readRefundStatus(d: RefundStatusReply): RefundState {
  const list = d.refundTransactions ?? (s(d.refundTrxId) ?? s(d.refundTrxID) ? [d] : []);
  if (!list.length) return { state: 'none' };
  const done = list.find((r) => (r.refundTransactionStatus ?? r.transactionStatus) === 'Completed');
  if (done) return { state: 'done', ref: s(done.refundTrxId) ?? s(done.refundTrxID) };
  return { state: 'pending', ref: s(list[0].refundTrxId) ?? s(list[0].refundTrxID) };
}
