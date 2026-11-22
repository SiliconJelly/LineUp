/**
 * Payment routes, mounted at /api/payments. Three gateways: SSLCommerz
 * (src/lib/sslcommerz.ts), bKash's own checkout (src/lib/bkash.ts) and Bangla
 * QR (src/lib/banglaqr.ts). Nothing settles on a callback's word: the server
 * asks the gateway itself, or checks the acquirer's signature.
 *
 *   GET      /methods            which ways to pay this server offers: { sslcommerz, bkash, banglaqr: live | test | off }
 *   POST     /initiate           signed in: price it, open SSLCommerz's checkout  → { mode, gateway, redirectUrl?, merchantTransactionId, amount }
 *   POST     /bkash/initiate     signed in: price it, open bKash's checkout       → same
 *   GET      /verify             signed in: ask the payment's gateway, record it → { mode, status: paid | pending, ... }
 *   POST     /ipn                SSLCommerz's notification (form-encoded)
 *   GET|POST /return             the browser back from SSLCommerz; bounces to the app
 *   GET      /bkash/callback     the browser back from bKash; completes the payment, bounces to the app
 *   POST     /banglaqr/notify    a Bangla QR acquirer's signed notification
 *
 * A Bangla QR top-up starts at POST /api/wallet/topups/qr; a machine's QR at POST /api/iot/vend.
 */
import { Router } from 'express';
import { attachToken } from '../../middleware/auth.js';
import { ipnLimiter, paymentsLimiter } from '../../middleware/rateLimit.js';
import * as c from './payments.controller.js';

export const paymentsRoutes = Router();

paymentsRoutes.get('/methods', c.methods);
// Demo mode works signed-out; the service requires a signed-in user once a
// database is configured, so we attach the token rather than hard-gating here.
paymentsRoutes.post('/initiate', paymentsLimiter, attachToken, c.initiate);
paymentsRoutes.post('/bkash/initiate', paymentsLimiter, attachToken, c.initiateBkash);
paymentsRoutes.get('/verify', paymentsLimiter, attachToken, c.verifyStatus);
paymentsRoutes.post('/ipn', ipnLimiter, c.ipn);
paymentsRoutes.get('/return', c.paymentReturn);
paymentsRoutes.post('/return', c.paymentReturn);
paymentsRoutes.get('/bkash/callback', c.bkashCallback);
paymentsRoutes.post('/banglaqr/notify', ipnLimiter, c.banglaQrNotify);
