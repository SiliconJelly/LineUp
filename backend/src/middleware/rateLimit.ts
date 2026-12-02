/**
 * Rate limits. Payments and texts cost money per call, sign-ins can be
 * guessed at, and every route can be flooded.
 *
 * Counted per person where we know who it is (identify verified their token),
 * per phone number or email for sign-ins, and per IP only as a flood ceiling:
 * Bangladesh's mobile carriers put many subscribers behind one IP (carrier
 * NAT), so a tight per-IP limit would lock out everyone on it at once.
 *
 * Counts live in this server's memory, so each instance counts on its own.
 * Fine for one server; with several, move them to a shared store (Redis).
 */
import type { Request } from 'express';
import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import { e164 } from '../modules/auth/auth.schema.js';

type Key = (req: Request) => string;

const ip: Key = (req) => `ip:${ipKeyGenerator(req.ip ?? '')}`;
/** The signed-in person (verified by identify), or their IP. */
export const caller: Key = (req) => (req.user?.id ? `u:${req.user.id}` : ip(req));
/** Who a sign-in is for: the phone number or email in the body, else the IP. */
export const account: Key = (req) => {
  const b = (req.body ?? {}) as { phone?: unknown; email?: unknown };
  if (typeof b.phone === 'string' && b.phone.replace(/\D/g, '').length >= 10) return `phone:${e164(b.phone)}`;
  if (typeof b.email === 'string' && b.email.includes('@')) return `email:${b.email.trim().toLowerCase()}`;
  return ip(req);
};

function limit(windowMs: number, max: number, error: string, keyGenerator: Key = caller) {
  return rateLimit({ windowMs, limit: max, keyGenerator, standardHeaders: 'draft-7', legacyHeaders: false, message: { error } });
}

const MIN = 60_000;

/** Starting or checking a payment: a handful a minute per person is plenty. */
export const paymentsLimiter = limit(MIN, 20, 'Too many payment attempts. Wait a minute and try again.');

/**
 * The gateway's notifications all come from its few servers, so one IP
 * carries every customer's IPN. Each one is re-checked with the gateway
 * before it counts, so a generous cap only stops a flood.
 */
export const ipnLimiter = limit(MIN, 600, 'Too many notifications. Try again in a minute.', ip);

/**
 * Texting a sign-in code costs money per SMS: three per number per 10
 * minutes, and a flood ceiling per IP. Supabase Auth also limits sends per
 * project (dashboard → Auth → Rate limits).
 */
export const otpSendLimiter = [
  limit(10 * MIN, 3, "We've sent that number a few codes already. Wait a few minutes and try again.", account),
  limit(10 * MIN, 100, 'Too many codes asked for from this network. Wait a few minutes and try again.', ip),
];

/** Checking a code or a password: enough for typos, too few to guess one account's. */
export const signInLimiter = [
  limit(10 * MIN, 10, 'Too many sign-in attempts. Wait a few minutes and try again.', account),
  limit(10 * MIN, 300, 'Too many sign-in attempts from this network. Wait a few minutes and try again.', ip),
];

/** Every app refreshes its sign-in about hourly, many of them behind one carrier IP. */
export const refreshLimiter = limit(10 * MIN, 1000, 'Too many sign-in refreshes from this network. Wait a few minutes and try again.', ip);

/**
 * Drinks-machine polls: a machine checks in every ~2s (30/min). Several
 * machines can share one turf's internet connection, so allow headroom.
 */
export const machineLimiter = limit(MIN, 300, 'Polling too fast. Slow down.', ip);

/** The app's vend calls: it checks an open order every ~2.5s while the player waits. */
export const iotLimiter = limit(MIN, 120, 'Too many requests. Wait a moment and try again.');

/** Scheduled jobs: a scheduler calls a few times an hour; this only stops someone guessing the secret. */
export const jobsLimiter = limit(MIN, 30, 'Too many job runs. Wait a minute.', ip);

/**
 * The app's data (world, identity, turfs, matchmaking, games, shop, wallet):
 * a ceiling well above what one person does, even a referee running a game.
 */
export const apiLimiter = limit(MIN, 300, 'Too many requests. Wait a moment and try again.');

/** Public (unauthenticated) endpoints: tighter, IP-only. */
export const publicApiLimiter = limit(MIN, 60, 'Too many requests. Wait a moment and try again.', ip);
