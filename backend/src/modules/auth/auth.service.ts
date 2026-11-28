/**
 * Auth business logic. Supabase Auth is the only identity provider: this
 * service starts and finishes sign-ins with it and hands the session back to
 * the caller, who keeps it and sends its access token as a Bearer on every
 * other request. It never mints tokens, hashes passwords or decides who
 * someone is (docs/AUTH.md). Profiles, roles and identity linking stay in SQL:
 * the profile insert runs as the caller under RLS, role can't be raised by
 * them (migration 008), and sync_my_identity() links a phone added later.
 *
 * The four v1 methods: phone OTP, email + password, Google, Apple (native ID
 * token). One human stays one profile across all of them.
 */
import type { AuthError, Session, SupabaseClient, User } from '@supabase/supabase-js';
import { env } from '../../config/env.js';
import { hasMailConfig, sendMail } from '../../lib/mail.js';
import * as tpl from '../../lib/mail-templates.js';
import { anonClient, asServer, authRest } from '../../lib/supabase.js';
import { HttpError } from '../../middleware/error.js';
import type { OnboardingBody } from './auth.schema.js';

/** Where confirmed-email links land: the app's deep link, or the backend's callback that redirects there. */
function authRedirect() {
  if (env.publicUrl) return `${env.publicUrl}/api/auth/callback`;
  return 'lineup://';
}

/** What a successful sign-in returns: the session to keep, and who it is. */
export type SignedIn = {
  session: Pick<Session, 'access_token' | 'refresh_token' | 'expires_at' | 'expires_in' | 'token_type'>;
  user: PublicUser;
};

export type PublicUser = { id: string; phone: string | null; email: string | null; providers: string[] };

function anon(): SupabaseClient {
  const c = anonClient();
  if (!c) throw new HttpError(503, "Sign-in isn't set up on this server yet.");
  return c;
}

const publicUser = (u: User): PublicUser => ({
  id: u.id,
  // Supabase stores phones without the "+".
  phone: u.phone ? (u.phone.startsWith('+') ? u.phone : `+${u.phone}`) : null,
  email: u.email ?? null,
  providers: Array.from(new Set((u.identities ?? []).map((i) => i.provider))),
});

function signedIn(session: Session | null, user: User | null, fallback = "Couldn't sign in."): SignedIn {
  if (!session || !user) throw new HttpError(401, fallback);
  const { access_token, refresh_token, expires_at, expires_in, token_type } = session;
  return { session: { access_token, refresh_token, expires_at, expires_in, token_type }, user: publicUser(user) };
}

/** Supabase's message, or a clearer one where we know what it means. */
function authProblem(e: AuthError | { message: string; status?: number }, rules: [RegExp, number, string][]): HttpError {
  for (const [re, status, msg] of rules) if (re.test(e.message)) return new HttpError(status, msg);
  const s = e.status && e.status >= 400 && e.status < 500 ? e.status : 400;
  return new HttpError(s, e.message || "Couldn't sign in.");
}

const RATE: [RegExp, number, string] = [/rate|frequency|seconds|too many/i, 429, 'Wait a minute before asking for another code.'];

/* ---------- Phone OTP ---------- */

/** Texts a one-time code. SMS costs money per send: the route is rate-limited. */
export async function sendOtp(phone: string): Promise<{ sent: true }> {
  const { error } = await anon().auth.signInWithOtp({ phone });
  if (error) throw authProblem(error, [RATE, [/sms|provider|phone.*(disabled|not enabled)/i, 503, "Text sign-in isn't switched on yet. Try email."]]);
  return { sent: true };
}

/** Finishes phone sign-in with the texted code. */
export async function verifyOtp(phone: string, code: string): Promise<SignedIn> {
  const { data, error } = await anon().auth.verifyOtp({ phone, token: code, type: 'sms' });
  if (error) throw authProblem(error, [RATE, [/expired|invalid/i, 401, 'That code is wrong or has expired. Ask for a new one.']]);
  return signedIn(data.session, data.user);
}

/* ---------- Email + password ---------- */

export async function signInWithEmail(email: string, password: string): Promise<SignedIn> {
  const { data, error } = await anon().auth.signInWithPassword({ email, password });
  if (error)
    throw authProblem(error, [
      [/invalid login|invalid credentials/i, 401, 'That email or password is wrong.'],
      [/not confirmed/i, 403, 'Confirm your email first. Check your inbox for the link.'],
      RATE,
    ]);
  return signedIn(data.session, data.user);
}

