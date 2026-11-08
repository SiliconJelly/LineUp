import { epsConfig, verify } from '@/server/eps';
import { serverBackend, settleFromEps } from '@/server/supabase';

/**
 * EPS's server-to-server notification (IPN). Give EPS this URL:
 *   https://<your-domain>/api/payments/eps/ipn
 * The body is only a hint about which payment changed: we ask EPS for the
 * real status ourselves, so a forged notification can't mark anything paid.
 */
export async function POST(request: Request) {
  const raw = await request.text();
  let txn: string | null = null;
  try {
    const j = JSON.parse(raw) as Record<string, unknown>;
    txn = String(j.merchantTransactionId ?? j.MerchantTransactionId ?? j.merchant_transaction_id ?? '') || null;
  } catch {
    const f = new URLSearchParams(raw);
    txn = f.get('merchantTransactionId') ?? f.get('MerchantTransactionId');
  }
  if (!txn || !/^\d{10,24}$/.test(txn)) return Response.json({ error: 'merchantTransactionId is required.' }, { status: 400 });

  const c = epsConfig();
  if (!c || !serverBackend()) return Response.json({ error: 'Payments aren’t set up on this server.' }, { status: 503 });
  try {
    const v = await verify(c, txn);
    const status = await settleFromEps(txn, v);
    return Response.json({ received: true, status: status ?? v.status });
  } catch (e) {
    // A 5xx makes EPS retry later.
    return Response.json({ error: e instanceof Error ? e.message : 'Couldn’t record the payment.' }, { status: 500 });
  }
}
