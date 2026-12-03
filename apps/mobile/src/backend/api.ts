import { paymentsConfig } from '@/payments/config';

import { accessToken, problem } from './client';

type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE';

/**
 * fetch, but it gives up after `ms`: on a mobile connection that's dropped
 * without saying so, a request can otherwise hang for minutes.
 */
async function fetchWithin(url: string, init: RequestInit, ms: number): Promise<Response> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } finally {
    clearTimeout(t);
  }
}

/** Decodes a file:// or data: URI into raw bytes for upload. */
async function photoBytes(uri: string): Promise<ArrayBuffer> {
  if (uri.startsWith('data:')) {
    const raw = atob(uri.split(',')[1]);
    const buf = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) buf[i] = raw.charCodeAt(i);
    return buf.buffer;
  }
  return (await fetch(uri)).arrayBuffer();
}

/**
 * Calls the backend API (backend/src) at EXPO_PUBLIC_API_BASE, as the
 * signed-in person when there is one. This is how live mode reads and writes
 * the app's data: the backend runs it as you, so the database's own rules
 * decide what you can see and do. Throws the server's own message, which is
 * written for people, or a plain one when the network fails.
 */
export async function api<T = { ok: true }>(
  path: string,
  opts: { method?: Method; body?: unknown; query?: Record<string, string | number | null | undefined>; token?: string | null } = {},
): Promise<T> {
  const method = opts.method ?? 'POST';
  const token = opts.token === undefined ? await accessToken() : opts.token;
  const qs = opts.query
    ? Object.entries(opts.query)
        .filter(([, v]) => v !== null && v !== undefined && v !== '')
        .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
        .join('&')
    : '';
  const hasBody = method !== 'GET' && method !== 'DELETE';
  let res: Response;
  try {
    res = await fetchWithin(
      `${paymentsConfig.apiBase}${path}${qs ? `?${qs}` : ''}`,
      {
        method,
        headers: { ...(hasBody ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: hasBody ? JSON.stringify(opts.body ?? {}) : undefined,
      },
      20_000,
    );
  } catch (e) {
    throw new Error(problem(e));
  }
  const json = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(json.error ?? (res.status >= 500 ? 'The server had a problem. Try again in a minute.' : 'Something went wrong. Try again.'));
  return json;
}

/** A path segment, escaped: ids made on the phone can hold characters a URL can't. */
export const seg = (id: string) => encodeURIComponent(id);

/**
 * Uploads a photo the backend has made room for (POST /api/identity/uploads):
 * the bytes go straight to storage at a one-time URL, in your own folder.
 */
export async function uploadPhoto(kind: 'card' | 'turf' | 'nid_front' | 'nid_back' | 'selfie' | 'licence', uri: string) {
  const bucket = kind === 'card' || kind === 'turf' ? 'avatars' : 'kyc';
  const slot = await api<{ path: string; uploadUrl: string; publicUrl: string | null }>('/api/identity/uploads', { body: { bucket, kind } });
  let res: Response;
  try {
    const body = await photoBytes(uri);
    res = await fetchWithin(slot.uploadUrl, { method: 'PUT', headers: { 'Content-Type': 'image/jpeg' }, body }, 60_000);
  } catch (e) {
    throw new Error(problem(e));
  }
  if (!res.ok) throw new Error(`Couldn’t upload your ${kind === 'card' ? 'photo' : kind === 'licence' ? 'licence photo' : 'ID photo'}. Try again.`);
  return slot;
}
