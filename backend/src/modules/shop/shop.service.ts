/**
 * The turf's shop (part of the vending module): buying at the desk, staff
 * moving an order along, stock on the shelf, and staff claiming a drinks
 * machine for their turf. Prices, points and stock are checked by the SQL
 * functions (buy_at_turf, mark_order, claim_machine), never here. Machine
 * sales themselves go through /api/iot.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { z } from 'zod';
import { done, rpc } from '../../lib/http.js';
import { HttpError } from '../../middleware/error.js';
import type { buyBody, claimMachineBody } from './shop.schema.js';

/** Pays from the buyer's points at the server's prices; → the order and the code the turf checks. */
export async function buy(db: SupabaseClient, b: z.infer<typeof buyBody>) {
  const r = await rpc<{ order_id: string; code: string; total: number }[]>(db, 'buy_at_turf', {
    t: b.turf,
    lines: b.lines.map((l) => ({ item_id: l.item_id, qty: l.qty, size: l.size ?? null })),
    lat: b.lat ?? null,
    lng: b.lng ?? null,
  });
  const row = Array.isArray(r) ? r[0] : null;
  if (!row) throw new HttpError(400, "Couldn't place the order.");
  return { id: row.order_id, code: row.code, total: row.total };
}

export async function markOrder(db: SupabaseClient, order: string, status: string) {
  await rpc(db, 'mark_order', { o: order, next: status });
}

/** Staff only: column grants and RLS allow just the stock to change, on their own turf's items. */
export async function setStock(db: SupabaseClient, item: string, stock: number) {
  const r = await db.from('turf_items').update({ stock }).eq('id', item).select('id');
  done(r);
  if (!r.data?.length) throw new HttpError(403, "You don't have access to that.");
}

export async function claimMachine(db: SupabaseClient, m: z.infer<typeof claimMachineBody>) {
  await rpc(db, 'claim_machine', { m: m.machine, pairing: m.code, t: m.turf, label: m.name ?? null });
}
