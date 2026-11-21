import { fromScheduler, processRefunds, runJob } from '@/server/jobs';
import { asServer } from '@/server/supabase';

/** Sends queued refunds. Call every five minutes. */
export async function POST(request: Request) {
  if (!fromScheduler(request)) return Response.json({ error: 'Not allowed.' }, { status: 401 });
  const admin = asServer();
  if (!admin) return Response.json({ error: 'SUPABASE_SECRET_KEY isn’t set on this server.' }, { status: 503 });
  const r = await runJob(admin, 'refunds', () => processRefunds(admin));
  return Response.json(r, { status: r.ok ? 200 : 500 });
}
