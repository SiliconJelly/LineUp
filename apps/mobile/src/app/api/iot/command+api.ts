import { admin, cancelFor, commandFor, machineSecret, type NextRow } from '@/server/iot';
import { asUser } from '@/server/supabase';

/**
 * The phone asks what to carry to the machine for one of its orders, for the
 * machine's current nonce (read over Bluetooth):
 *
 *   POST /api/iot/command   Authorization: Bearer <token>
 *   { "order": "...", "nonce": "..." }
 *
 * Unpaid: the signed QR to show. Paid: the signed vend ticket. Cancelled:
 * the signed command to clear the screen. Otherwise nothing.
 */
export async function POST(request: Request) {
  const user = asUser(request);
  if (!user) return Response.json({ error: 'Sign in first.' }, { status: 401 });
  const b = (await request.json().catch(() => ({}))) as { order?: string; nonce?: string };
  if (!b.order || !b.nonce || !/^[a-z0-9]{6,32}$/i.test(b.nonce)) return Response.json({ error: 'order and nonce are required.' }, { status: 400 });
  // Read as the person asking: row level security only shows their own orders (or their turf's).
  const { data: mine } = await user.from('shop_orders').select('id').eq('id', b.order).maybeSingle();
  if (!mine) return Response.json({ error: 'That isn’t your order.' }, { status: 404 });
  const { data: o } = await admin()
    .from('shop_orders')
    .select('id, status, total, code, machine_id, lines, payments(merchant_txn_id), turfs(name)')
    .eq('id', b.order)
    .single();
  const order = o as { id: string; status: string; total: number; code: string; machine_id: string | null; lines: { item_id: string }[]; payments: { merchant_txn_id: string } | null; turfs: { name: string } | null } | null;
  if (!order?.machine_id) return Response.json({ error: 'That isn’t a machine order.' }, { status: 400 });
  const secret = await machineSecret(order.machine_id);
  if (!secret) return Response.json({ error: 'This server has no key for that machine.' }, { status: 503 });
  if (order.status === 'cancelled') return Response.json({ status: order.status, command: await cancelFor(order.machine_id, secret, b.nonce, order.id) });
  const cmd = order.status === 'awaiting_payment' ? 'show' : order.status === 'paid' || order.status === 'dispensing' ? 'vend' : null;
  if (!cmd) return Response.json({ status: order.status, command: null });
  const { data: item } = await admin().from('turf_items').select('name, slot').eq('id', order.lines[0]?.item_id).single();
  const it = item as { name: string; slot: string } | null;
  const row: NextRow = { cmd, order_id: order.id, slot: it?.slot ?? null, amount: order.total, txn: order.payments?.merchant_txn_id ?? null, label: it?.name ?? 'Drink', code: order.code, turf_name: order.turfs?.name ?? '' };
  return Response.json({ status: order.status, command: await commandFor(order.machine_id, secret, b.nonce, row) });
}
