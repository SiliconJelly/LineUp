/**
 * Auth middleware. Identity is Supabase's: the client sends the Supabase JWT as
 * a Bearer token, and we verify it with Supabase. A verified request carries a
 * user-scoped Supabase client, so the tested RLS policies and SQL functions
 * enforce that user's own permissions — the server never widens them.
 */
import type { NextFunction, Request, Response } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import { clientForToken, serverBackend } from '../lib/supabase';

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

/**
 * Requires a valid signed-in user. Verifies the JWT with Supabase and attaches
 * req.user. Routes that need the caller's own DB access read req.token and build
 * a client with userDb(req).
 */
export async function requireUser(req: Request, res: Response, next: NextFunction): Promise<void> {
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