/**
 * Creates an email + password account. When SMTP is configured the server
 * generates the confirmation link itself (admin.generateLink) and sends the
 * branded email through our own mail service — Supabase never sends one.
 * Without SMTP it falls back to Supabase's built-in mailer.
 */
export async function signUpWithEmail(email: string, password: string, redirectTo?: string): Promise<SignedIn | { needsConfirmation: true }> {
  const redirect = redirectTo || authRedirect();
  const admin = hasMailConfig() ? asServer() : null;
  if (admin) {
    const { data, error } = await admin.auth.admin.generateLink({
      type: 'signup',
      email,
      password,
      options: { redirectTo: redirect },
    });
    if (error)
      throw authProblem(error, [
        [/already registered|already exists/i, 409, 'That email already has an account. Sign in instead.'],
        [/password/i, 400, 'Use a stronger password: at least 8 characters.'],
        RATE,
      ]);
    const link = data.properties?.action_link;
    if (link) await sendMail({ to: email, ...tpl.confirmEmail(link) });
    return { needsConfirmation: true };
  }
  const { data, error } = await anon().auth.signUp({ email, password, options: { emailRedirectTo: redirect } });
  if (error)
    throw authProblem(error, [
      [/already registered|already exists/i, 409, 'That email already has an account. Sign in instead.'],
      [/password/i, 400, 'Use a stronger password: at least 8 characters.'],
      RATE,
    ]);
  if (!data.session) return { needsConfirmation: true };
  return signedIn(data.session, data.user);
}

/* ---------- Google / Apple ---------- */

/**
 * Finishes a native Google or Apple sign-in. The device gets the provider's ID
 * token (a development build, not Expo Go); Supabase verifies it, so a client
 * can't assert an identity it doesn't hold.
 */
export async function signInWithIdToken(provider: 'google' | 'apple', idToken: string, nonce?: string): Promise<SignedIn> {
  const { data, error } = await anon().auth.signInWithIdToken({ provider, token: idToken, nonce });
  if (error)
    throw authProblem(error, [
      [/provider.*(disabled|not enabled)|unsupported provider/i, 503, `${provider === 'google' ? 'Google' : 'Apple'} sign-in isn't switched on yet.`],
      [/nonce|audience|expired|invalid/i, 401, "That sign-in didn't check out. Try again."],
    ]);
  return signedIn(data.session, data.user);
}

/* ---------- Session ---------- */

/** Swaps a refresh token for a fresh session. Each refresh token works once. */
export async function refresh(refreshToken: string): Promise<SignedIn> {
  const { data, error } = await anon().auth.refreshSession({ refresh_token: refreshToken });
  if (error) throw authProblem(error, [[/./, 401, 'Your sign-in expired. Sign in again.']]);
  return signedIn(data.session, data.user, 'Your sign-in expired. Sign in again.');
}

/** Ends this device's session on the server, so its refresh token stops working. */
export async function signOut(token: string): Promise<{ signedOut: true }> {
  anon(); // 503 when there's no auth server
  try {
    await authRest('/logout?scope=local', { method: 'POST', token });
  } catch (e) {
    // An already-expired or revoked token is signed out either way.
    if ((e as { status?: number }).status !== 401 && (e as { status?: number }).status !== 403) throw e;
  }
  return { signedOut: true };
}

/* ---------- Who am I ---------- */

const PROFILE_COLUMNS = 'id, role, name, handle, area, position, foot, bio, availability, looking_for, kit, number, photo_url, created_at';

/**
 * The signed-in person and their profile. `profile: null` means signed in but
 * not onboarded yet: the app sends them to onboarding.
 */
export async function me(db: SupabaseClient): Promise<{ user: PublicUser; profile: Record<string, unknown> | null }> {
  const { data, error } = await db.auth.getUser();
  if (error || !data.user) throw new HttpError(401, 'Your sign-in expired. Sign in again.');
  const { data: profile, error: pErr } = await db.from('profiles').select(PROFILE_COLUMNS).eq('id', data.user.id).maybeSingle();
  if (pErr) throw new HttpError(400, pErr.message);
  return { user: publicUser(data.user), profile: (profile as Record<string, unknown> | null) ?? null };
}

