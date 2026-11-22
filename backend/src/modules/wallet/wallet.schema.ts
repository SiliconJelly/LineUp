/** Request shapes for paying with points and topping up by Bangla QR. */
import { z } from 'zod';
import { id, paymentPurpose } from '../../lib/http.js';

export const payBody = z.object({
  purpose: paymentPurpose.exclude(['topup']),
  /** What's being paid for: a booking, membership, cup entry… (null for a desk payment). */
  ref: id.nullable(),
  /** Only for a desk payment, where the amount is what the turf asked. Otherwise the server prices it. */
  amount: z.number().int().positive().nullish(),
});

/** The amount limits are start_payment()'s (SQL), not repeated here. */
export const qrTopUpBody = z.object({ amount: z.number().int().positive('Enter how much to top up.') });

export const paymentParam = z.object({ payment: id });
