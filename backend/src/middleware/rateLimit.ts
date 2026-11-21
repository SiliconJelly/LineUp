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

/**
 * Drinks-machine polls: a machine checks in every ~2s (30/min). Several
 * machines can share one turf's internet connection, so allow headroom.
 */
export const machineLimiter = rateLimit({
  windowMs: 60_000,
  limit: 300,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Polling too fast. Slow down.' },
});

/** The app's vend calls: it checks an open order every ~2.5s while the player waits. */
export const iotLimiter = rateLimit({
  windowMs: 60_000,
  limit: 120,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many requests. Wait a moment and try again.' },
});
