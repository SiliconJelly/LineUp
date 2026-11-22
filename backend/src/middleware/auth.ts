/**
 * Auth middleware. Identity is Supabase's: the client sends the Supabase JWT as
 * a Bearer token, and we verify it with Supabase. A verified request carries a
 * user-scoped Supabase client, so the tested RLS policies and SQL functions
 * enforce that user's own permissions — the server never widens them.
 */
import type { NextFunction, Request, Response } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import { env } from '../config/env.js';
import { Jwks, verifyJwt, type Verdict } from '../lib/jwt.js';
import { clientForToken, serverBackend } from '../lib/supabase.js';

/** The Bearer token on a request, or null. */
export function bearer(req: Request): string | null {
  const h = req.headers.authorization;
  return h && h.startsWith('Bearer ') ? h.slice('Bearer '.length) : null;
}

/** Attaches req.token without requiring it (for routes that work signed-out too). */
export function attachToken(req: Request, _res: Response, next: NextFunction): void {
  req.token = bearer(req);
  next();
}

let jwks: Jwks | null = null;
/** The project's signing keys (src/lib/jwt.ts), or null with no database configured. */
function projectKeys(): Jwks | null {
  if (!env.supabase.url) return null;
  jwks ??= new Jwks(env.supabase.jwksUrl || `${env.supabase.url}/auth/v1/.well-known/jwks.json`);
  return jwks;
}

/** Checks a token against the project's signing keys. Exported for tests. */
export async function checkToken(token: string): Promise<Verdict> {
  const keys = projectKeys();
  if (!keys) return { status: 'unknown', reason: 'no-keys' };
  return verifyJwt(token, keys, { issuer: `${env.supabase.url}/auth/v1` });
}

/**
 * Runs on every request, never refuses one: if it carries a token that our
 * project signed and that hasn't expired, req.user is set. Rate limits then
 * count per person, not per IP (many players share a mobile carrier's IP),
 * and requireUser needn't ask Supabase Auth.
 */
export async function identify(req: Request, _res: Response, next: NextFunction): Promise<void> {
  const token = bearer(req);
  if (!token || !serverBackend()) return next();
  req.token = token;
  req.verdict = await checkToken(token);
  if (req.verdict.status === 'valid') req.user = { id: req.verdict.claims.sub };
  next();
}

/**
 * Requires a valid signed-in user and attaches req.user. A token our
 * project signed is checked here (identify); anything we can't check
 * ourselves goes to Supabase Auth. Routes that need the caller's own DB
 * access build a client with userDb(req).
 */
export async function requireUser(req: Request, res: Response, next: NextFunction): Promise<void> {
  if (!serverBackend()) {
    res.status(503).json({ error: 'This server has no database configured.' });
    return;
  }
  if (req.user && req.verdict?.status === 'valid') return next();
  if (req.verdict?.status === 'invalid') {
    res.status(401).json({ error: req.verdict.reason === 'expired' ? 'Your sign-in expired. Sign in again.' : 'Sign in again.' });
    return;
  }
  return requireUserStrict(req, res, next);
}

/**
 * Requires a signed-in user, asking Supabase Auth itself, so a session ended
 * elsewhere is refused at once. For signing out, the account's own sign-in
 * methods, and deleting the account.
 */
export async function requireUserStrict(req: Request, res: Response, next: NextFunction): Promise<void> {
  if (!serverBackend()) {
    res.status(503).json({ error: 'This server has no database configured.' });
    return;
  }
  const token = bearer(req);
  const db = clientForToken(token);
  if (!db) {
    res.status(401).json({ error: 'Sign in first.' });
    return;
  }
  const { data, error } = await db.auth.getUser();
  if (error || !data.user) {
    res.status(401).json({ error: 'Your sign-in expired. Sign in again.' });
    return;
  }
  req.token = token;
  req.user = { id: data.user.id };
  next();
}

/**
 * Requires a Bearer token but doesn't verify it here. For hot routes (the app
 * polls an order every couple of seconds) whose every database call runs as
 * the caller through userDb(req): PostgREST checks the JWT and RLS applies,
 * so a bad token reads nothing. Never use it for a route that reaches the
 * database as the server (asServer) on the caller's say-so — use requireUser.
 */
export function requireToken(req: Request, res: Response, next: NextFunction): void {
  if (!serverBackend()) {
    res.status(503).json({ error: 'This server has no database configured.' });
    return;
  }
  const token = bearer(req);
  if (!token) {
    res.status(401).json({ error: 'Sign in first.' });
    return;
  }
  req.token = token;
  next();
}

/** A Supabase client scoped to the request's caller, or null if not signed in. */
export function userDb(req: Request): SupabaseClient | null {
  return clientForToken(req.token ?? bearer(req));
}
