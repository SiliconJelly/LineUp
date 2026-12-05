/**
 * Scheduled jobs. Each one is a few calls into the module that owns the
 * work (the SQL functions in migration 011, or the payments service for
 * reconcile); this file only runs them and records each run in `jobs`, so
 * the last run, its result and any error can be seen (GET /api/jobs).
 *
 * Every job is safe to run twice at once or twice in a row: the SQL locks
 * the rows it changes, and settling a payment is idempotent.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { onGameSoon, onSeatsAsked } from '../../lib/push-events.js';
import { asServer } from '../../lib/supabase.js';
import { HttpError } from '../../middleware/error.js';
import { reconcilePending } from '../payments/payments.service.js';
import { sendRefunds } from '../payments/refunds.service.js';
import { JOBS, type JobName } from './jobs.schema.js';

type Result = Record<string, number | string>;

function admin(): SupabaseClient {
  const a = asServer();
  if (!a) throw new HttpError(503, 'Set SUPABASE_SECRET_KEY on this server to run jobs.');
  return a;
}

async function count(db: SupabaseClient, fn: string): Promise<number> {
  const { data, error } = await db.rpc(fn);
  if (error) throw new Error(`${fn}: ${error.message}`);
  return Number(data ?? 0);
}

const work: Record<JobName, (db: SupabaseClient) => Promise<Result>> = {
  tick: async (db) => {
    const expiredVends = await count(db, 'expire_all_vends');
    const confirmedResults = await count(db, 'confirm_overdue_results');
    const releasedHolds = await count(db, 'release_shared_holds');
    const expiredSeats = await count(db, 'expire_seats');
    // After expiry, so a seat that just lapsed has room for a saved search.
    const asked = await db.rpc('fire_auto_joins');
    if (asked.error) throw new Error(`fire_auto_joins: ${asked.error.message}`);
    onSeatsAsked(asked.data as string[]);
    const autoJoined = (asked.data as string[] | null)?.length ?? 0;
    const settledSlots = await count(db, 'settle_shared_slots');
    const judgedNoShows = await count(db, 'detect_no_shows');
    const rewardedGames = await count(db, 'award_turnout_points');
    const payoutsDue = await count(db, 'refresh_payouts');
    // Push: games kicking off in the next hour that haven't been notified.
    await notifyGamesSoon(db);
    return { expiredVends, confirmedResults, releasedHolds, expiredSeats, autoJoined, settledSlots, judgedNoShows, rewardedGames, payoutsDue };
  },
  refunds: async (db) => {
    const refundedVends = await count(db, 'refund_stuck_vends');
    const { firstError, ...r } = await sendRefunds();
    // One gateway answer failing isn't the job failing; the next run follows up.
    return { refundedVends, ...r, ...(firstError ? { firstError } : {}) };
  },
  payouts: async (db) => {
    const { data, error } = await db.rpc('due_payouts');
    if (error) throw new Error(`due_payouts: ${error.message}`);
    const due = (data ?? []) as { amount: number }[];
    // Daily, so earned points older than 12 months expire here too.
    const expiredWallets = await count(db, 'expire_points');
    return { due: due.length, taka: due.reduce((n, p) => n + p.amount, 0), expiredWallets };
  },
  reconcile: async () => {
    const { error, ...r } = await reconcilePending();
    // Some gateway answers failing isn't the job failing; the next run asks again.
    return error ? { ...r, firstError: error } : r;
  },
};

export type Run = { job: JobName; ok: true; result: Result; ms: number };

/** Runs one job now and records the run. Throws a 500 with the reason if it fails. */
export async function runJob(job: JobName): Promise<Run> {
  const db = admin();
  const started = new Date();
  let result: Result;
  try {
    result = await work[job](db);
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    await db.rpc('record_job', { job, started: started.toISOString(), result: null, error: message });
    throw new HttpError(500, `The ${job} job failed: ${message}`);
  }
  const recorded = await db.rpc('record_job', { job, started: started.toISOString(), result, error: null });
  if (recorded.error) throw new HttpError(500, `The ${job} job ran but couldn't be recorded: ${recorded.error.message}`);
  return { job, ok: true, result, ms: Date.now() - started.getTime() };
}

export type JobStatus = {
  name: JobName;
  everyMinutes: number;
  lastStartedAt: string | null;
  lastOkAt: string | null;
  lastError: string | null;
  lastResult: Result | null;
  runs: number;
  failures: number;
  /** No good run in three of its intervals: the scheduler may have stopped, or the job keeps failing. */
  late: boolean;
};

type JobRow = {
  name: string;
  last_started_at: string | null;
  last_ok_at: string | null;
  last_error: string | null;
  last_result: Result | null;
  runs: number;
  failures: number;
};

/** Push "game in 1 hour" to rosters of confirmed bookings kicking off soon. */
async function notifyGamesSoon(db: SupabaseClient): Promise<void> {
  const now = new Date();
  const soon = new Date(now.getTime() + 65 * 60_000);
  const justNow = new Date(now.getTime() + 55 * 60_000);
  const { data } = await db
    .from('bookings')
    .select('id, roster_ids, night, hour')
    .eq('shared', true)
    .eq('paid', true)
    .gte('hour', justNow.getHours())
    .lte('hour', soon.getHours());
  if (!data?.length) return;
  for (const b of data) {
    const roster = b.roster_ids as string[] | null;
    if (roster?.length) onGameSoon(b.id, roster);
  }
}

/** Every job's last run, including jobs that have never run. */
export async function jobStatus(now = Date.now()): Promise<JobStatus[]> {
  const { data, error } = await admin().from('jobs').select('name, last_started_at, last_ok_at, last_error, last_result, runs, failures');
  if (error) throw new HttpError(500, `Couldn't read the jobs' last runs: ${error.message}`);
  const byName = new Map(((data ?? []) as JobRow[]).map((r) => [r.name, r]));
  return (Object.keys(JOBS) as JobName[]).map((name) => {
    const r = byName.get(name);
    const everyMinutes = JOBS[name].everyMinutes;
    const okAt = r?.last_ok_at ? Date.parse(r.last_ok_at) : null;
    return {
      name,
      everyMinutes,
      lastStartedAt: r?.last_started_at ?? null,
      lastOkAt: r?.last_ok_at ?? null,
      lastError: r?.last_error ?? null,
      lastResult: r?.last_result ?? null,
      runs: r?.runs ?? 0,
      failures: r?.failures ?? 0,
      late: okAt === null || now - okAt > 3 * everyMinutes * 60_000,
    };
  });
}
