import { accessToken, db, problem } from '@/backend/client';
import type { ShopOrder } from '@/data/types';
import { paymentsConfig } from '@/payments/config';

import type { Command, MachineEvent } from './protocol';

/** The app's calls to the IoT routes in src/app/api/iot/, as the signed-in player. */
async function call<T>(path: string, body: unknown): Promise<T> {
  const token = await accessToken();
  let res: Response;
  try {
    res = await fetch(`${paymentsConfig.apiBase}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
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

/** Where an order has got to, straight from the database. */
export async function orderStatus(order: string): Promise<ShopOrder['status'] | null> {
  const { data } = await db().from('shop_orders').select('status').eq('id', order).maybeSingle();
  return ((data as { status: ShopOrder['status'] } | null)?.status ?? null) as ShopOrder['status'] | null;
}

export async function cancelVend(order: string) {
  const { error } = await db().rpc('cancel_vend', { o: order });
  if (error) throw new Error(error.message);
}
