/**
 * The server's signing side of the LineUp Vend Protocol (lib/iot/protocol.ts).
 * Pure: no database, no env beyond the QR's merchant account, so test:iot can
 * drive it against a machine that follows the firmware's rules. Machine keys
 * are passed in; they never leave the server.
 */
import { encodeBanglaQR } from '../../lib/banglaqr.js';
import { env } from '../../config/env.js';
import { sign, webHmac, type Command, type PollReply } from '../../lib/iot/protocol.js';

export const hmac = webHmac;

/**
 * The Bangla QR for one vend: the exact amount, and the payment's reference
 * so the acquirer's notification can be matched to it. When an acquirer
 * issues dynamic QRs through its own API, call that here instead; the
 * reference matching stays the same.
 */
export function vendQr(v: { txn: string; amount: number; turfName: string }): string {
  return encodeBanglaQR({
    merchantName: `LineUp ${v.turfName}`,
    account: env.banglaQr.vendAccount,
    amount: v.amount,
    reference: v.txn,
    mcc: '5814',
  });
}

/** One row of machine_next(): what this machine should do now. */
export type NextRow = {
  cmd: 'show' | 'vend' | 'idle';
  order_id: string | null;
  slot: string | null;
  amount: number | null;
  txn: string | null;
  label: string | null;
  code: string | null;
  turf_name: string | null;
};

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
