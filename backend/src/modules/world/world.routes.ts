/**
 * The read model, mounted at /api/world. Everything the app shows comes from
 * here in one call, as the caller (row level security applies).
 *
 *   GET /session                    Bearer   → { profile | null, turfId, refereeId }
 *   GET /?night=YYYY-MM-DD&turf=…   Bearer   → every row the caller can see (world.service.ts)
 */
import { Router } from 'express';
import { requireUser } from '../../middleware/auth.js';
import * as c from './world.controller.js';

export const worldRoutes = Router();

worldRoutes.get('/session', requireUser, c.session);
worldRoutes.get('/', requireUser, c.load);
