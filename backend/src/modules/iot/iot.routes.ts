/**
 * Vending routes, mounted at /api/iot. Paths mirror the app's original
 * endpoints, so the firmware (which polls <server>/api/iot/poll) and the app
 * only need to be pointed at this server.
 *
 * Who may call what:
 *   poll        a machine, signed with its own key (no user)
 *   vend, relay a signed-in player; the token is verified (requireUser)
 *   command,    a signed-in player; every read runs as them, so RLS checks
 *   orders/*    the token and shows only their own orders (requireToken)
 *   dev-settle  nobody, unless LINEUP_DEV_SETTLE=1 outside production
 */
import express, { Router } from 'express';
import { requireToken, requireUser } from '../../middleware/auth.js';
import { iotLimiter, machineLimiter } from '../../middleware/rateLimit.js';
import { cancel, command, devSettle, orderStatus, poll, relay, vend } from './iot.controller.js';

export const iotRoutes = Router();

// A machine that doesn't send application/json still gets its body read as text.
iotRoutes.post('/poll', machineLimiter, express.text({ type: () => true, limit: '256kb' }), poll);

iotRoutes.post('/vend', iotLimiter, requireUser, vend);
iotRoutes.post('/relay', iotLimiter, requireUser, relay);
iotRoutes.post('/command', iotLimiter, requireToken, command);
iotRoutes.get('/orders/:id', iotLimiter, requireToken, orderStatus);
iotRoutes.post('/orders/:id/cancel', iotLimiter, requireToken, cancel);

iotRoutes.post('/dev-settle', devSettle);
