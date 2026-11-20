import { admin, commandFor, machineSecret, type NextRow } from '@/server/iot';
import { asUser } from '@/server/supabase';

type StartRow = { order_id: string; payment_id: string | null; merchant_txn_id: string | null; amount: number; slot: string; code: string; status: string };

/**
 * A player starts buying a drink:
 *
 *   POST /api/iot/vend   Authorization: Bearer <their Supabase token>
 *   { "machine": "vm-kala", "item": "f-kala-d0", "method": "bKash", "nonce": "..." }
 *
 * The database prices it and holds the can (start_vend). For a wallet app,
 * the reply carries the QR and, when the phone is connected to the machine
 * over Bluetooth and sent its nonce, the signed command that puts the QR on
 * the machine's screen. Paid with points, it carries the signed vend ticket.
 * Without a nonce the machine gets the same command on its next poll.
 */
export async function POST(request: Request) {
  const user = asUser(request);
  if (!user) return Response.json({ error: 'Sign in first.' }, { status: 401 });
  let b: { machine?: string; item?: string; method?: string; nonce?: string };
  try {
    b = await request.json();
  } catch {
    return Response.json({ error: 'Body must be JSON.' }, { status: 400 });
  }
  if (!b.machine || !b.item) return Response.json({ error: 'machine and item are required.' }, { status: 400 });
  const { data, error } = await user.rpc('start_vend', { m: b.machine, item: b.item, method: b.method ?? 'bKash' });
  if (error) return Response.json({ error: error.message }, { status: 400 });
  const row = (data as StartRow[])[0];
  if (!row) return Response.json({ error: 'Couldn’t start that.' }, { status: 500 });

  let command = null;
  let qr: string | null = null;
  try {
    const secret = await machineSecret(b.machine);
    const { data: turf } = await admin().from('vending_machines').select('turfs(name)').eq('id', b.machine).single();
    const turfName = (turf as { turfs?: { name?: string } } | null)?.turfs?.name ?? '';
    const next: NextRow = {
      cmd: row.status === 'paid' ? 'vend' : 'show',
      order_id: row.order_id,
      slot: row.slot,
      amount: row.amount,
      txn: row.merchant_txn_id,
      label: null,
      code: row.code,
      turf_name: turfName,
    };
    const { data: item } = await admin().from('turf_items').select('name').eq('id', b.item).single();
    next.label = (item as { name: string } | null)?.name ?? 'Drink';
    if (secret && b.nonce) command = await commandFor(b.machine, secret, b.nonce, next);
    if (row.status !== 'paid' && secret) qr = ((await commandFor(b.machine, secret, 'x', next)) as { qr?: string }).qr ?? null;
  } catch {
    // No server key: the machine still gets everything on its next poll.
  }
  return Response.json({ order: row.order_id, payment: row.payment_id, txn: row.merchant_txn_id, amount: row.amount, slot: row.slot, code: row.code, status: row.status, qr, command });
}
