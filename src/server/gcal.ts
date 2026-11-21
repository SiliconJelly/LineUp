/**
 * Google Calendar, server side. LineUp owns one calendar per turf through a
 * Google Cloud service account and shares it with the owner's Google account,
 * so owners need no Google sign-in and LineUp needs no Google app review.
 *
 *   LineUp → Google: every squad game and Kickoff (filling or booked) is an event.
 *   Google → LineUp: any other event the owner adds blocks that time (turf_blocks).
 *
 * Environment (server only, never EXPO_PUBLIC_):
 *   GOOGLE_SERVICE_ACCOUNT_EMAIL   the service account's email
 *   GOOGLE_SERVICE_ACCOUNT_KEY     its private key, PEM ("-----BEGIN PRIVATE KEY-----…"), \n escaped is fine
 *   CRON_SECRET                    lets a scheduler call /api/calendar/sync for every turf
 * Turn on the Google Calendar API in the service account's Cloud project.
 */

const API = 'https://www.googleapis.com/calendar/v3';
const TZ = 'Asia/Dhaka';

export type GcalConfig = { email: string; key: string };

export function gcalConfig(): GcalConfig | null {
  const email = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL ?? '';
  const key = (process.env.GOOGLE_SERVICE_ACCOUNT_KEY ?? '').replace(/\\n/g, '\n');
  return email && key.includes('PRIVATE KEY') ? { email, key } : null;
}

const b64url = (b: ArrayBuffer | Uint8Array | string) => {
  const bytes = typeof b === 'string' ? new TextEncoder().encode(b) : new Uint8Array(b);
  let s = '';
  for (const x of bytes) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

let cached: { token: string; until: number } | null = null;

/** An access token for the service account (JWT bearer grant, RS256). */
async function token(c: GcalConfig) {
  if (cached && Date.now() < cached.until) return cached.token;
  const pem = c.key.replace(/-----(BEGIN|END) PRIVATE KEY-----/g, '').replace(/\s+/g, '');
  const der = Uint8Array.from(atob(pem), (ch) => ch.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const now = Math.floor(Date.now() / 1000);
  const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = b64url(JSON.stringify({ iss: c.email, scope: 'https://www.googleapis.com/auth/calendar', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 }));
  const sig = b64url(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(`${head}.${claim}`)));
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${head}.${claim}.${sig}` }),
  });
  const data = (await res.json()) as { access_token?: string; expires_in?: number; error_description?: string };
  if (!res.ok || !data.access_token) throw new Error(data.error_description ?? `Google sign-in failed (${res.status})`);
  cached = { token: data.access_token, until: Date.now() + ((data.expires_in ?? 3600) - 120) * 1000 };
  return data.access_token;
}

async function call<T>(c: GcalConfig, method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { Authorization: `Bearer ${await token(c)}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 204) return undefined as T;
  const data = (await res.json().catch(() => ({}))) as T & { error?: { message?: string } };
  if (!res.ok) throw Object.assign(new Error(data.error?.message ?? `Google Calendar said ${res.status}`), { status: res.status });
  return data;
}

/** Makes the turf's calendar and gives the owner's Google account edit access. */
export async function createTurfCalendar(c: GcalConfig, turfName: string, shareWith: string) {
  const cal = await call<{ id: string }>(c, 'POST', '/calendars', { summary: `LineUp · ${turfName}`, description: 'Bookings from LineUp. Add an event here to block that time from being booked.', timeZone: TZ });
  await call(c, 'POST', `/calendars/${encodeURIComponent(cal.id)}/acl?sendNotifications=true`, { role: 'writer', scope: { type: 'user', value: shareWith } });
  return cal.id;
}

export type CalEvent = {
  id: string;
  summary?: string;
  status?: string;
  start?: { dateTime?: string; date?: string };
  end?: { dateTime?: string; date?: string };
  extendedProperties?: { private?: Record<string, string> };
};

/** Google event ids allow a–v and 0–9: a booking's uuid without dashes fits. */
export const eventIdFor = (bookingId: string) => `lu${bookingId.toLowerCase().replace(/[^a-v0-9]/g, '')}`;

export async function listEvents(c: GcalConfig, calendarId: string, from: Date, to: Date) {
  const out: CalEvent[] = [];
  let page: string | undefined;
  do {
    const q = new URLSearchParams({ timeMin: from.toISOString(), timeMax: to.toISOString(), singleEvents: 'true', showDeleted: 'false', maxResults: '250', ...(page ? { pageToken: page } : {}) });
    const r = await call<{ items?: CalEvent[]; nextPageToken?: string }>(c, 'GET', `/calendars/${encodeURIComponent(calendarId)}/events?${q}`);
    out.push(...(r.items ?? []));
    page = r.nextPageToken;
  } while (page);
  return out;
}

export async function putEvent(c: GcalConfig, calendarId: string, e: { bookingId: string; summary: string; description: string; start: Date; end: Date }) {
  const id = eventIdFor(e.bookingId);
  const body = {
    id,
    summary: e.summary,
    description: e.description,
    start: { dateTime: e.start.toISOString(), timeZone: TZ },
    end: { dateTime: e.end.toISOString(), timeZone: TZ },
    extendedProperties: { private: { lineup: '1', booking: e.bookingId } },
  };
  try {
    await call(c, 'PUT', `/calendars/${encodeURIComponent(calendarId)}/events/${id}`, body);
  } catch (err) {
    if ((err as { status?: number }).status !== 404) throw err;
    await call(c, 'POST', `/calendars/${encodeURIComponent(calendarId)}/events`, body);
  }
}

export async function deleteEvent(c: GcalConfig, calendarId: string, eventId: string) {
  try {
    await call(c, 'DELETE', `/calendars/${encodeURIComponent(calendarId)}/events/${eventId}`);
  } catch (err) {
    if (![404, 410].includes((err as { status?: number }).status ?? 0)) throw err;
  }
}
