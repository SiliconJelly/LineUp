/**
 * Vending business logic. Ported from the app's Expo Router IoT routes
 * (apps/mobile/src/app/api/iot). The database decides everything that matters:
 * start_vend prices the drink and holds the can, machine_next says what a
 * machine should do now, machine_report records what it did, cancel_vend
 * releases a hold. This service signs commands with the machine's key and
 * checks the machine's own signatures. Keys never leave the server.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { env, isProd } from '../../config/env.js';
import { assertQrSettles } from '../../lib/banglaqr.js';
import { canonical, eventSignedBy, sameHex, type Command, type MachineEvent, type PollReply } from '../../lib/iot/protocol.js';
import { asServer } from '../../lib/supabase.js';
import { HttpError } from '../../middleware/error.js';
import { cancelFor, commandFor, hmac, type NextRow } from './iot.commands.js';
import { machineEvent, type PollBody, type VendBody } from './iot.schema.js';

/** A machine's clock may drift this far (it syncs over NTP when it's online). */
const SKEW_S = 300;
/** Events recorded per request; the rest wait for the next poll. */
const MAX_EVENTS = 20;

export type OrderStatus = 'awaiting_payment' | 'paid' | 'dispensing' | 'done' | 'failed' | 'cancelled' | string;

function admin(): SupabaseClient {
  const a = asServer();
  if (!a) throw new HttpError(503, "SUPABASE_SECRET_KEY isn't set on this server, so machines can't be served.");
  return a;
}

const now = () => Math.floor(Date.now() / 1000);

export async function machineSecret(id: string): Promise<string | null> {
  const { data } = await admin().from('machine_keys').select('secret').eq('machine_id', id).maybeSingle();
  return (data as { secret: string } | null)?.secret ?? null;
}

/**
 * Checks a machine's request: its id, the time, and an HMAC over both and the
 * raw body with its own key. Returns the machine and its key, or throws.
 */
export async function authMachine(
  h: { id: string; ts: number; sig: string; body: string },
  lookup: (id: string) => Promise<string | null> = machineSecret,
): Promise<{ id: string; secret: string }> {
  if (!/^vm-[a-z0-9-]{2,24}$/.test(h.id) || !Number.isFinite(h.ts)) throw new HttpError(400, 'Missing machine headers.');
  if (Math.abs(now() - h.ts) > SKEW_S) throw new HttpError(401, "The machine's clock is off. Sync it over NTP.", { now: now() });
  const secret = await lookup(h.id);
  if (!secret || !sameHex(await hmac(secret, canonical.poll(h.id, h.ts, h.body)), h.sig)) throw new HttpError(401, 'Bad signature.');
  return { id: h.id, secret };
}

export type Recorded = { seq: number; status: string | null; error?: string };

/** Records events a machine signed, whether it sent them itself or a phone carried them. */
export async function recordEvents(machine: string, secret: string, events: unknown[]): Promise<Recorded[]> {
  const out: Recorded[] = [];
  for (const raw of events.slice(0, MAX_EVENTS)) {
    const parsed = machineEvent.safeParse(raw);
    const seq = parsed.success ? parsed.data.seq : Number((raw as { seq?: unknown } | null)?.seq ?? -1);
    if (!parsed.success) {
      out.push({ seq, status: null, error: 'Not an event' });
      continue;
    }
    const e = parsed.data as MachineEvent;
    if (e.m !== machine || !(await eventSignedBy(hmac, secret, e))) {
      out.push({ seq, status: null, error: 'Bad signature' });
      continue;
    }
    const { data, error } = await admin().rpc('machine_report', { m: machine, o: e.order ?? null, event: e.t, note: e.note ?? null });
    out.push({ seq, status: (data as string | null) ?? null, error: error?.message });
  }
  return out;
}

/**
 * A machine checks in: records what it did since last time, and gets back the
 * one thing to do now, signed with its key and bound to its current nonce.
 */
