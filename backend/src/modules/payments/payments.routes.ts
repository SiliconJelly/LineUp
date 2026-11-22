/**
 * Payment routes, mounted at /api/payments. The gateway is SSLCommerz
 * (src/lib/sslcommerz.ts); the paths don't name it, so the app and deep
 * links don't change if the gateway does.
 *
 *   POST     /initiate   signed in: price it, open the checkout       → { mode, redirectUrl?, merchantTransactionId, amount }
 *   GET      /verify     signed in: ask the gateway, record the answer → { mode, status: paid | pending, ... }
 *   POST     /ipn        SSLCommerz's notification (form-encoded); re-checked with SSLCommerz before anything settles
 *   GET|POST /return     the customer's browser coming back; bounces to the app
 */
import { Router } from 'express';
import { attachToken } from '../../middleware/auth';
import { ipnLimiter, paymentsLimiter } from '../../middleware/rateLimit';
import { initiate, ipn, paymentReturn, verifyStatus } from './payments.controller';

export const paymentsRoutes = Router();

// Demo mode works signed-out; the service requires a signed-in user once a
// database is configured, so we attach the token rather than hard-gating here.
paymentsRoutes.post('/initiate', paymentsLimiter, attachToken, initiate);
paymentsRoutes.get('/verify', paymentsLimiter, attachToken, verifyStatus);
paymentsRoutes.post('/ipn', ipnLimiter, ipn);
paymentsRoutes.get('/return', paymentReturn);
paymentsRoutes.post('/return', paymentReturn);
