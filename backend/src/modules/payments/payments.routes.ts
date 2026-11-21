/**
 * Payment routes, mounted at /api/payments. Paths mirror the app's original
 * EPS endpoints so nothing downstream (EPS config, deep links) has to change.
 */
import { Router } from 'express';
import { attachToken } from '../../middleware/auth';
import { paymentsLimiter } from '../../middleware/rateLimit';
import { initiate, ipn, paymentReturn, verifyStatus } from './payments.controller';

export const paymentsRoutes = Router();

// Demo mode works signed-out; the service requires a signed-in user once a
// database is configured, so we attach the token rather than hard-gating here.
paymentsRoutes.post('/eps/initiate', paymentsLimiter, attachToken, initiate);
paymentsRoutes.get('/eps/verify', paymentsLimiter, attachToken, verifyStatus);
paymentsRoutes.post('/eps/ipn', ipn);
paymentsRoutes.get('/eps/return', paymentReturn);
