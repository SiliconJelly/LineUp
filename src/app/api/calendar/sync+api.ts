import { syncTurf } from '@/server/calendarSync';
import { gcalConfig } from '@/server/gcal';
import { asServer, asUser } from '@/server/supabase';

/**
 * Syncs Google calendars. Staff sync their own turf: { turfId }. A scheduler
 * syncs every turf every few minutes with `Authorization: Bearer $CRON_SECRET`
 * and no body (e.g. an EAS Hosting cron, a GitHub Action or Supabase pg_net).
 */
export async function POST(request: Request) {
  const c = gcalConfig();
  const admin = asServer();
  if (!c || !admin) return Response.json({ error: 'Google Calendar isn’t set up on this server yet.' }, { status: 503 });
  const auth = request.headers.get('authorization') ?? '';
  const cron = !!process.env.CRON_SECRET && auth === `Bearer ${process.env.CRON_SECRET}`;
  const body = (await request.json().catch(() => null)) as { turfId?: string } | null;

  let turfIds: string[];
  if (cron) {
    const all = await admin.from('turf_calendars').select('turf_id');
    turfIds = ((all.data ?? []) as { turf_id: string }[]).map((r) => r.turf_id);
  } else {
    const user = asUser(request);
    if (!user || !body?.turfId) return Response.json({ error: 'Sign in and say which turf.' }, { status: 401 });
    const staff = await user.from('turf_staff').select('turf_id').eq('turf_id', body.turfId).limit(1);
    if (staff.error || !staff.data?.length) return Response.json({ error: 'Only the turf’s staff can sync its calendar.' }, { status: 403 });
    turfIds = [body.turfId];
  }

  const results: Record<string, unknown> = {};
  for (const id of turfIds) {
    try {
      results[id] = await syncTurf(admin, c, id);
    } catch (e) {
      results[id] = { error: e instanceof Error ? e.message : 'failed' };
    }
  }
  return Response.json({ synced: results });
}
