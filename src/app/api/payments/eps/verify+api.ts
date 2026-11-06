import { demoAllowed, epsConfig, verify } from '@/server/eps';

/** The source of truth for whether a payment went through. */
export async function GET(request: Request) {
  const id = new URL(request.url).searchParams.get('merchantTransactionId');
  if (!id) return Response.json({ error: 'merchantTransactionId is required.' }, { status: 400 });
  const c = epsConfig();
  if (!c) {
    if (demoAllowed()) return Response.json({ mode: 'demo' });
    return Response.json({ error: 'Payments aren’t set up on this server yet.' }, { status: 503 });
  }
  try {
    return Response.json({ mode: 'eps', ...(await verify(c, id)) });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : 'Couldn’t check the payment.' }, { status: 502 });
  }
}
