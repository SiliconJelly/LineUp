/**
 * Cash back: sends the refunds the SQL queued (refund_share() in migration
 * 012, a `refunds` row per gateway payment) to the gateway that took the
 * money, and follows each one until the gateway says the money is back.
 * Points-paid shares never come here: they go straight back to the ledger.
 *
 *   1. claim_refunds(n) hands over queued rows (and failed ones due a retry),
 *      already moved to "sending", so two runs never send the same refund.
 *      Each is sent exactly once.
 *        accepted          → refund_sent(id, ref)   (bKash often answers "Completed" at once → refund_done)
 *        refused           → refund_failed(id, why, retry)
 *        no answer / timeout → left "sending": it may have gone through, so it
 *                            is never sent again blind. Step 2 finds out.
 *   2. refunds_to_check(n): "sent" rows, and "sending" ones older than ten
 *      minutes, are asked about. SSLCommerz is asked by the refund_ref_id it
 *      gave us (a "sending" row without one can't be asked about, so it goes
 *      to staff); bKash by the payment's paymentId and trxId (none there for a
 *      "sending" row: it never arrived, so it's queued to send again).
 *
 * Bangla QR refunds (via "manual") are never claimed: staff send them by hand
 * and mark them done with mark_refund_done(). A gateway without credentials on
 * a development server is "refunded" in test mode, as its checkout is paid.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { Bkash, BkashError, bkashConfig } from '../../lib/bkash.js';
import { demoAllowed, gatewayConfig, refund as sslRefund, refundStatus as sslRefundStatus } from '../../lib/sslcommerz.js';
import { asServer } from '../../lib/supabase.js';
import { HttpError } from '../../middleware/error.js';

/** A refunds row joined with the payment it returns, as claim_refunds / refunds_to_check give it. */
export type RefundRow = {
  id: string;
  payment_id: string;
  share_id: string | null;
  amount: number;
  via: 'sslcommerz' | 'bkash' | 'manual';
  attempts: number;
  provider: string;
  /** SSLCommerz's bank_tran_id, or bKash's trxID: the money movement being returned. */
  provider_txn_id: string | null;
  /** The refund's own gateway id (refunds.gateway_ref): SSLCommerz's refund_ref_id, or bKash's refundTrxId, once there is one. */
  gateway_ref: string | null;
  /**
   * The original payment's gateway id (payments.gateway_ref): bKash's paymentID.
   * The SQL doesn't return it; sendRefunds looks it up for bKash rows.
   */
  payment_gateway_ref?: string | null;
  merchant_txn_id: string;
  reason?: string | null;
  /** refunds_to_check only: sending | sent. */
  status?: string;
};

/** What sending one refund came to. Thrown errors mean the outcome is unknown. */
export type Sent = { outcome: 'sent'; ref?: string } | { outcome: 'done'; ref?: string } | { outcome: 'refused'; error: string; retry: boolean };
/** What a gateway says about a refund it was sent. */
export type Checked = { state: 'done' | 'pending' | 'none' | 'cancelled'; ref?: string; error?: string };

/** One gateway's two refund calls, so tests can stand in for the real ones. */
export type RefundGateway = {
  send(r: RefundRow): Promise<Sent>;
  check(r: RefundRow): Promise<Checked>;
};
export type RefundGateways = { sslcommerz: RefundGateway | null; bkash: RefundGateway | null };

type Db = Pick<SupabaseClient, 'rpc'> & Partial<Pick<SupabaseClient, 'from'>>;

export type RefundsOptions = { batch: number; parallel: number; budgetMs: number };

export const REFUNDS: RefundsOptions = {
  batch: 25,
  /** Gateway calls at once. */
  parallel: 4,
  /** Stop starting new calls after this, to stay inside a serverless time limit. */
  budgetMs: 8_000,
};

export type RefundsResult = {
  /** Accepted by a gateway, waiting for it to finish. */
  sent: number;
  /** The money is back with the payer. */
  done: number;
  /** Refused (retried later, or left for staff). */
  failed: number;
  /** Bangla QR refunds waiting for staff to send by hand. */
  manual: number;
  /** Status checks made. */
  checked: number;
  /** Calls whose outcome is unknown, or that couldn't be recorded. Asked about again next run. */
  errors: number;
  firstError?: string;
};

