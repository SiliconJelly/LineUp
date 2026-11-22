/** Thin HTTP layer for the wallet: validate, call the service, send. */
import { handle } from '../../lib/http.js';
import { payBody, paymentParam, qrTopUpBody } from './wallet.schema.js';
import * as wallet from './wallet.service.js';

export const pay = handle(payBody, 'Pick what you’re paying for.', ({ db, input }) => wallet.pay(db, input));
export const startQrTopUp = handle(qrTopUpBody, 'Enter how much to top up.', ({ db, input }) => wallet.startQrTopUp(db, input.amount));
export const status = handle(paymentParam, 'Pick a payment.', ({ db, input }) => wallet.status(db, input.payment));
