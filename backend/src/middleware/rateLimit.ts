/**
 * Rate limits for sensitive routes. Payments and OTP cost money per call, so
 * they are capped per client. Tune the windows as real traffic appears.
 */
import rateLimit from 'express-rate-limit';

/** Starting or checking a payment: a handful a minute per IP is plenty. */
export const paymentsLimiter = rateLimit({
  windowMs: 60_000,
  limit: 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many payment attempts. Wait a minute and try again.' },
});
