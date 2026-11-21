import { paymentsConfig } from '@/payments/config';

import { accessToken, problem } from './client';

type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE';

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
    res = await fetch(`${paymentsConfig.apiBase}${path}${qs ? `?${qs}` : ''}`, {
      method,
      headers: { ...(hasBody ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: hasBody ? JSON.stringify(opts.body ?? {}) : undefined,
    });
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
export async function uploadPhoto(kind: 'card' | 'nid_front' | 'nid_back' | 'selfie' | 'licence', uri: string) {
  const bucket = kind === 'card' ? 'avatars' : 'kyc';
  const slot = await api<{ path: string; uploadUrl: string; publicUrl: string | null }>('/api/identity/uploads', { body: { bucket, kind } });
  let res: Response;
  try {
    const body = await (await fetch(uri)).arrayBuffer();
    res = await fetch(slot.uploadUrl, { method: 'PUT', headers: { 'Content-Type': 'image/jpeg' }, body });
  } catch (e) {
    throw new Error(problem(e));
  }
  if (!res.ok) throw new Error(`Couldn’t upload your ${kind === 'card' ? 'photo' : kind === 'licence' ? 'licence photo' : 'ID photo'}. Try again.`);
  return slot;
}
