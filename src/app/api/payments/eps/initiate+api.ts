import { demoAllowed, epsConfig, initialize, newTransactionId } from '@/server/eps';

type Body = {
  amount: number;
  purpose: string;
  orderId: string;
  customer?: { name?: string; phone?: string };
  /** Where the app wants to land afterwards: its own deep link or, on the web, its own page. */
  returnTo?: string;
};

/**
 * Starts a payment. In production, look the price up from `orderId` on the
 * server (the booking, membership plan or tournament) instead of trusting
 * the amount the app sends; this demo backend has no database to check.
 */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as Body | null;
  if (!body || !Number.isFinite(body.amount) || body.amount < 10 || body.amount > 100000) {
    return Response.json({ error: 'Amount must be between ৳10 and ৳1,00,000.' }, { status: 400 });
  }

  const c = epsConfig();
  if (!c) {
    if (demoAllowed()) return Response.json({ mode: 'demo' });
    return Response.json({ error: 'Payments aren’t set up on this server yet.' }, { status: 503 });
  }

  const merchantTransactionId = newTransactionId();
  const origin = c.publicUrl || new URL(request.url).origin;
  const back = encodeURIComponent(body.returnTo ?? 'turfy://payments/return');
  try {
    const { redirectUrl } = await initialize(c, {
      merchantTransactionId,
      orderId: body.orderId.slice(0, 40),
      amount: Math.round(body.amount),
      productName: body.purpose.slice(0, 60),
      customer: { name: body.customer?.name || 'Turfy player', phone: body.customer?.phone || '' },
      returnUrl: (status) => `${origin}/api/payments/eps/return?status=${status}&merchantTransactionId=${merchantTransactionId}&to=${back}`,
    });
    return Response.json({ mode: 'eps', redirectUrl, merchantTransactionId });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : 'EPS couldn’t start the payment.' }, { status: 502 });
  }
}
