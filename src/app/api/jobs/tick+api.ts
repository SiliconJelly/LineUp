import { fromScheduler } from '@/server/jobs';
import { asServer } from '@/server/supabase';

/**
 * The database's scheduled jobs: expiring holds, matching solo players,
 * confirming overdue results, expiring reschedule credit. pg_cron runs them
 * where it's available; calling this every minute too means they never
 * depend on one scheduler. Each job records itself in job_runs.
 */
export async function POST(request: Request) {
  if (!fromScheduler(request)) return Response.json({ error: 'Not allowed.' }, { status: 401 });
  const admin = asServer();
  if (!admin) return Response.json({ error: 'SUPABASE_SECRET_KEY isn’t set on this server.' }, { status: 503 });
  const { data, error } = await admin.rpc('run_jobs');
  if (error) return Response.json({ error: error.message }, { status: 500 });
  return Response.json({ ran: data });
}
