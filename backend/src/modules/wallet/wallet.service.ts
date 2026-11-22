/**
 * Wallet: paying from your LineUp points (৳1 each), starting a points top-up
 * by Bangla QR, and checking where a payment you started has got to. The
 * money moves only in the tested SQL functions (pay_with_wallet,
 * start_payment, settle_payment); this file just calls them as the caller.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { z } from 'zod';
import { assertQrSettles } from '../../lib/banglaqr.js';
import { rows, rpc } from '../../lib/http.js';
import { HttpError } from '../../middleware/error.js';
import type { payBody } from './wallet.schema.js';

const qrSettles = () => {
  try {
    assertQrSettles();
  } catch (e) {
    throw new HttpError(503, (e as Error).message);
  }
};

/** Pays at the server's price (the amount is only taken for a desk payment). */
export async function pay(db: SupabaseClient, p: z.infer<typeof payBody>) {
  await rpc(db, 'pay_with_wallet', { purpose: p.purpose, ref: p.ref, asked: p.amount ?? null });
}

/**
 * A top-up by Bangla QR: recorded as pending at the amount asked, with the
 * reference that goes in the QR. The bank or wallet app pays it, and the
 * acquirer's notification settles it (payments module).
 */
export async function startQrTopUp(db: SupabaseClient, amount: number) {
  qrSettles();
  const r = await rpc<{ payment_id: string; merchant_txn_id: string; amount: number }[]>(db, 'start_payment', {
    purpose: 'topup',
    ref: null,
    method: 'Bangla QR',
    asked: amount,
  });
  const row = Array.isArray(r) ? r[0] : null;
  if (!row) throw new HttpError(400, 'Couldn’t start the top-up.');
  return { id: row.payment_id, txn: row.merchant_txn_id, amount: row.amount };
}

/** pending | paid | failed | refunded. A payment the caller can't see reads as not found. */
export async function status(db: SupabaseClient, payment: string) {
  const found = rows(await db.from('payments').select('status').eq('id', payment).limit(1)) as { status: string }[];
  if (!found[0]) throw new HttpError(404, 'That payment isn’t there.');
  return { status: found[0].status };
}
