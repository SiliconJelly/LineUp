import { demoAllowed, epsConfig, initialize, newTransactionId } from '@/server/eps';
import { asUser, serverBackend } from '@/server/supabase';

type Body = {
  amount: number;
  purpose: string;
  orderId: string;
  customer?: { name?: string; phone?: string };
  /** Where the app wants to land afterwards: its own deep link or, on the web, its own page. */
  returnTo?: string;
  /** What's being paid for. With a database, the price comes from it, never from the app. */
  order?: { purpose: 'booking' | 'membership' | 'entry' | 'desk' | 'topup'; ref?: string };
};

/** Starts a payment: records it at the server's price, then opens EPS's checkout for it. */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as Body | null;
  if (!body) return Response.json({ error: 'Send the payment as JSON.' }, { status: 400 });

  let amount = Math.round(body.amount);
  let merchantTransactionId = newTransactionId();
  let productName = String(body.purpose ?? 'LineUp').slice(0, 60);

  if (serverBackend()) {
    const user = asUser(request);
    if (!user) return Response.json({ error: 'Sign in to pay.' }, { status: 401 });
    if (!body.order) return Response.json({ error: 'Say what the payment is for.' }, { status: 400 });
    const { data, error } = await user.rpc('start_payment', {
      purpose: body.order.purpose,
      ref: body.order.ref ?? null,
      asked: Number.isFinite(body.amount) ? Math.round(body.amount) : null,
    });
    if (error) return Response.json({ error: error.message }, { status: 400 });
    const row = (data as { merchant_txn_id: string; amount: number; description: string }[])[0];
    amount = row.amount;
    merchantTransactionId = row.merchant_txn_id;
    productName = row.description.slice(0, 60);
  } else if (!Number.isFinite(amount) || amount < 10 || amount > 100000) {
    return Response.json({ error: 'Amount must be between ৳10 and ৳1,00,000.' }, { status: 400 });
  }

  const c = epsConfig();
  if (!c) {
    if (demoAllowed()) return Response.json({ mode: 'demo', merchantTransactionId, amount });
    return Response.json({ error: 'Payments aren’t set up on this server yet.' }, { status: 503 });
  }

  const origin = c.publicUrl || new URL(request.url).origin;
  const back = encodeURIComponent(body.returnTo ?? 'lineup://payments/return');
  try {
    const { redirectUrl } = await initialize(c, {
      merchantTransactionId,
      orderId: String(body.order?.ref ?? body.orderId ?? merchantTransactionId).slice(0, 40),
      amount,
      productName,
      customer: { name: body.customer?.name || 'LineUp player', phone: body.customer?.phone || '' },
      returnUrl: (status) => `${origin}/api/payments/eps/return?status=${status}&merchantTransactionId=${merchantTransactionId}&to=${back}`,
    });
    return Response.json({ mode: 'eps', redirectUrl, merchantTransactionId, amount });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : 'EPS couldn’t start the payment.' }, { status: 502 });
  }
}
