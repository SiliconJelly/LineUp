/**
 * Shared plumbing for the app's data modules (identity, turfs, matchmaking,
 * games, shop, wallet, world): validate the request, act as the caller, and
 * turn a database refusal into the right status with its own words.
 *
 * Every call here runs as the signed-in person (userDb), so row level
 * security and the tested SQL functions decide what they may read and do.
 * Nothing in this file widens that.
 */
import type { Request, Response } from 'express';
import type { PostgrestError, SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { userDb } from '../middleware/auth.js';
import { HttpError } from '../middleware/error.js';

/** The first readable message zod found, for the `{ error }` reply. */
export function firstIssue(e: z.ZodError, fallback: string): string {
  const msg = e.issues[0]?.message;
  // zod's own defaults ("Invalid input…") aren't written for people; ours are.
  return msg && !/^(Invalid|Required|Expected|Too (small|big))/i.test(msg) ? msg : fallback;
}

export function parse<T extends z.ZodType>(schema: T, input: unknown, fallback: string): z.infer<T> {
  const r = schema.safeParse(input);
  if (!r.success) throw new HttpError(400, firstIssue(r.error, fallback));
  return r.data;
}

/** The caller's own database client. requireUser runs first, so a missing one means no sign-in. */
export function callerDb(req: Request): SupabaseClient {
  const d = userDb(req);
  if (!d) throw new HttpError(401, 'Sign in first.');
  return d;
}

/** The verified caller's auth user id (set by requireUser). */
export function callerId(req: Request): string {
  const id = req.user?.id;
  if (!id) throw new HttpError(401, 'Sign in first.');
  return id;
}

/** Postgres's own wording, as opposed to a message one of our functions raised. */
const BUILT_IN_DENIAL = /row-level security|permission denied/i;
const BUILT_IN_DUPLICATE = /^duplicate key value/i;

/**
 * A database refusal as an HTTP error. SQL functions raise messages written
 * for people, often with a standard code ("List or claim the turf first" is
 * 42501); those go back word for word. Only Postgres's built-in wording, and
 * sign-in failures, are swapped for plain words.
 */
export function dbError(e: Pick<PostgrestError, 'message' | 'code'>): HttpError {
  const code = e.code ?? '';
  const msg = e.message ?? '';
  if (code === 'PGRST301' || code === 'PGRST303' || /JWT/i.test(msg)) return new HttpError(401, 'Your sign-in expired. Sign in again.');
  if (BUILT_IN_DENIAL.test(msg)) return new HttpError(403, "You don't have access to that.");
  if (code === '42501') return new HttpError(403, msg || "You don't have access to that.");
  if (code === '23505') return new HttpError(409, BUILT_IN_DUPLICATE.test(msg) || !msg ? "That's already there." : msg);
  return new HttpError(400, msg || "That didn't work. Try again.");
}

/** Calls a SQL function as the caller and returns its result, or throws its message. */
export async function rpc<T = unknown>(db: SupabaseClient, fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await db.rpc(fn, args);
  if (error) throw dbError(error);
  return data as T;
}

/** A query's rows, or its error as an HTTP error. */
export function rows<T>(r: { data: T[] | null; error: PostgrestError | null }): T[] {
  if (r.error) throw dbError(r.error);
  return r.data ?? [];
}

/** Throws a write's error, if it had one. */
export function done(r: { error: PostgrestError | null }): void {
  if (r.error) throw dbError(r.error);
}

/** What a handler gets: the caller's client, their id, and the validated input. */
export type Ctx<I> = { db: SupabaseClient; uid: string; input: I; req: Request };

/**
 * A thin controller: validates the body, query and path params (merged, path
 * params win) against `schema`, calls the service, and sends what it returns,
 * or `{ ok: true }` when it returns nothing.
 */
export function handle<S extends z.ZodType>(schema: S, fallback: string, fn: (ctx: Ctx<z.infer<S>>) => Promise<unknown>) {
  return async (req: Request, res: Response): Promise<void> => {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const input = parse(schema, { ...req.query, ...body, ...req.params }, fallback);
    const out = await fn({ db: callerDb(req), uid: callerId(req), input, req });
    res.json(out ?? { ok: true });
  };
}

/* ---------- Shared request pieces ---------- */

/** A record id: turf, booking, lobby, game, chat… (text in the database). */
export const id = z.string().trim().min(1).max(120);
/** A person: their auth user id. */
export const personId = z.string().uuid("That person couldn't be found.");
/** A night, as the app's nightKey() gives it (YYYY-MM-DD, the evening that started it). */
export const night = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Pick a night.');
export const hour = z.coerce.number().int().min(0).max(23);
export const lat = z.number().min(-90).max(90);
export const lng = z.number().min(-180).max(180);
// LineUp is cashless: 'Cash' stays in the database enum for old records but is never taken.
export const payMethod = z.enum(['bKash', 'Nagad', 'Rocket', 'Card', 'Bank', 'Bangla QR', 'LineUp wallet'], { message: 'LineUp is cashless. Pay with bKash, Nagad, Rocket, a card, a bank or Bangla QR.' });
export const paymentPurpose = z.enum(['booking', 'membership', 'entry', 'desk', 'topup', 'share']);
export const taka = z.number().int().min(0).max(1_000_000);
