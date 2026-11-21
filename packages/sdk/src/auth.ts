import type { Provider, Session, SupabaseClient } from '@supabase/supabase-js';

/**
 * Auth, wrapped once so every surface signs in the same way. These are thin,
 * store-free helpers over supabase-js that take the caller's client, so the
 * mobile app and the web app share them (docs/AUTH.md). Platform differences —
 * where the session is stored, how a native Google/Apple token is obtained, the
 * web redirect URL — are injected by the caller, never branched in here.
 *
 * The four sign-in methods in v1: phone OTP, email + password, Google and Apple.
 * A person is one profile across all of them: a linked identity is the same
 * auth.uid(), so the `profiles` row never forks. After linking a phone to an
 * account made another way, call syncIdentity() so the verified number lands on
 * the profile (and links a referee a turf added under it).
 */

/** +880 and the 10 digits after the leading 0. */
export const e164 = (digits: string) => `+880${digits.replace(/\D/g, '').slice(-10)}`;

/** The current signed-in session, or null. */
export async function getSession(client: SupabaseClient): Promise<Session | null> {
  const { data } = await client.auth.getSession();
  return data.session ?? null;
}

/** The current signed-in session, or null. (Named per docs/AUTH.md.) */
export const currentSession = getSession;

/** Runs the callback whenever the sign-in changes. Returns an unsubscribe. */
export function onAuthChange(client: SupabaseClient, cb: (session: Session | null) => void): () => void {
  const { data } = client.auth.onAuthStateChange((_event, session) => cb(session));
  return () => data.subscription.unsubscribe();
}

/* ---------- Phone OTP ---------- */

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

/* ---------- Email + password ---------- */

/** Email + password sign-in. */
export async function signInWithEmail(client: SupabaseClient, email: string, password: string): Promise<void> {
  const { error } = await client.auth.signInWithPassword({ email, password });
  if (error) throw new Error(/invalid login/i.test(error.message) ? 'That email or password is wrong.' : error.message);
}

/**
 * Create an email + password account. Returns whether the inbox still needs a
 * confirmation click: on a hosted project with confirmations on there is no
 * session yet, so the app shows a "check your email" screen.
 */
export async function signUpWithEmail(
  client: SupabaseClient,
  email: string,
  password: string,
  emailRedirectTo?: string,
): Promise<{ needsConfirmation: boolean }> {
  const { data, error } = await client.auth.signUp({ email, password, options: { emailRedirectTo } });
  if (error) throw new Error(/already registered/i.test(error.message) ? 'That email already has an account. Sign in instead.' : error.message);
  return { needsConfirmation: !data.session };
}

/* ---------- Google / Apple ---------- */

/**
 * Finish a native Google or Apple sign-in. The app obtains the provider ID
 * token on the device (a development build, not Expo Go) and hands it here to
 * exchange for a Supabase session — the token is verified server-side, so a
 * client can't assert an identity it doesn't hold.
 */
export async function signInWithProvider(
  client: SupabaseClient,
  provider: 'google' | 'apple',
  idToken: string,
  nonce?: string,
): Promise<void> {
  const { error } = await client.auth.signInWithIdToken({ provider, token: idToken, nonce });
  if (error) throw new Error(error.message);
}

/**
 * Start a redirect-based OAuth sign-in (the web path). Returns the URL to send
 * the browser to; the caller completes it at its /auth/callback route.
 */
export async function signInWithOAuth(client: SupabaseClient, provider: Provider, redirectTo?: string): Promise<string | null> {
  const { data, error } = await client.auth.signInWithOAuth({ provider, options: { redirectTo } });
  if (error) throw new Error(error.message);
  return data?.url ?? null;
}

/* ---------- Identity linking (one human, many identities) ---------- */

/**
 * Add an OAuth identity (Google/Apple) to the signed-in account, keeping one
 * profile. Returns the redirect URL for the web flow, or null on native.
 * Manual linking must be enabled on the Supabase project.
 */
export async function linkIdentity(client: SupabaseClient, provider: Provider, redirectTo?: string): Promise<string | null> {
  const { data, error } = await client.auth.linkIdentity({ provider, options: { redirectTo } });
  if (error) throw new Error(error.message);
  return data?.url ?? null;
}

/**
 * Add an email + password to an account made by phone or social. Triggers an
 * email-change confirmation; the account stays the same person.
 */
export async function linkEmail(client: SupabaseClient, email: string, password: string): Promise<void> {
  const { error } = await client.auth.updateUser({ email, password });
  if (error) throw new Error(error.message);
}

/**
 * Copy the verified phone onto your profile after you link it, and pick up a
 * referee invite a turf left under that number. Calls the sync_my_identity()
 * database function (migration 008).
 */
export async function syncIdentity(client: SupabaseClient): Promise<void> {
  const { error } = await client.rpc('sync_my_identity');
  if (error) throw new Error(error.message);
}

/* ---------- Onboarding → role ---------- */

/** The columns onboarding sets on a new profile. `role` is chosen once, here. */
export interface OnboardProfile {
  role: 'player' | 'owner' | 'referee';
  name: string;
  area?: string | null;
  position?: string | null;
  foot?: string | null;
  availability?: string[];
  kit?: string | null;
  number?: number | null;
}

/**
 * Write the profile that turns a signed-in auth user into a usable account:
 * role, name and the consent timestamp. Idempotent — a second call for an
 * account that already onboarded does nothing (it can't change your role), so a
 * retried or re-run onboarding is safe.
 */
export async function completeOnboarding(client: SupabaseClient, profile: OnboardProfile): Promise<void> {
  const { data } = await client.auth.getUser();
  const id = data.user?.id;
  if (!id) throw new Error('Sign in first.');
  const row = { id, terms_accepted_at: new Date().toISOString(), ...profile };
  const { error } = await client.from('profiles').upsert(row, { onConflict: 'id', ignoreDuplicates: true });
  if (error) throw new Error(error.message);
}

/* ---------- Sign out ---------- */

/** Sign out on this device. */
export async function signOut(client: SupabaseClient): Promise<void> {
  const { error } = await client.auth.signOut();
  if (error) throw new Error(error.message);
}
