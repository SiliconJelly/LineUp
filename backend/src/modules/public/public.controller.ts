/** Public controller: no auth, validates input, calls the service. */
import type { Request, Response } from 'express';
import { z } from 'zod';
import { HttpError } from '../../middleware/error.js';
import * as svc from './public.service.js';

const nightSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Pick a night (YYYY-MM-DD).');

export async function turfs(_req: Request, res: Response): Promise<void> {
  res.json(await svc.listTurfs());
}

export async function slots(req: Request, res: Response): Promise<void> {
  const parsed = nightSchema.safeParse(req.query.night);
  if (!parsed.success) throw new HttpError(400, 'Pick a night (YYYY-MM-DD).');
  const rows = await svc.listSlots(parsed.data);
  // Strip lobby_id and team_id — public callers don't need to know who booked.
  res.json(rows.map((r) => ({ turf_id: r.turf_id, hour: r.hour, taken: r.taken })));
}
