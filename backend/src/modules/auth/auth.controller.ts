/**
 * Thin HTTP layer for auth: parse and validate the request, call the service,
 * send its result. No business logic lives here.
 */
import type { Request, Response } from 'express';
import type { z } from 'zod';
import { userDb } from '../../middleware/auth.js';
import { HttpError } from '../../middleware/error.js';
import {
  emailSignInBody,
  emailSignUpBody,
  firstIssue,
  idTokenBody,
  linkEmailBody,
  magicLinkBody,
  onboardingBody,
  otpBody,
  refreshBody,
  resetPasswordBody,
  verifyBody,
} from './auth.schema.js';
import * as auth from './auth.service.js';

function parse<T extends z.ZodType>(schema: T, body: unknown, fallback: string): z.infer<T> {
  const r = schema.safeParse(body);
  if (!r.success) throw new HttpError(400, firstIssue(r.error, fallback));
  return r.data;
}

const db = (req: Request) => {
  const d = userDb(req);
  if (!d) throw new HttpError(401, 'Sign in first.');
  return d;
};

/** POST /api/auth/otp { phone } — text a code. */
export async function sendOtp(req: Request, res: Response): Promise<void> {
  const b = parse(otpBody, req.body, 'Enter your mobile number.');
  res.json(await auth.sendOtp(b.phone));
}

/** POST /api/auth/otp/verify { phone, code } — sign in with the code. */
export async function verifyOtp(req: Request, res: Response): Promise<void> {
  const b = parse(verifyBody, req.body, 'Enter the 6-digit code.');
  res.json(await auth.verifyOtp(b.phone, b.code));
}

/** POST /api/auth/email/signin { email, password } */
export async function emailSignIn(req: Request, res: Response): Promise<void> {
  const b = parse(emailSignInBody, req.body, 'Enter your email and password.');
  res.json(await auth.signInWithEmail(b.email, b.password));
}

/** POST /api/auth/email/signup { email, password, redirectTo? } */
export async function emailSignUp(req: Request, res: Response): Promise<void> {
  const b = parse(emailSignUpBody, req.body, 'Enter your email and a password.');
  res.json(await auth.signUpWithEmail(b.email, b.password, b.redirectTo));
}

/** POST /api/auth/idtoken { provider: google|apple, idToken, nonce? } */
export async function idToken(req: Request, res: Response): Promise<void> {
  const b = parse(idTokenBody, req.body, 'Sign in with Google or Apple again.');
  res.json(await auth.signInWithIdToken(b.provider, b.idToken, b.nonce));
}

/** POST /api/auth/refresh { refreshToken } */
export async function refresh(req: Request, res: Response): Promise<void> {
  const b = parse(refreshBody, req.body, 'Your sign-in expired. Sign in again.');
  res.json(await auth.refresh(b.refreshToken));
}

/** POST /api/auth/signout (Bearer) */
export async function signOut(req: Request, res: Response): Promise<void> {
  if (!req.token) throw new HttpError(401, 'Sign in first.');
  res.json(await auth.signOut(req.token));
}

/** GET /api/auth/me (Bearer) */
export async function me(req: Request, res: Response): Promise<void> {
  res.json(await auth.me(db(req)));
}

/** POST /api/auth/onboarding (Bearer) { role, name, … } */
export async function onboarding(req: Request, res: Response): Promise<void> {
  const b = parse(onboardingBody, req.body, 'Check your details and try again.');
  if (!req.user) throw new HttpError(401, 'Sign in first.');
  res.json(await auth.completeOnboarding(db(req), req.user.id, b));
}

/** POST /api/auth/identity/sync (Bearer) */
export async function syncIdentity(req: Request, res: Response): Promise<void> {
  res.json(await auth.syncIdentity(db(req)));
}

/** POST /api/auth/email/link (Bearer) { email, password } */
export async function linkEmail(req: Request, res: Response): Promise<void> {
  const b = parse(linkEmailBody, req.body, 'Enter an email and a password.');
  if (!req.token) throw new HttpError(401, 'Sign in first.');
  res.json(await auth.linkEmail(req.token, b.email, b.password));
}

/** POST /api/auth/email/reset { email } — send a password-reset link. */
export async function resetPassword(req: Request, res: Response): Promise<void> {
  const b = parse(resetPasswordBody, req.body, 'Enter your email address.');
  res.json(await auth.resetPassword(b.email));
}

/** POST /api/auth/email/magic { email } — send a magic sign-in link. */
export async function magicLink(req: Request, res: Response): Promise<void> {
  const b = parse(magicLinkBody, req.body, 'Enter your email address.');
  res.json(await auth.sendMagicLink(b.email));
}

/**
 * GET /api/auth/callback — Supabase redirects here after confirming an email.
 * Forwards the hash fragments to the app's deep link so the mobile app picks
 * up the session.
 */
export function callback(req: Request, res: Response): void {
  const qs = new URLSearchParams(req.query as Record<string, string>).toString();
  res.redirect(`lineup://${qs ? `?${qs}` : ''}`);
}
