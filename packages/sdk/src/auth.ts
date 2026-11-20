import type { Session, SupabaseClient } from '@supabase/supabase-js';

/**
 * Auth, wrapped once so every surface signs in the same way. These are thin,
 * store-free helpers over supabase-js that take the caller's client, so the
 * mobile app and the web app share them. The fuller auth slice
 * (email/password, Google/Apple, identity linking, onboarding → role) lands in
 * the auth module PR; this is the seed Day 1 needs for the web authed page.
 */

/** +880 and the 10 digits after the leading 0. */
export const e164 = (digits: string) => `+880${digits.replace(/\D/g, '').slice(-10)}`;

/** The current signed-in session, or null. */
export async function getSession(client: SupabaseClient): Promise<Session | null> {
  const { data } = await client.auth.getSession();
  return data.session ?? null;
}

/** Runs the callback whenever the sign-in changes. Returns an unsubscribe. */
export function onAuthChange(client: SupabaseClient, cb: (session: Session | null) => void): () => void {
  const { data } = client.auth.onAuthStateChange((_event, session) => cb(session));
  return () => data.subscription.unsubscribe();
}

/** Start phone sign-in: texts a one-time code. */
export async function signInWithPhone(client: SupabaseClient, digits: string): Promise<void> {
  const { error } = await client.auth.signInWithOtp({ phone: e164(digits) });
  if (error) throw new Error(/rate|frequency|seconds/i.test(error.message) ? 'Wait a minute before asking for another code.' : error.message);
}

/** Finish phone sign-in with the texted code. */
export async function verifyPhoneOtp(client: SupabaseClient, digits: string, token: string): Promise<void> {
  const { data, error } = await client.auth.verifyOtp({ phone: e164(digits), token, type: 'sms' });
  if (error || !data.user) throw new Error(/expired|invalid/i.test(error?.message ?? '') ? 'That code is wrong or has expired. Ask for a new one.' : (error?.message ?? 'Couldn’t sign in.'));
}

/** Email + password sign-in. */
export async function signInWithEmail(client: SupabaseClient, email: string, password: string): Promise<void> {
  const { error } = await client.auth.signInWithPassword({ email, password });
  if (error) throw new Error(error.message);
}

/** Sign out on this device. */
export async function signOut(client: SupabaseClient): Promise<void> {
  const { error } = await client.auth.signOut();
  if (error) throw new Error(error.message);
}
