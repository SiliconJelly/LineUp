import { paymentsConfig } from '@/payments/config';

import { accessToken, problem } from './client';

/**
 * Calls the backend API (backend/src) at EXPO_PUBLIC_API_BASE, as the
 * signed-in person when there is one. Throws the server's own message, which
 * is written for people, or a plain one when the network fails.
 */
export async function api<T>(path: string, opts: { method?: 'GET' | 'POST'; body?: unknown; token?: string | null } = {}): Promise<T> {
  const method = opts.method ?? 'POST';
  const token = opts.token === undefined ? await accessToken() : opts.token;
  let res: Response;
  try {
    res = await fetch(`${paymentsConfig.apiBase}${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: method === 'GET' ? undefined : JSON.stringify(opts.body ?? {}),
    });
  } catch (e) {
    throw new Error(problem(e));
  }
  const json = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(json.error ?? (res.status >= 500 ? 'The server had a problem. Try again in a minute.' : 'Something went wrong. Try again.'));
  return json;
}
