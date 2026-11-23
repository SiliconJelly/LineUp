/** Request shapes for the payments module, validated at the edge with zod. */
import { z } from 'zod';

/** share: one player's seat in a shared slot (ref = the share's id). */
export const purpose = z.enum(['booking', 'membership', 'entry', 'desk', 'topup', 'share']);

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

/** A Bangla QR acquirer's (or its adapter's) notification that a QR was paid. See lib/banglaqr.ts. */
export const qrNotification = z.object({
  /** Our payment id: the QR's reference label (tag 62, sub-tag 05). */
  reference: z.string().regex(/^\d{10,30}$/),
  amount: z.coerce.number().positive().max(1_000_000),
  currency: z.string().default('BDT'),
  status: z.enum(['success', 'failed']),
  /** The acquirer's own transaction id. */
  acquirerRef: z.string().min(1).max(80),
  /** The bank or wallet app that paid it, if the acquirer says. */
  payerApp: z.string().max(40).optional(),
});
