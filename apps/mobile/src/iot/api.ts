import { accessToken, problem } from '@/backend/client';
import type { ShopOrder } from '@/data/types';
import { paymentsConfig } from '@/payments/config';

import type { Command, MachineEvent } from './protocol';

/** The app's calls to the backend's vending API (backend/src/modules/iot), as the signed-in player. */
async function call<T>(path: string, body?: unknown, method: 'GET' | 'POST' = 'POST'): Promise<T> {
  const token = await accessToken();
  let res: Response;
  try {
    res = await fetch(`${paymentsConfig.apiBase}${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: method === 'GET' ? undefined : JSON.stringify(body ?? {}),
    });
  } catch (e) {
    throw new Error(problem(e));
  }
  const json = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(json.error ?? 'Something went wrong. Try again.');
  return json;
}

export type Started = { order: string; txn: string | null; amount: number; slot: string; code: string; status: ShopOrder['status']; qr: string | null; command: Command | null };

export const startVend = (b: { machine: string; item: string; method: string; nonce?: string }) => call<Started>('/api/iot/vend', b);

export const commandFor = (order: string, nonce: string) => call<{ status: ShopOrder['status']; command: Command | null }>('/api/iot/command', { order, nonce });

export const relay = (events: MachineEvent[]) => call<{ recorded: unknown[] }>('/api/iot/relay', { events });

/** Where an order has got to, as the server sees it. */
export async function orderStatus(order: string): Promise<ShopOrder['status'] | null> {
  const r = await call<{ status: ShopOrder['status'] }>(`/api/iot/orders/${encodeURIComponent(order)}`, undefined, 'GET');
  return r.status ?? null;
}

/** Releases the can held for an unpaid order. */
export async function cancelVend(order: string) {
  await call<{ status: 'cancelled' }>(`/api/iot/orders/${encodeURIComponent(order)}/cancel`);
}
