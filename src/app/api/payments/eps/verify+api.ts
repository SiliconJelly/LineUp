import { demoAllowed, epsConfig, verify } from '@/server/eps';
import { asServer, asUser, serverBackend, settleFromEps } from '@/server/supabase';

/**
 * The source of truth for whether a payment went through: asks EPS, and
 * records the answer in the database so the booking, membership, entry or
 * balance updates even if the app closes.
 */
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const id = params.get('merchantTransactionId');
  if (!id) return Response.json({ error: 'merchantTransactionId is required.' }, { status: 400 });
  const c = epsConfig();

  if (!c) {
    if (!demoAllowed()) return Response.json({ error: 'Payments aren’t set up on this server yet.' }, { status: 503 });
    // Development without EPS: a signed-in test payment of your own is marked paid.
    if (serverBackend() && params.get('test') === '1') {
      const user = asUser(request);
      const own = user ? await user.from('payments').select('id').eq('merchant_txn_id', id).maybeSingle() : null;
      if (!own?.data) return Response.json({ error: 'That isn’t your payment.' }, { status: 403 });
      if (!asServer()) return Response.json({ error: 'Set SUPABASE_SECRET_KEY on the dev server to test payments.' }, { status: 503 });
      try {
        await settleFromEps(id, { status: 'Success', amount: 0, epsTransactionId: `TEST-${id.slice(-6)}`, method: 'bKash' });
      } catch (e) {
        return Response.json({ error: e instanceof Error ? e.message : 'Couldn’t record the test payment.' }, { status: 500 });
      }
      return Response.json({ mode: 'demo', status: 'Success' });
    }
    return Response.json({ mode: 'demo' });
  }

  try {
    const v = await verify(c, id);
    if (serverBackend()) await settleFromEps(id, v);
    return Response.json({ mode: 'eps', ...v });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : 'Couldn’t check the payment.' }, { status: 502 });
  }
}