const remarks = (r: RefundRow) =>
  ({
    deadline: "The game didn't fill in time",
    declined: "The turf couldn't take the booking",
    cancelled: 'The booker cancelled the game',
    left: 'You left the game before it was confirmed',
    replaced: 'Someone took your seat',
    filled: 'The game filled before your payment arrived',
    late: 'Your payment arrived after your seat was released',
  })[r.reason ?? ''] ?? 'LineUp refund';

/** The real gateways, for the ones this server has credentials for. */
export function liveGateways(): RefundGateways {
  const ssl = gatewayConfig();
  const bk = bkashConfig();
  return {
    sslcommerz: ssl
      ? {
          async send(r) {
            if (!r.provider_txn_id) return { outcome: 'refused', error: 'The payment has no SSLCommerz bank_tran_id to refund', retry: false };
            return sslRefund(ssl, { bankTranId: r.provider_txn_id, amount: r.amount, remarks: remarks(r), refId: r.id, refundTransId: `R${r.merchant_txn_id}` });
          },
          async check(r) {
            if (!r.gateway_ref) return { state: 'none' };
            return sslRefundStatus(ssl, r.gateway_ref);
          },
        }
      : null,
    bkash: bk
      ? (() => {
          const client = new Bkash(bk);
          const ids = (r: RefundRow) => ({ paymentId: r.payment_gateway_ref ?? '', trxId: r.provider_txn_id ?? '' });
          return {
            async send(r) {
              const { paymentId, trxId } = ids(r);
              if (!paymentId || !trxId) return { outcome: 'refused', error: 'The payment has no bKash paymentID and trxID to refund', retry: false };
              return client.refund({ paymentId, trxId, amount: r.amount, reason: remarks(r), sku: 'lineup-share' });
            },
            async check(r) {
              const { paymentId, trxId } = ids(r);
              if (!paymentId || !trxId) return { state: 'none' };
              try {
                return await client.refundStatus({ paymentId, trxId });
              } catch (e) {
                // A refusal to say isn't "there's no refund": never send again on that.
                if (e instanceof BkashError) throw new Error(`bKash refund status: ${e.message}`);
                throw e;
              }
            },
          } satisfies RefundGateway;
        })()
      : null,
  };
}

function admin(): SupabaseClient {
  const a = asServer();
  if (!a) throw new HttpError(503, 'Set SUPABASE_SECRET_KEY on this server to send refunds.');
  return a;
}

/** Who refund_done records as having finished it. */
const BY = 'refunds job';

const testRef = (r: RefundRow) => `TEST-REFUND-${r.merchant_txn_id.slice(-6)}`;
const label = (via: string) => (via === 'bkash' ? 'bKash' : 'SSLCommerz');

