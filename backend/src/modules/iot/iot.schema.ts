/** Request shapes for the IoT (vending) module, validated at the edge with zod. */
import { z } from 'zod';

/** Machine ids look like vm-kala; the same rule the firmware and SQL use. */
export const machineId = z.string().regex(/^vm-[a-z0-9-]{2,24}$/);
/** A machine-chosen nonce, rotated after each drop. */
export const nonce = z.string().regex(/^[a-z0-9]{6,32}$/i);

/** A signed event as a machine reports it. Its signature is checked against the machine's key. */
export const machineEvent = z
  .object({
    t: z.enum(['vending', 'dispensed', 'failed', 'fault', 'ok']),
    m: z.string().max(40),
    order: z.string().max(64).optional(),
    note: z.string().max(200).optional(),
    seq: z.number().int(),
    sig: z.string().max(128),
  })
  .loose();

/**
 * The machine's poll body (parsed from the raw, signed text). Events are taken
 * loosely and checked one by one, so one odd event can't fail the whole poll
 * and leave a machine's outbox stuck.
 */
export const pollBody = z.object({
  fw: z.string().max(40).optional(),
  nonce,
  events: z.array(z.unknown()).optional(),
});

/** A player starts buying a drink. */
export const vendBody = z.object({
  machine: machineId,
  item: z.string().min(1).max(64),
  method: z.string().max(40).optional(),
  nonce: nonce.optional(),
});

/** The phone asks for the signed command to carry over Bluetooth. */
export const commandBody = z.object({
  order: z.string().min(1).max(64),
  nonce,
});

/** Events a phone carried from a machine over Bluetooth. */
export const relayBody = z.object({
  events: z.array(z.unknown()).min(1).max(50),
});

/** Development only: pretend the bank paid this payment. */
export const devSettleBody = z.object({
  txn: z.string().min(1).max(64),
});

export const orderParam = z.string().min(1).max(64);

export type PollBody = z.infer<typeof pollBody>;
export type VendBody = z.infer<typeof vendBody>;
