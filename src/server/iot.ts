/**
 * The server's side of the LineUp Vend Protocol (src/iot/protocol.ts). Server
 * only: machine keys never leave it. Used by the routes in src/app/api/iot/.
 */
import { canonical, eventSignedBy, sameHex, sign, webHmac, type Command, type MachineEvent, type PollReply } from '@/iot/protocol';
import { encodeBanglaQR } from '@/payments/banglaqr';

import { asServer } from './supabase';

export const hmac = webHmac;

/** A machine's clock may drift this far (it syncs over NTP when it's online). */
const SKEW_S = 300;

export function admin() {
  const a = asServer();
  if (!a) throw new Error('SUPABASE_SECRET_KEY isn’t set on this server, so machines can’t be served.');
  return a;
}

export async function machineSecret(id: string): Promise<string | null> {
  const { data } = await admin().from('machine_keys').select('secret').eq('machine_id', id).maybeSingle();
  return (data as { secret: string } | null)?.secret ?? null;
}

/**
 * Checks a machine's request: its id, the time, and an HMAC over both and the
 * raw body with its own key. Returns the machine and key, or a reply to send.
 */
export async function authMachine(request: Request, body: string): Promise<{ id: string; secret: string } | Response> {
  const id = request.headers.get('x-lineup-machine') ?? '';
  const ts = Number(request.headers.get('x-lineup-ts'));
  const sig = request.headers.get('x-lineup-sig') ?? '';
  if (!/^vm-[a-z0-9-]{2,24}$/.test(id) || !Number.isFinite(ts)) return Response.json({ error: 'Missing machine headers.' }, { status: 400 });
  if (Math.abs(Date.now() / 1000 - ts) > SKEW_S) return Response.json({ error: 'The machine’s clock is off. Sync it over NTP.', now: Math.floor(Date.now() / 1000) }, { status: 401 });
  const secret = await machineSecret(id);
  if (!secret || !sameHex(await hmac(secret, canonical.poll(id, ts, body)), sig)) return Response.json({ error: 'Bad signature.' }, { status: 401 });
  return { id, secret };
}

/**
 * The Bangla QR for one vend: the exact amount, and the payment's reference
 * so the acquirer's notification can be matched to it. When an acquirer
 * issues dynamic QRs through its own API, call that here instead; the
 * reference matching stays the same.
 */
export function vendQr(v: { txn: string; amount: number; turfName: string }) {
  return encodeBanglaQR({
    merchantName: `LineUp ${v.turfName}`,
    account: process.env.BANGLA_QR_MERCHANT_ACCOUNT || 'LINEUP-VEND',
    amount: v.amount,
    reference: v.txn,
    mcc: '5814',
  });
}

export type NextRow = { cmd: 'show' | 'vend' | 'idle'; order_id: string | null; slot: string | null; amount: number | null; txn: string | null; label: string | null; code: string | null; turf_name: string | null };

/** Turns what machine_next() says into a signed command for this machine and nonce. */
export async function commandFor(machine: string, secret: string, nonce: string, row: NextRow | undefined): Promise<PollReply> {
  if (!row || row.cmd === 'idle' || !row.order_id || !row.slot) return { t: 'idle' };
  if (row.cmd === 'vend') return sign.vend(hmac, secret, machine, { order: row.order_id, slot: row.slot, nonce });
  const qr = vendQr({ txn: row.txn ?? '', amount: row.amount ?? 0, turfName: row.turf_name ?? '' });
  return sign.show(hmac, secret, machine, { order: row.order_id, qr, amount: row.amount ?? 0, label: row.label ?? 'Drink', slot: row.slot, nonce });
}

export function cancelFor(machine: string, secret: string, nonce: string, order: string): Promise<Command> {
  return sign.cancel(hmac, secret, machine, { order, nonce });
}

/** Records events a machine signed, whether it sent them itself or a phone carried them. */
export async function recordEvents(machine: string, secret: string, events: MachineEvent[]) {
  const out: { seq: number; status: string | null; error?: string }[] = [];
  for (const e of events.slice(0, 20)) {
    if (e.m !== machine || !(await eventSignedBy(hmac, secret, e))) {
      out.push({ seq: e.seq, status: null, error: 'Bad signature' });
      continue;
    }
    const { data, error } = await admin().rpc('machine_report', { m: machine, o: e.order ?? null, event: e.t, note: e.note ?? null });
    out.push({ seq: e.seq, status: (data as string | null) ?? null, error: error?.message });
  }
  return out;
}