/* ---------- Onboarding → role ---------- */

/**
 * Writes the profile that turns a signed-in user into a usable account: role,
 * name, the card basics and the consent time. Idempotent: for someone already
 * onboarded it changes nothing (and can't change their role), so a retried
 * onboarding is safe. Runs as the caller, so RLS decides what they may write.
 */
export async function completeOnboarding(db: SupabaseClient, userId: string, p: OnboardingBody): Promise<{ created: boolean }> {
  const row = Object.fromEntries(
    Object.entries({ id: userId, terms_accepted_at: new Date().toISOString(), ...p }).filter(([, v]) => v !== undefined),
  );
  const { data, error } = await db.from('profiles').upsert(row, { onConflict: 'id', ignoreDuplicates: true }).select('id');
  if (error) throw new HttpError(400, error.message);
  const created = (data ?? []).length > 0;
  // The insert's own triggers copy the verified phone and link a referee invite.
  if (created && hasMailConfig()) {
    const { data: u } = await db.auth.getUser();
    if (u?.user?.email) sendMail({ to: u.user.email, ...tpl.welcome(p.name) }).catch(() => {});
  }
  return { created };
}

/* ---------- Identity linking (one human, many identities) ---------- */

/**
 * Copies a verified phone onto the profile and picks up a referee invite a
 * turf left under that number (sync_my_identity, migration 008). Safe to call
 * any time; the app calls it after linking a phone.
 */
export async function syncIdentity(db: SupabaseClient): Promise<{ synced: true }> {
  const { error } = await db.rpc('sync_my_identity');
  if (error) throw new HttpError(400, error.message);
  return { synced: true };
}

/**
 * Adds an email + password to an account made by phone or social. When SMTP is
 * configured the server generates the confirmation link and sends a branded
 * email; otherwise Supabase sends its own.
 */
export async function linkEmail(token: string, email: string, password: string): Promise<{ needsConfirmation: true }> {
  anon();
  try {
    await authRest('/user', { method: 'PUT', token, body: { email, password } });
  } catch (e) {
    const err = e as { message: string; status?: number };
    throw authProblem(err, [
      [/already|exists|registered/i, 409, 'That email is on another account.'],
      [/password/i, 400, 'Use a stronger password: at least 8 characters.'],
      RATE,
    ]);
  }
  if (hasMailConfig()) {
    const admin = asServer();
    if (admin) {
      const { data } = await admin.auth.admin.generateLink({
        type: 'email_change_new',
        email,
        newEmail: email,
        options: { redirectTo: authRedirect() },
      });
      const link = data?.properties?.action_link;
      if (link) await sendMail({ to: email, ...tpl.emailChange(link) });
    }
  }
  return { needsConfirmation: true };
}

/* ---------- Password reset ---------- */

/** Sends a password-reset link to the email via our SMTP, or Supabase's mailer. */
export async function resetPassword(email: string): Promise<{ sent: true }> {
  const redirect = authRedirect();
  const admin = hasMailConfig() ? asServer() : null;
  if (admin) {
    const { data, error } = await admin.auth.admin.generateLink({
      type: 'recovery',
      email,
      options: { redirectTo: redirect },
    });
    if (error) throw authProblem(error, [RATE]);
    const link = data.properties?.action_link;
    if (link) await sendMail({ to: email, ...tpl.passwordReset(link) });
    return { sent: true };
  }
  const { error } = await anon().auth.resetPasswordForEmail(email, { redirectTo: redirect });
  if (error) throw authProblem(error, [RATE]);
  return { sent: true };
}

/* ---------- Magic link ---------- */

/** Sends a one-click sign-in link to the email. */
export async function sendMagicLink(email: string): Promise<{ sent: true }> {
  const redirect = authRedirect();
  const admin = hasMailConfig() ? asServer() : null;
  if (admin) {
    const { data, error } = await admin.auth.admin.generateLink({
      type: 'magiclink',
      email,
      options: { redirectTo: redirect },
    });
    if (error) throw authProblem(error, [RATE]);
    const link = data.properties?.action_link;
    if (link) await sendMail({ to: email, ...tpl.magicLink(link) });
    return { sent: true };
  }
  const { error } = await anon().auth.signInWithOtp({ email, options: { emailRedirectTo: redirect } });
  if (error) throw authProblem(error, [RATE]);
  return { sent: true };
}
