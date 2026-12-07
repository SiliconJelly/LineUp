/**
 * Cloudflare Turnstile verification middleware. When a secret is configured,
 * the request body must carry a `turnstileToken` string; it's verified with
 * Cloudflare before the handler runs. No secret configured = skip (dev).
 *
 * Only browsers are asked: they always send an Origin header on these POSTs,
 * and the native app (which can't show the widget) never does. shortcut: a
 * script can leave Origin out, so for non-browser callers the per-person and
 * per-IP rate limits are the guard; add app attestation if that stops being enough.
 */
import type { Request, Response, NextFunction } from 'express';
import { env } from '../config/env.js';
import { HttpError } from './error.js';

const VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

export async function requireTurnstile(req: Request, _res: Response, next: NextFunction): Promise<void> {
  if (!env.turnstileSecret || !req.headers.origin) return next();

  const token = (req.body as { turnstileToken?: unknown })?.turnstileToken;
  if (typeof token !== 'string' || !token || token.length > 2048) {
    throw new HttpError(400, 'Complete the security check and try again.');
  }

  const res = await fetch(VERIFY_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      secret: env.turnstileSecret,
      response: token,
      remoteip: req.ip ?? '',
    }),
    signal: AbortSignal.timeout(5000),
  });

  if (!res.ok) throw new HttpError(502, 'Security check unavailable. Try again.');

  const result = (await res.json()) as { success: boolean };
  if (!result.success) throw new HttpError(403, 'Security check failed. Try again.');

  next();
}