export async function poll(machine: { id: string; secret: string }, msg: PollBody): Promise<PollReply & { recorded: Recorded[]; now: number }> {
  const recorded = msg.events?.length ? await recordEvents(machine.id, machine.secret, msg.events) : [];
  const { data, error } = await admin().rpc('machine_next', { m: machine.id, fw: msg.fw ?? null });
  if (error) throw new HttpError(500, error.message);
  const reply = await commandFor(machine.id, machine.secret, msg.nonce, (data as NextRow[])[0]);
  return { ...reply, recorded, now: now() };
}

type StartRow = { order_id: string; payment_id: string | null; merchant_txn_id: string | null; amount: number; slot: string; code: string; status: string };

export type Started = {
  order: string;
  payment: string | null;
  txn: string | null;
  amount: number;
  slot: string;
  code: string;
  status: string;
  qr: string | null;
  command: PollReply | null;
};

/**
 * A player starts buying a drink. The database prices it and holds the can
 * (start_vend, as the player). For a wallet app the reply carries the QR and,
 * when the phone sent the machine's nonce over Bluetooth, the signed command
 * that puts it on the machine's screen. Paid with points, it carries the
 * signed vend ticket. Without a nonce the machine gets it on its next poll.
 */
export async function startVend(db: SupabaseClient, b: VendBody): Promise<Started> {
  // Paid from a wallet app, the machine shows a Bangla QR: only if something can settle it.
  if ((b.method ?? 'bKash') !== 'LineUp wallet') {
    try {
      assertQrSettles();
    } catch (e) {
      throw new HttpError(503, (e as Error).message);
    }
  }
  const { data, error } = await db.rpc('start_vend', { m: b.machine, item: b.item, method: b.method ?? 'bKash' });
  if (error) throw new HttpError(400, error.message);
  const row = (data as StartRow[] | null)?.[0];
  if (!row) throw new HttpError(500, "Couldn't start that.");

  let command: PollReply | null = null;
  let qr: string | null = null;
  try {
    const secret = await machineSecret(b.machine);
    const { data: turf } = await admin().from('vending_machines').select('turfs(name)').eq('id', b.machine).single();
    const { data: item } = await admin().from('turf_items').select('name').eq('id', b.item).single();
    const next: NextRow = {
      cmd: row.status === 'paid' ? 'vend' : 'show',
      order_id: row.order_id,
      slot: row.slot,
      amount: row.amount,
      txn: row.merchant_txn_id,
      label: (item as { name: string } | null)?.name ?? 'Drink',
      code: row.code,
      turf_name: (turf as { turfs?: { name?: string } } | null)?.turfs?.name ?? '',
    };
    if (secret && b.nonce) command = await commandFor(b.machine, secret, b.nonce, next);
    if (row.status !== 'paid' && secret) qr = ((await commandFor(b.machine, secret, 'x', next)) as { qr?: string }).qr ?? null;
  } catch {
    // No server key: the machine still gets everything on its next poll.
  }
  return { order: row.order_id, payment: row.payment_id, txn: row.merchant_txn_id, amount: row.amount, slot: row.slot, code: row.code, status: row.status, qr, command };
}

type OrderRow = {
  id: string;
  status: string;
  total: number;
  code: string;
  machine_id: string | null;
  lines: { item_id: string }[];
  payments: { merchant_txn_id: string } | null;
  turfs: { name: string } | null;
};

/**
 * What the phone should carry to the machine for one of its orders, for the
 * machine's current nonce (read over Bluetooth). Unpaid: the signed QR to
 * show. Paid: the signed vend ticket. Cancelled: the signed command that
 * clears the screen. Otherwise nothing.
 */
