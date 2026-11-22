/** Request shapes for the turf's shop: desk orders, stock, and claiming a drinks machine. */
import { z } from 'zod';
import { id, lat, lng } from '../../lib/http.js';

export const buyBody = z.object({
  turf: id,
  lines: z
    .array(z.object({ item_id: id, qty: z.number().int().min(1).max(50), size: z.string().max(10).nullish() }))
    .min(1, 'Add something to your order.')
    .max(30),
  /** Where the buyer is: the function checks they're at the turf. */
  lat: lat.nullish(),
  lng: lng.nullish(),
});

export const markOrderBody = z.object({ order: id, status: z.enum(['dispensed', 'collected', 'returned', 'refunded']) });
export const stockBody = z.object({ item: id, stock: z.number().int().min(0).max(100_000) });
export const claimMachineBody = z.object({ machine: id, code: z.string().trim().min(1, 'Enter the pairing code on the machine.').max(32), turf: id, name: z.string().trim().max(40).nullish() });
