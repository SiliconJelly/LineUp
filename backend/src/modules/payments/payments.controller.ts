/**
 * Thin HTTP layer for payments: parse and validate the request, call the
 * service, send its result. No business logic lives here.
 */
import type { Request, Response } from 'express';
import { userDb } from '../../middleware/auth.js';
import { HttpError } from '../../middleware/error.js';
import { initiateBody } from './payments.schema.js';
import * as pay from './payments.service.js';

const originOf = (req: Request) => `${req.protocol}://${req.get('host') ?? 'localhost'}`;
const TXN = /^\d{10,30}$/;
const str = (v: unknown) => (typeof v === 'string' ? v : '');
const attr = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * Sends the customer back. Chrome on Android drops a redirect to an app link
 * that no tap started (SSLCommerz's "Please wait" page submits itself), which
 * left people stuck on that page, so an app link gets a page that tries it and
 * an Open LineUp button, whose tap Chrome always follows.
 */
function bounce(res: Response, dest: string, origin: string): void {
  if (dest.startsWith(`${origin}/`)) return res.redirect(303, dest);
  const href = attr(dest);
  res
    .status(200)
    .type('html')
    .send(
      `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">` +
        `<meta http-equiv="refresh" content="0;url=${href}"><title>Back to LineUp</title></head>` +
        `<body style="font-family:sans-serif;text-align:center;padding:48px 24px;background:#0B0D0C;color:#EEF2E6">` +
        `<p style="font-size:20px">Back to LineUp</p>` +
        `<a href="${href}" style="display:inline-block;margin-top:16px;padding:16px 32px;border-radius:999px;background:#C6F432;color:#0B0D0C;font-size:18px;font-weight:600;text-decoration:none">Open LineUp</a>` +
        `<p style="margin-top:24px;color:#9AA39A">See how your payment went in the app.</p></body></html>`,
    );
}

/** GET /api/payments/methods: which ways to pay this server offers. */
export function methods(_req: Request, res: Response): void {
  res.json(pay.methods());
}

/** POST /api/payments/initiate: SSLCommerz's checkout. */
export async function initiate(req: Request, res: Response): Promise<void> {
  const parsed = initiateBody.safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, 'Send the payment as JSON.');
  res.json(await pay.startPayment({ db: userDb(req), body: parsed.data, origin: originOf(req) }));
}

/** POST /api/payments/bkash/initiate: bKash's own checkout. */
export async function initiateBkash(req: Request, res: Response): Promise<void> {
  const parsed = initiateBody.safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, 'Send the payment as JSON.');
  res.json(await pay.startBkash({ db: userDb(req), body: parsed.data, origin: originOf(req) }));
}

/** GET /api/payments/verify?merchantTransactionId=...&test=1 */
export async function verifyStatus(req: Request, res: Response): Promise<void> {
  const id = str(req.query.merchantTransactionId);
  if (!TXN.test(id)) throw new HttpError(400, 'merchantTransactionId is required.');
  res.json(await pay.verifyPayment({ db: userDb(req), merchantTransactionId: id, test: req.query.test === '1' }));
}

/** POST /api/payments/ipn: SSLCommerz's server-to-server notification (form-encoded). */
export async function ipn(req: Request, res: Response): Promise<void> {
  const b = (req.body ?? {}) as Record<string, unknown>;
  // value_a carries our id too, in case tran_id is ever reformatted.
  const txn = str(b.tran_id) || str(b.value_a);
  if (!TXN.test(txn)) throw new HttpError(400, 'tran_id is required.');
  res.json(await pay.handleIpn(txn));
}

/**
 * GET or POST /api/payments/return: the customer is back from SSLCommerz.
 * Our own query string says which payment and outcome; SSLCommerz's form body
 * isn't trusted. 303 so a POST becomes a plain GET of the app's link.
 */
export async function paymentReturn(req: Request, res: Response): Promise<void> {
  const outcome = str(req.query.outcome) || 'fail';
  const txn = str(req.query.txn);
  const to = str(req.query.to) || 'lineup://payments/return';
  await pay.settleOnReturn(outcome, txn);
  bounce(res, pay.returnDestination({ outcome, txn, to, origin: originOf(req) }), originOf(req));
}

/** GET /api/payments/bkash/callback?txn=...&to=...&paymentID=...&status=success|failure|cancel */
export async function bkashCallback(req: Request, res: Response): Promise<void> {
  const txn = str(req.query.txn);
  const to = str(req.query.to) || 'lineup://payments/return';
  // bKash's callback says paymentID; its JSON says paymentId.
  const paymentId = str(req.query.paymentID) || str(req.query.paymentId);
  const outcome = await pay.bkashCallback({ paymentId, status: str(req.query.status), txn });
  bounce(res, pay.returnDestination({ outcome, txn, to, origin: originOf(req) }), originOf(req));
}

/** POST /api/payments/banglaqr/notify: a Bangla QR acquirer says a QR was paid (signed; see lib/banglaqr.ts). */
export async function banglaQrNotify(req: Request, res: Response): Promise<void> {
  res.json(
    await pay.banglaQrNotify({
      ts: req.get('x-lineup-timestamp') ?? '',
      sig: req.get('x-lineup-signature') ?? '',
      raw: req.rawBody ?? '',
      body: req.body,
    }),
  );
}
