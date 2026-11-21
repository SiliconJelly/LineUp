/**
 * Background work for the API routes in src/app/api/jobs. A scheduler (EAS
 * Hosting cron, a GitHub Action, Supabase pg_net, anything that can POST)
 * calls them every few minutes with `Authorization: Bearer $CRON_SECRET`.
 *
 *   /api/jobs/tick        the database's own jobs: holds, solo matching, results, credit expiry
 *   /api/jobs/refunds     sends refunds the database has queued
 *   /api/jobs/reconcile   asks EPS about payments still pending, and settles them
 *
 * Every run is recorded in job_runs, so staff can see when one stops.
 */
import type { SupabaseClient } from '@supabase/supabase-js';

import { epsConfig, verify, type EpsConfig } from './eps';
import { settleFromEps } from './supabase';

/** True when the request carries the scheduler's secret. Fails closed when it isn't set. */
export function fromScheduler(request: Request) {
  const secret = process.env.CRON_SECRET;
  return !!secret && request.headers.get('authorization') === `Bearer ${secret}`;
}

async function record(admin: SupabaseClient, job: string, ok: boolean, detail: unknown) {
  await admin.rpc('record_job', { job, success: ok, info: typeof detail === 'string' ? detail : JSON.stringify(detail) });
}

/** Runs a job and records how it went, whatever happens. */
export async function runJob<T>(admin: SupabaseClient, job: string, work: () => Promise<T>): Promise<{ ok: true; result: T } | { ok: false; error: string }> {
  try {
    const result = await work();
    await record(admin, job, true, result);
    return { ok: true, result };
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    await record(admin, job, false, error).catch(() => {});
    return { ok: false, error };
  }
}

/* ---------- Refunds ---------- */

type Claimed = { refund_id: string; payment_id: string; amount: number; merchant_txn_id: string | null; provider_txn_id: string | null; paid_amount: number; method: string };

/**
 * How a refund reaches the player. EPS's published API (Node SDK, Nov 2026)
 * has no refund call: its policy says merchants ask for refunds "via API or
 * through the designated mail". Until EPS gives LineUp the refund endpoint,
 * this returns null and refunds wait as 'manual' for staff to send from the
 * EPS merchant panel, then mark sent with `mark_refund_sent`.
 *
 * When EPS shares it: implement it here, returning EPS's refund reference.
 */
const sendEpsRefund: ((c: EpsConfig, r: Claimed) => Promise<string>) | null = null;

export async function processRefunds(admin: SupabaseClient, batch = 20) {
  const { data, error } = await admin.rpc('claim_refunds', { n: batch });
  if (error) throw new Error(error.message);
  const claimed = (data ?? []) as Claimed[];
  const c = epsConfig();
  const tally = { sent: 0, manual: 0, retry: 0 };
  for (const r of claimed) {
    if (!sendEpsRefund || !c) {
      await admin.rpc('refund_result', { r: r.refund_id, outcome: 'manual', err: 'Send from the EPS merchant panel, then mark it sent' });
      tally.manual++;
      continue;
    }
    try {
      const ref = await sendEpsRefund(c, r);
      await admin.rpc('refund_result', { r: r.refund_id, outcome: 'sent', ref });
      tally.sent++;
    } catch (e) {
      await admin.rpc('refund_result', { r: r.refund_id, outcome: 'error', err: e instanceof Error ? e.message : String(e) });
      tally.retry++;
    }
  }
  return { claimed: claimed.length, ...tally };
}

/* ---------- Payments still pending ---------- */

const MINUTE = 60_000;

/**
 * Asks EPS about every gateway payment pending for more than 15 minutes (the
 * player closed the app, or EPS's notification never came). Final answers
 * settle it, which books the share or gives reserved credit back. Anything
 * still pending after a day is called failed unless EPS says it was paid.
 */
export async function reconcilePayments(admin: SupabaseClient, limit = 100) {
  const c = epsConfig();
  if (!c) return { skipped: 'EPS isn’t set up on this server' };
  const before = new Date(Date.now() - 15 * MINUTE).toISOString();
  const { data, error } = await admin
    .from('payments')
    .select('merchant_txn_id, created_at')
    .eq('status', 'pending')
    .eq('provider', 'eps')
    .lt('created_at', before)
    .order('created_at')
    .limit(limit);
  if (error) throw new Error(error.message);
  const tally = { checked: 0, settled: 0, abandoned: 0, errors: 0 };
  for (const p of (data ?? []) as { merchant_txn_id: string; created_at: string }[]) {
    tally.checked++;
    try {
      const v = await verify(c, p.merchant_txn_id);
      if (await settleFromEps(p.merchant_txn_id, v)) {
        tally.settled++;
      } else if (Date.now() - Date.parse(p.created_at) > 24 * 60 * MINUTE) {
        // EPS still says pending a day later: nobody is paying any more.
        await settleFromEps(p.merchant_txn_id, { ...v, status: 'Failed' });
        tally.abandoned++;
      }
    } catch {
      tally.errors++;
    }
  }
  return tally;
}
