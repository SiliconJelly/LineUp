/**
 * Keeps a turf's Google calendar and LineUp in step, for the next two weeks:
 * bookings go out as events, the owner's own events come back as blocks.
 */
import type { SupabaseClient } from '@supabase/supabase-js';

import { deleteEvent, listEvents, putEvent, type CalEvent, type GcalConfig } from './gcal';

type Row = { id: string; night: string; hour: number; minutes: number; kind: string; status: string; label: string; per_side: number | null; cancelled_at: string | null };

/** Dhaka is UTC+6 all year. Hours before 6am belong to the night before. */
const slotStart = (night: string, hour: number) => {
  const [y, m, d] = night.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + (hour < 6 ? 1 : 0), hour - 6));
};
const dayStart = (date: string) => {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, -6));
};
const span = (e: CalEvent) => {
  const s = e.start?.dateTime ? new Date(e.start.dateTime) : e.start?.date ? dayStart(e.start.date) : null;
  const t = e.end?.dateTime ? new Date(e.end.dateTime) : e.end?.date ? dayStart(e.end.date) : null;
  return s && t && t > s ? { s, t } : null;
};

export async function syncTurf(admin: SupabaseClient, c: GcalConfig, turfId: string) {
  const cal = await admin.from('turf_calendars').select('calendar_id').eq('turf_id', turfId).maybeSingle();
  if (cal.error) throw new Error(cal.error.message);
  if (!cal.data) return { pushed: 0, removed: 0, blocks: 0 };
  const calendarId = (cal.data as { calendar_id: string }).calendar_id;
  const from = new Date(Date.now() - 86400_000);
  const to = new Date(Date.now() + 14 * 86400_000);
  const since = new Date(Date.now() - 2 * 86400_000).toISOString().slice(0, 10);

  const [bookings, events] = await Promise.all([
    admin.from('bookings').select('id, night, hour, minutes, kind, status, label, per_side, cancelled_at').eq('turf_id', turfId).gte('night', since),
    listEvents(c, calendarId, from, to),
  ]);
  if (bookings.error) throw new Error(bookings.error.message);
  const rows = (bookings.data ?? []) as Row[];
  const active = rows.filter((b) => !b.cancelled_at && b.status !== 'cancelled');
  const activeIds = new Set(active.map((b) => b.id));

  let pushed = 0;
  for (const b of active) {
    const start = slotStart(b.night, b.hour);
    if (start > to) continue;
    const what = b.kind === 'kickoff' ? 'Kickoff' : b.kind === 'squad' ? 'Squad game' : 'Booking';
    await putEvent(c, calendarId, {
      bookingId: b.id,
      summary: `${what}: ${b.label}${b.status === 'forming' ? ' (filling)' : ''}`,
      description: `${b.per_side ? `${b.per_side}-a-side, ` : ''}${b.minutes} minutes. ${b.status === 'forming' ? 'Players are still paying their shares; LineUp lets the slot go if it doesn’t fill.' : 'Paid in full on LineUp.'}`,
      start,
      end: new Date(start.getTime() + b.minutes * 60_000),
    });
    pushed++;
  }

  let removed = 0;
  const theirs: { id: string; s: Date; t: Date; title: string }[] = [];
  for (const e of events) {
    const mine = e.extendedProperties?.private?.lineup === '1';
    if (mine) {
      const booking = e.extendedProperties?.private?.booking;
      if (!booking || !activeIds.has(booking)) {
        await deleteEvent(c, calendarId, e.id);
        removed++;
      }
    } else if (e.status !== 'cancelled') {
      const sp = span(e);
      if (sp) theirs.push({ id: e.id, s: sp.s, t: sp.t, title: (e.summary || 'Busy').slice(0, 120) });
    }
  }

  // The owner's own events become blocks; ones they deleted stop blocking.
  if (theirs.length) {
    const up = await admin.from('turf_blocks').upsert(
      theirs.map((x) => ({ turf_id: turfId, starts_at: x.s.toISOString(), ends_at: x.t.toISOString(), title: x.title, source: 'calendar', external_id: x.id })),
      { onConflict: 'turf_id,external_id' },
    );
    if (up.error) throw new Error(up.error.message);
  }
  const keep = theirs.map((x) => x.id);
  let gone = admin.from('turf_blocks').delete().eq('turf_id', turfId).eq('source', 'calendar').gte('starts_at', from.toISOString());
  if (keep.length) gone = gone.not('external_id', 'in', `(${keep.map((k) => `"${k}"`).join(',')})`);
  const del = await gone;
  if (del.error) throw new Error(del.error.message);

  await admin.from('turf_calendars').update({ synced_at: new Date().toISOString() }).eq('turf_id', turfId);
  return { pushed, removed, blocks: theirs.length };
}