/** Sends what's queued, then follows up what was sent. Safe to run twice at once. */
export async function sendRefunds(
  opts: Partial<RefundsOptions> = {},
  deps: { db?: Db; gateways?: RefundGateways; demo?: boolean; now?: () => number } = {},
): Promise<RefundsResult> {
  const o = { ...REFUNDS, ...opts };
  const db = deps.db ?? admin();
  const gateways = deps.gateways ?? liveGateways();
  const demo = deps.demo ?? demoAllowed();
  const now = deps.now ?? Date.now;
  const deadline = now() + o.budgetMs;
  const out: RefundsResult = { sent: 0, done: 0, failed: 0, manual: 0, checked: 0, errors: 0 };
  const oops = (r: RefundRow, e: unknown) => {
    out.errors++;
    out.firstError ??= `${r.via} ${r.id}: ${e instanceof Error ? e.message : String(e)}`.slice(0, 300);
  };
  const call = async (fn: string, args: Record<string, unknown>) => {
    const { error } = await db.rpc(fn, args);
    if (error) throw new Error(`${fn}: ${error.message}`);
  };
  const list = async (fn: string): Promise<RefundRow[]> => {
    const { data, error } = await db.rpc(fn, { n: o.batch });
    if (error) throw new Error(`${fn}: ${error.message}`);
    const rows = (data ?? []) as RefundRow[];
    // bKash refunds by the original payment's paymentID, which lives on the payment (payments.gateway_ref).
    const need = rows.filter((r) => r.via === 'bkash' && !r.payment_gateway_ref).map((r) => r.payment_id);
    if (need.length && db.from) {
      const p = await db.from('payments').select('id, gateway_ref').in('id', need);
      if (p.error) throw new Error(`payments: ${p.error.message}`);
      const byId = new Map(((p.data ?? []) as { id: string; gateway_ref: string | null }[]).map((x) => [x.id, x.gateway_ref]));
      for (const r of rows) if (r.via === 'bkash' && !r.payment_gateway_ref) r.payment_gateway_ref = byId.get(r.payment_id) ?? null;
    }
    return rows;
  };

  /** Runs `one` over rows, a few at a time, until the time is up. Returns the rows it didn't reach. */
  const each = async (rows: RefundRow[], one: (r: RefundRow) => Promise<void>) => {
    const queue = [...rows];
    const left: RefundRow[] = [];
    await Promise.all(
      Array.from({ length: Math.min(o.parallel, queue.length) }, async () => {
        for (let r = queue.shift(); r; r = queue.shift()) {
          if (now() > deadline) {
            left.push(r, ...queue.splice(0));
            return;
          }
          await one(r);
        }
      }),
    );
    return left;
  };

  // 1. Send what's queued. Claimed rows are "sending": each goes to its gateway once.
  const claimed = await list('claim_refunds');
  const unsent = await each(claimed, async (r) => {
    const g = r.via === 'manual' ? null : gateways[r.via];
    try {
      if (!g) {
        if (r.via !== 'manual' && demo) {
          await call('refund_done', { refund: r.id, ref: testRef(r), by: BY });
          out.done++;
        } else {
          // Nothing was sent, so it's safe to queue again once the keys are set.
          await call('refund_failed', { refund: r.id, error: `${label(r.via)} isn't set up on this server`, retry: true });
          out.failed++;
        }
        return;
      }
      let answer: Sent;
      try {
        answer = await g.send(r);
      } catch (e) {
        // No answer, or not one we could read: it may have gone through. Left "sending" for step 2.
        oops(r, e);
        return;
      }
      if (answer.outcome === 'done') {
        await call('refund_done', { refund: r.id, ref: answer.ref ?? null, by: BY });
        out.done++;
      } else if (answer.outcome === 'sent') {
        await call('refund_sent', { refund: r.id, ref: answer.ref ?? null });
        out.sent++;
      } else {
        await call('refund_failed', { refund: r.id, error: answer.error.slice(0, 500), retry: answer.retry });
        out.failed++;
      }
    } catch (e) {
      oops(r, e);
    }
  });

  // Claimed but not reached in time: nothing went to the gateway, so they go back in the queue.
  for (const r of unsent) {
    try {
      await call('refund_failed', { refund: r.id, error: 'Not sent yet: the run ran out of time', retry: true });
    } catch (e) {
      oops(r, e);
    }
  }

  // 2. Follow up: sent ones, and sends whose answer never came.
  const open = now() > deadline ? [] : await list('refunds_to_check');
  await each(open, async (r) => {
    const g = r.via === 'manual' ? null : gateways[r.via];
    try {
      if (!g) {
        if (r.via !== 'manual' && demo) {
          await call('refund_done', { refund: r.id, ref: testRef(r), by: BY });
          out.done++;
        }
        return;
      }
      if (r.via === 'sslcommerz' && !r.gateway_ref) {
        // SSLCommerz is asked by its refund_ref_id; without one there's no way to ask, and sending again could pay twice.
        await call('refund_failed', { refund: r.id, error: 'Outcome unknown: check the SSLCommerz panel', retry: false });
        out.failed++;
        return;
      }
      const v = await g.check(r);
      out.checked++;
      if (v.state === 'done') {
        await call('refund_done', { refund: r.id, ref: v.ref ?? r.gateway_ref, by: BY });
        out.done++;
      } else if (v.state === 'cancelled') {
        await call('refund_failed', { refund: r.id, error: v.error ?? `${label(r.via)} cancelled the refund`, retry: false });
        out.failed++;
      } else if (v.state === 'none' && r.status === 'sending' && r.via === 'bkash') {
        // bKash never got it: safe to send again.
        await call('refund_failed', { refund: r.id, error: 'bKash has no refund for it; it will be sent again', retry: true });
        out.failed++;
      }
    } catch (e) {
      oops(r, e);
    }
  });

  // Bangla QR refunds waiting on staff, so the job's status shows them.
  if (db.from) {
    const m = await db.from('refunds').select('id', { count: 'exact', head: true }).eq('via', 'manual').in('status', ['queued', 'failed']);
    if (!m.error) out.manual = m.count ?? 0;
  }
  return out;
}
