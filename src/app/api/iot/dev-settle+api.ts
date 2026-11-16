import { admin } from '@/server/iot';

/**
 * Development only: pretends the bank confirmed a machine payment, so the
 * whole loop can be tried against a real database before an acquirer is
 * connected. Off unless LINEUP_DEV_SETTLE=1, and never in production.
 *
 *   POST /api/iot/dev-settle   { "txn": "<merchant_txn_id>" }
 */
export async function POST(request: Request) {
  if (process.env.LINEUP_DEV_SETTLE !== '1' || process.env.NODE_ENV === 'production') return Response.json({ error: 'Not found.' }, { status: 404 });
  const b = (await request.json().catch(() => ({}))) as { txn?: string };
  if (!b.txn) return Response.json({ error: 'txn is required.' }, { status: 400 });
  const { data: p } = await admin().from('payments').select('amount').eq('merchant_txn_id', b.txn).single();
  if (!p) return Response.json({ error: 'Unknown payment.' }, { status: 404 });
  const { data, error } = await admin().rpc('settle_payment', { txn: b.txn, ok: true, provider_ref: `DEV${Date.now()}`, paid_amount: (p as { amount: number }).amount, paid_method: 'bKash' });
  if (error) return Response.json({ error: error.message }, { status: 400 });
  return Response.json({ status: data });
}
