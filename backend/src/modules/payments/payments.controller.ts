/**
 * Thin HTTP layer for payments: parse and validate the request, call the
 * service, send its result. No business logic lives here.
 */
import type { Request, Response } from 'express';
import { userDb } from '../../middleware/auth';
import { HttpError } from '../../middleware/error';
import { initiateBody } from './payments.schema';
import { handleIpn, returnDestination, startPayment, verifyPayment } from './payments.service';

const originOf = (req: Request) => `${req.protocol}://${req.get('host') ?? 'localhost'}`;

/** POST /api/payments/eps/initiate */
export async function initiate(req: Request, res: Response): Promise<void> {
  const parsed = initiateBody.safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, 'Send the payment as JSON.');
  const result = await startPayment({ db: userDb(req), body: parsed.data, origin: originOf(req) });
  res.json(result);
}

/** GET /api/payments/eps/verify?merchantTransactionId=...&test=1 */
export async function verifyStatus(req: Request, res: Response): Promise<void> {
  const id = typeof req.query.merchantTransactionId === 'string' ? req.query.merchantTransactionId : '';
  if (!id) throw new HttpError(400, 'merchantTransactionId is required.');
  const result = await verifyPayment({ db: userDb(req), merchantTransactionId: id, test: req.query.test === '1' });
  res.json(result);
}

/** POST /api/payments/eps/ipn — EPS server-to-server notification. */
export async function ipn(req: Request, res: Response): Promise<void> {
  const b = (req.body ?? {}) as Record<string, unknown>;
  const txn = String(b.merchantTransactionId ?? b.MerchantTransactionId ?? b.merchant_transaction_id ?? '') || '';
  if (!/^\d{10,24}$/.test(txn)) throw new HttpError(400, 'merchantTransactionId is required.');
  res.json(await handleIpn(txn));
}

/** GET /api/payments/eps/return — EPS browser return; bounce back to the app. */
export function paymentReturn(req: Request, res: Response): void {
  const status = typeof req.query.status === 'string' ? req.query.status : 'fail';
  const txn = typeof req.query.merchantTransactionId === 'string' ? req.query.merchantTransactionId : '';
  const to = typeof req.query.to === 'string' ? req.query.to : 'lineup://payments/return';
  res.redirect(302, returnDestination({ status, txn, to, origin: originOf(req) }));
}