export async function commandForOrder(db: SupabaseClient, orderId: string, nonce: string): Promise<{ status: string; command: Command | PollReply | null }> {
  // Read as the person asking first: RLS only shows their own orders (or their turf's).
  const { data: mine } = await db.from('shop_orders').select('id').eq('id', orderId).maybeSingle();
  if (!mine) throw new HttpError(404, "That isn't your order.");
  const { data: o } = await admin()
    .from('shop_orders')
    .select('id, status, total, code, machine_id, lines, payments(merchant_txn_id), turfs(name)')
    .eq('id', orderId)
    .single();
  const order = o as OrderRow | null;
  if (!order?.machine_id) throw new HttpError(400, "That isn't a machine order.");
  const secret = await machineSecret(order.machine_id);
  if (!secret) throw new HttpError(503, 'This server has no key for that machine.');
  if (order.status === 'cancelled') return { status: order.status, command: await cancelFor(order.machine_id, secret, nonce, order.id) };
  const cmd = order.status === 'awaiting_payment' ? 'show' : order.status === 'paid' || order.status === 'dispensing' ? 'vend' : null;
  if (!cmd) return { status: order.status, command: null };
  const { data: item } = await admin().from('turf_items').select('name, slot').eq('id', order.lines[0]?.item_id).single();
  const it = item as { name: string; slot: string } | null;
  const row: NextRow = {
    cmd,
    order_id: order.id,
    slot: it?.slot ?? null,
    amount: order.total,
    txn: order.payments?.merchant_txn_id ?? null,
    label: it?.name ?? 'Drink',
    code: order.code,
    turf_name: order.turfs?.name ?? '',
  };
  return { status: order.status, command: await commandFor(order.machine_id, secret, nonce, row) };
}

/**
 * Events a machine sent to a phone over Bluetooth, carried to the server. The
 * phone can carry them but not forge them: each is checked against the
 * machine's own key before it counts.
 */
export async function relay(events: unknown[]): Promise<{ recorded: Recorded[] }> {
  const machines = new Set(events.map((e) => (e && typeof e === 'object' ? (e as { m?: unknown }).m : undefined)));
  const machine = [...machines][0];
  if (machines.size !== 1 || typeof machine !== 'string' || !machine) throw new HttpError(400, 'events from one machine are required.');
  const secret = await machineSecret(machine);
  if (!secret) throw new HttpError(404, 'Unknown machine.');
  return { recorded: await recordEvents(machine, secret, events) };
}

/** Where an order has got to, as the person asking sees it (RLS: their own, or their turf's). */
export async function orderStatus(db: SupabaseClient, orderId: string): Promise<{ status: OrderStatus }> {
  const { data, error } = await db.from('shop_orders').select('status').eq('id', orderId).maybeSingle();
  if (error) throw new HttpError(400, error.message);
  if (!data) throw new HttpError(404, "That isn't your order.");
  return { status: (data as { status: OrderStatus }).status };
}

/** Releases the can held for an unpaid order. cancel_vend checks it's the caller's own. */
export async function cancelVend(db: SupabaseClient, orderId: string): Promise<{ status: 'cancelled' }> {
  const { error } = await db.rpc('cancel_vend', { o: orderId });
  if (error) throw new HttpError(400, error.message);
  return { status: 'cancelled' };
}

/** Is the development settle switch on? Never in production. */
export const devSettleEnabled = () => env.devSettle && !isProd();

/**
 * Development only: pretends the bank confirmed a machine payment, so the
 * whole loop can be tried against a real database before an acquirer is
 * connected. The money moves inside settle_payment(), as for a real payment.
 */
export async function devSettle(txn: string): Promise<{ status: string }> {
  if (!devSettleEnabled()) throw new HttpError(404, 'Not found.');
  const { data: p } = await admin().from('payments').select('amount').eq('merchant_txn_id', txn).maybeSingle();
  if (!p) throw new HttpError(404, 'Unknown payment.');
  const { data, error } = await admin().rpc('settle_payment', {
    txn,
    ok: true,
    provider_ref: `DEV${Date.now()}`,
    paid_amount: (p as { amount: number }).amount,
    paid_method: 'bKash',
  });
  if (error) throw new HttpError(400, error.message);
  return { status: data as string };
}
