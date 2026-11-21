import { fromScheduler, reconcilePayments, runJob } from '@/server/jobs';
import { asServer } from '@/server/supabase';

/** Settles payments EPS never told us about. Call every ten minutes. */
export async function POST(request: Request) {
  if (!fromScheduler(request)) return Response.json({ error: 'Not allowed.' }, { status: 401 });
  const admin = asServer();
  if (!admin) return Response.json({ error: 'SUPABASE_SECRET_KEY isn’t set on this server.' }, { status: 503 });
  const r = await runJob(admin, 'reconcile', () => reconcilePayments(admin));
  return Response.json(r, { status: r.ok ? 200 : 500 });
}
