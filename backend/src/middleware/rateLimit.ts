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
 * The gateway's notifications all come from SSLCommerz's few servers, so one
 * IP carries every customer's IPN. Each one is re-checked with SSLCommerz
 * before it counts, so a generous cap only stops a flood.
 */
export const ipnLimiter = rateLimit({
  windowMs: 60_000,
  limit: 600,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many notifications. Try again in a minute.' },
});

/**
 * Texting a sign-in code costs money per SMS: a few per client per 10 minutes.
 * Supabase Auth also limits sends per project (dashboard → Auth → Rate limits).
 */
export const otpSendLimiter = rateLimit({
  windowMs: 10 * 60_000,
  limit: 5,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many codes asked for. Wait a few minutes and try again.' },
});

/** Checking a code or a password: enough for typos, too few to guess. */
export const signInLimiter = rateLimit({
  windowMs: 10 * 60_000,
  limit: 30,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many sign-in attempts. Wait a few minutes and try again.' },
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
