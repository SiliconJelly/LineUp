/**
 * Public routes, mounted at /api/public. No auth required.
 * Only verified turfs with safe columns; no PII, no staff data.
 *
 *   GET /turfs                        → verified turfs (safe columns)
 *   GET /turfs/slots?night=YYYY-MM-DD → slot availability per turf
 */
import { Router } from 'express';
import * as c from './public.controller.js';

export const publicRoutes = Router();

publicRoutes.get('/turfs', c.turfs);
publicRoutes.get('/turfs/slots', c.slots);
