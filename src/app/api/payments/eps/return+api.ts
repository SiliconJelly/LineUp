/**
 * EPS sends the browser here after checkout. We hand control back to the app
 * (its deep link, or its own page on the web), which then asks /verify for
 * the real result. Only Turfy's own destinations are allowed, so this can't
 * be used to bounce people to other sites.
 */
export function GET(request: Request) {
  const url = new URL(request.url);
  const status = url.searchParams.get('status') ?? 'fail';
  const txn = url.searchParams.get('merchantTransactionId') ?? '';
  const to = url.searchParams.get('to') ?? 'turfy://payments/return';
  const allowed = /^(turfy|exp|exps):\/\//.test(to) || to.startsWith(`${url.origin}/`);
  const dest = new URL(allowed ? to : 'turfy://payments/return');
  dest.searchParams.set('status', status);
  dest.searchParams.set('merchantTransactionId', txn);
  return new Response(null, { status: 302, headers: { Location: dest.toString() } });
}
