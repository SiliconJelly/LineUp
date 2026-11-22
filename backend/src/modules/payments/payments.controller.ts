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
  res.redirect(303, pay.returnDestination({ outcome, txn, to, origin: originOf(req) }));
}

/** GET /api/payments/bkash/callback?txn=...&to=...&paymentID=...&status=success|failure|cancel */
export async function bkashCallback(req: Request, res: Response): Promise<void> {
  const txn = str(req.query.txn);
  const to = str(req.query.to) || 'lineup://payments/return';
  // bKash's callback says paymentID; its JSON says paymentId.
  const paymentId = str(req.query.paymentID) || str(req.query.paymentId);
  const outcome = await pay.bkashCallback({ paymentId, status: str(req.query.status), txn });
  res.redirect(303, pay.returnDestination({ outcome, txn, to, origin: originOf(req) }));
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
