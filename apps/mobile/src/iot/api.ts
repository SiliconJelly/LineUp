import { api } from '@/backend/api';
import type { ShopOrder } from '@/data/types';

import type { Command, MachineEvent } from './protocol';

/** The app's calls to the backend's vending API (backend/src/modules/iot), as the signed-in player. */
const call = <T>(path: string, body?: unknown, method: 'GET' | 'POST' = 'POST') => api<T>(path, { method, body });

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
