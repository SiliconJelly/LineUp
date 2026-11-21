/** Request shapes for the payments module, validated at the edge with zod. */
import { z } from 'zod';

export const purpose = z.enum(['booking', 'membership', 'entry', 'desk', 'topup']);

/**
 * Start a payment. With a database the price comes from `order` (the server
 * prices it, never the client); `amount` is only a hint / the demo fallback.
 */
export const initiateBody = z.object({
  amount: z.number().finite().optional(),
  purpose: z.string().max(60).optional(),
  orderId: z.string().max(64).optional(),
  returnTo: z.string().max(512).optional(),
  customer: z
    .object({ name: z.string().max(60).optional(), phone: z.string().max(20).optional() })
    .optional(),
  order: z.object({ purpose, ref: z.string().max(64).optional() }).optional(),
});

export type InitiateBody = z.infer<typeof initiateBody>;
