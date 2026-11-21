/**
 * Signing in, for the screens: phone code, email + password, Google, Apple,
 * and adding email to an account. Each works in both modes (docs/AUTH.md):
 *
 * - Live: every sign-in goes through the backend (`/api/auth`), which starts
 *   and finishes it with Supabase Auth. The session it returns is kept by
 *   supabase-js on this phone (storage, refresh), because the rest of live
 *   mode still calls Supabase directly as this person until it moves behind
 *   the backend. BackendBridge hears the sign-in and loads everything.
 * - Demo: nothing leaves the phone. Any number and code, any email and
 *   password, and a pretend Google/Apple sheet sign you in.
 */
import { api } from '@/backend/api';
import { backendEnabled, db, problem, supabase } from '@/backend/client';
import { prettyPhone } from '@/components/otp';
import { useLineUp } from '@/store/useLineUp';

import { forgetSocial, nativeSignIn, providers, type Provider } from './social';

export type { Provider } from './social';

type SignedIn = { session: { access_token: string; refresh_token: string }; user: { id: string; email: string | null } };

/** +880 and the 10 digits after the leading 0. */
const e164 = (digits: string) => `+880${digits.replace(/\D/g, '').slice(-10)}`;

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Demo: the "signed in" moment lands just after the screen shows it worked. */
const demoSignIn = (who: { phone?: string; email?: string }) => setTimeout(() => useLineUp.getState().signIn(who), 450);

/** Keeps the session the backend handed back. supabase-js stores and refreshes it. */
async function keep(r: SignedIn) {
  const { error } = await db().auth.setSession({ access_token: r.session.access_token, refresh_token: r.session.refresh_token });
  if (error) throw new Error(problem(error));
}

/* ---------- A name to start onboarding with ---------- */

let suggested = '';
/** The name Google or Apple shared at sign-in (Apple only does once), or ''. */
export const suggestedName = () => suggested;

/* ---------- Phone ---------- */

/** Texts a sign-in code (POST /api/auth/otp, rate-limited there). */
export async function sendCode(digits: string): Promise<void> {
  if (!backendEnabled) return wait(650);
  await api('/api/auth/otp', { body: { phone: e164(digits) }, token: null });
}

/** Signs in with the texted code. */
export async function verifyCode(digits: string, code: string): Promise<void> {
  if (!backendEnabled) {
    await wait(500);
    demoSignIn({ phone: prettyPhone(digits) });
    return;
  }
  await keep(await api<SignedIn>('/api/auth/otp/verify', { body: { phone: e164(digits), code }, token: null }));
}

/* ---------- Email ---------- */

/** Signs in with an email and password. */
export async function emailSignIn(email: string, password: string): Promise<void> {
  if (!backendEnabled) {
    await wait(500);
    demoSignIn({ email: email.trim().toLowerCase() });
    return;
  }
  await keep(await api<SignedIn>('/api/auth/email/signin', { body: { email, password }, token: null }));
}

/**
 * Makes an account with an email and password. `'confirm'` means the project
 * asks people to confirm their email first: they open the link, then sign in.
 */
export async function emailSignUp(email: string, password: string): Promise<'signedIn' | 'confirm'> {
  if (!backendEnabled) {
    await wait(600);
    demoSignIn({ email: email.trim().toLowerCase() });
    return 'signedIn';
  }
  const r = await api<SignedIn | { needsConfirmation: true }>('/api/auth/email/signup', { body: { email, password }, token: null });
  if ('needsConfirmation' in r) return 'confirm';
  await keep(r);
  return 'signedIn';
}

/* ---------- Google / Apple ---------- */

/** Which of Google and Apple this phone offers. */
export const socialProviders = () => providers(backendEnabled);

/**
 * Signs in with Google or Apple on the phone. The provider's signed ID token
 * goes to the backend, and Supabase checks it, so the phone can't claim to
 * be someone it isn't. Returns false if the person closed the sheet.
 */
export async function socialSignIn(provider: Provider): Promise<boolean> {
  if (!backendEnabled) {
    await wait(400);
    demoSignIn({ email: provider === 'google' ? 'you@gmail.com' : 'you@privaterelay.appleid.com' });
    return true;
  }
  const t = await nativeSignIn(provider);
  if (!t) return false;
  suggested = t.name ?? '';
  await keep(await api<SignedIn>('/api/auth/idtoken', { body: { provider, idToken: t.idToken, nonce: t.nonce }, token: null }));
  return true;
}

/* ---------- One person, many ways in ---------- */

/**
 * Adds email + password sign-in to the account you're signed in to. Live, the
 * address is added once you open the link Supabase emails; you stay the same
 * person, with the same card, wallet and history.
 */
export async function linkEmail(email: string, password: string): Promise<'added' | 'confirm'> {
  const address = email.trim().toLowerCase();
  if (!backendEnabled) {
    await wait(500);
    useLineUp.setState((s) => (s.session ? { session: { ...s.session, email: address } } : s));
    return 'added';
  }
  await api('/api/auth/email/link', { body: { email: address, password } });
  return 'confirm';
}

/* ---------- Sign out ---------- */

/**
 * Signs out on this phone: the backend revokes this session's refresh token,
 * then the stored session is dropped (supabase-js's local sign-out, which
 * also tells BackendBridge). Signing out never fails from the person's side.
 */
export async function signOutHere(): Promise<void> {
  suggested = '';
  await forgetSocial();
  if (!backendEnabled) return;
  await api('/api/auth/signout').catch(() => {});
  await supabase?.auth.signOut({ scope: 'local' }).catch(() => {});
}
