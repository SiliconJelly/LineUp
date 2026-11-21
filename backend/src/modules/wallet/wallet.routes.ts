/**
 * Wallet routes, mounted at /api/wallet. All need the caller's Bearer token.
 *
 *   POST /pay                     { purpose, ref, amount? }   pay from your points
 *   POST /topups/qr               { amount }  → { id, txn, amount }   start a Bangla QR top-up
 *   GET  /payments/:payment       → { status }
 */
import { Router } from 'express';
import { requireUser } from '../../middleware/auth';
import { paymentsLimiter } from '../../middleware/rateLimit';
import * as c from './wallet.controller';

export const walletRoutes = Router();

walletRoutes.use(requireUser);
walletRoutes.post('/pay', paymentsLimiter, c.pay);
walletRoutes.post('/topups/qr', paymentsLimiter, c.startQrTopUp);
walletRoutes.get('/payments/:payment', c.status);
