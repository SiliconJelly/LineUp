/**
 * The turf's shop, mounted at /api/shop (vending module). All need the caller's Bearer token.
 *
 *   POST  /orders                      { turf, lines: [{ item_id, qty, size? }], lat?, lng? } → { id, code, total }
 *   POST  /orders/:order/status        { status: dispensed | collected | returned | refunded }
 *   PATCH /items/:item                 { stock }                                   staff
 *   POST  /machines/:machine/claim     { code, turf, name? }                       staff
 */
import { Router } from 'express';
import { requireUser } from '../../middleware/auth.js';
import * as c from './shop.controller.js';

export const shopRoutes = Router();

shopRoutes.use(requireUser);
shopRoutes.post('/orders', c.buy);
shopRoutes.post('/orders/:order/status', c.markOrder);
shopRoutes.patch('/items/:item', c.setStock);
shopRoutes.post('/machines/:machine/claim', c.claimMachine);
