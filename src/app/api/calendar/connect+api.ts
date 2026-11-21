import { syncTurf } from '@/server/calendarSync';
import { createTurfCalendar, gcalConfig } from '@/server/gcal';
import { asServer, asUser } from '@/server/supabase';

/**
 * An owner connects Google Calendar: LineUp makes the turf's calendar, shares
 * it with their Google account and fills it with the next two weeks.
 * Body: { turfId, email }
 */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { turfId?: string; email?: string } | null;
  const email = body?.email?.trim() ?? '';
  if (!body?.turfId || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return Response.json({ error: 'Send the turf and a Google email.' }, { status: 400 });
  const user = asUser(request);
  if (!user) return Response.json({ error: 'Sign in first.' }, { status: 401 });
  const staff = await user.from('turf_staff').select('turf_id').eq('turf_id', body.turfId).limit(1);
  if (staff.error || !staff.data?.length) return Response.json({ error: 'Only the turf’s staff can connect its calendar.' }, { status: 403 });

  const c = gcalConfig();
  const admin = asServer();
  if (!c || !admin) return Response.json({ error: 'Google Calendar isn’t set up on this server yet.' }, { status: 503 });
  try {
    const turf = await admin.from('turfs').select('name').eq('id', body.turfId).single();
    if (turf.error) throw new Error(turf.error.message);
    const existing = await admin.from('turf_calendars').select('calendar_id').eq('turf_id', body.turfId).maybeSingle();
    const calendarId = (existing.data as { calendar_id: string } | null)?.calendar_id ?? (await createTurfCalendar(c, (turf.data as { name: string }).name, email));
    const saved = await admin.from('turf_calendars').upsert({ turf_id: body.turfId, calendar_id: calendarId, share_with: email });
    if (saved.error) throw new Error(saved.error.message);
    const result = await syncTurf(admin, c, body.turfId);
    return Response.json({ calendarId, ...result });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : 'Google Calendar didn’t answer.' }, { status: 502 });
  }
}
