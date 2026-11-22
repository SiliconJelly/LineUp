/**
 * Thin HTTP layer for payments: parse and validate the request, call the
 * service, send its result. No business logic lives here.
 */
import type { Request, Response } from 'express';
import { userDb } from '../../middleware/auth';
import { HttpError } from '../../middleware/error';
import { initiateBody } from './payments.schema';
import { handleIpn, returnDestination, settleOnReturn, startPayment, verifyPayment } from './payments.service';

const originOf = (req: Request) => `${req.protocol}://${req.get('host') ?? 'localhost'}`;
const TXN = /^\d{10,30}$/;
const str = (v: unknown) => (typeof v === 'string' ? v : '');

/** POST /api/payments/initiate */
export async function initiate(req: Request, res: Response): Promise<void> {
  const parsed = initiateBody.safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, 'Send the payment as JSON.');
  const result = await startPayment({ db: userDb(req), body: parsed.data, origin: originOf(req) });
  res.json(result);
}

/** GET /api/payments/verify?merchantTransactionId=...&test=1 */
export async function verifyStatus(req: Request, res: Response): Promise<void> {
  const id = str(req.query.merchantTransactionId);
  if (!TXN.test(id)) throw new HttpError(400, 'merchantTransactionId is required.');
  const result = await verifyPayment({ db: userDb(req), merchantTransactionId: id, test: req.query.test === '1' });
  res.json(result);
}

/** POST /api/payments/ipn: SSLCommerz's server-to-server notification (form-encoded). */
export async function ipn(req: Request, res: Response): Promise<void> {
  const b = (req.body ?? {}) as Record<string, unknown>;
  // value_a carries our id too, in case tran_id is ever reformatted.
  const txn = str(b.tran_id) || str(b.value_a);
  if (!TXN.test(txn)) throw new HttpError(400, 'tran_id is required.');
  res.json(await handleIpn(txn));
}

/**
 * GET or POST /api/payments/return: the customer is back from the checkout.
 * Our own query string says which payment and outcome; SSLCommerz's form body
 * isn't trusted. 303 so a POST becomes a plain GET of the app's link.
 */
export async function paymentReturn(req: Request, res: Response): Promise<void> {
  const outcome = str(req.query.outcome) || 'fail';
  const txn = str(req.query.txn);
  const to = str(req.query.to) || 'lineup://payments/return';
  await settleOnReturn(outcome, txn);
  res.redirect(303, returnDestination({ outcome, txn, to, origin: originOf(req) }));
}
