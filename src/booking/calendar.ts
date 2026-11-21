/**
 * The owner's side of Google Calendar. The server does the Google work
 * (src/server/gcal.ts); offline, the demo engine plays it out.
 */
import { accessToken, backendEnabled, problem } from '@/backend/client';
import { paymentsConfig } from '@/payments/config';

import { useBook } from './useBook';

type Result = { ok: true } | { error: string };

async function post(path: string, body: unknown) {
  const token = await accessToken();
  const res = await fetch(`${paymentsConfig.apiBase}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as { error?: string; calendarId?: string };
  if (!res.ok) throw new Error(data.error ?? `The server said ${res.status}`);
  return data;
}

export async function connectCalendar(turfId: string, email: string): Promise<Result> {
  if (!backendEnabled) {
    useBook.getState().connectCalendar(turfId, email);
    return { ok: true };
  }
  try {
    const r = await post('/api/calendar/connect', { turfId, email });
    useBook.setState((s) => ({ calendars: { ...s.calendars, [turfId]: { turfId, shareWith: email, calendarId: r.calendarId ?? '', syncedAt: Date.now() } } }));
    return { ok: true };
  } catch (e) {
    return { error: problem(e) };
  }
}

export async function syncCalendar(turfId: string): Promise<Result> {
  if (!backendEnabled) {
    useBook.getState().syncCalendar(turfId);
    return { ok: true };
  }
  try {
    await post('/api/calendar/sync', { turfId });
    useBook.setState((s) => (s.calendars[turfId] ? { calendars: { ...s.calendars, [turfId]: { ...s.calendars[turfId], syncedAt: Date.now() } } } : s));
    return { ok: true };
  } catch (e) {
    return { error: problem(e) };
  }
}
