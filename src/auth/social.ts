/**
 * Signing in with Google, Facebook or Apple, through Supabase's OAuth with PKCE.
 *
 * Every account then confirms a mobile number by SMS, and an email when the
 * sign-in didn't bring one (Facebook accounts made with a phone number have
 * none). The server refuses a profile without both (signup_contact migration).
 * Players pick a username; no name is kept. The phone, email and Facebook
 * account are what keep one person to one account (claim_identity).
 *
 * Facebook is asked only for `public_profile` and `email` at sign-in, which
 * need no App Review. `user_friends` (friends who also use LineUp) is asked
 * for later, when someone connects Facebook to invite friends, and only once
 * Meta has approved it (features.facebookFriends).
 *
 * Setup (Supabase dashboard → Authentication):
 *   Providers → Google: a Google Cloud OAuth client (web) id and secret.
 *   Providers → Facebook: the Meta app's id and secret. In the Meta app's
 *     Facebook Login use case add `email`; add `user_friends` and submit it
 *     for App Review before turning features.facebookFriends on.
 *   Providers → Apple: Services ID, key and team id. iOS requires Sign in with
 *     Apple whenever another social sign-in is offered (guideline 4.8).
 *   Providers → Phone: an SMS provider for Bangladeshi numbers.
 *   Emails → Change email address: include {{ .Token }} so the 6-digit code
 *     we ask for is in the email. Only accounts with no email yet get here,
 *     so there's no old address to confirm.
 *   URL Configuration: add `lineup://auth` to the redirect URLs.
 */
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';

import { backendEnabled, problem, rpc, supabase } from '@/backend/client';
import { features } from '@/config/features';

export type Provider = 'google' | 'facebook' | 'apple';

/** Facebook's Graph API version for the friends list. */
const GRAPH = 'https://graph.facebook.com/v21.0';
/** At sign-in: no App Review needed. */
const FB_SIGN_IN = 'public_profile email';
/** When connecting Facebook to invite friends: friends who play, once Meta approves it. */
const FB_FRIENDS = features.facebookFriends ? `${FB_SIGN_IN} user_friends` : FB_SIGN_IN;
const scopesFor = (p: Provider) => (p === 'facebook' ? FB_SIGN_IN : p === 'google' ? 'openid email profile' : undefined);

WebBrowser.maybeCompleteAuthSession();

/** Returns the Facebook token when signing in with Facebook, to look up friends straight away. */
export async function signInWith(provider: Provider): Promise<{ ok: true; providerToken?: string } | { ok: false; error?: string }> {
  if (!backendEnabled || !supabase) return { ok: true };
  try {
    const redirectTo = Linking.createURL('auth');
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider,
      options: {
        redirectTo,
        skipBrowserRedirect: true,
        scopes: scopesFor(provider),
        // Lets someone with two Google accounts pick the right one.
        queryParams: provider === 'google' ? { prompt: 'select_account' } : undefined,
      },
    });
    if (error || !data.url) throw error ?? new Error('Couldn’t start sign-in.');
    const r = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
    if (r.type !== 'success') return { ok: false };
    const code = new URL(r.url).searchParams.get('code');
    if (!code) throw new Error(new URL(r.url).searchParams.get('error_description') ?? 'Sign-in didn’t finish.');
    const ex = await supabase.auth.exchangeCodeForSession(code);
    if (ex.error) throw ex.error;
    return { ok: true, providerToken: ex.data.session?.provider_token ?? undefined };
  } catch (e) {
    return { ok: false, error: problem(e) };
  }
}

/** Friends on LineUp from Facebook, added to your friends. Only once Meta approves `user_friends`. */
export async function addFriendsFromFacebook(token: string): Promise<number> {
  await rpc('link_facebook');
  if (!features.facebookFriends) return 0;
  const ids: string[] = [];
  let url: string | null = `${GRAPH}/me/friends?limit=500&access_token=${encodeURIComponent(token)}`;
  for (let page = 0; url && page < 10; page++) {
    const res: Response = await fetch(url);
    const body = (await res.json()) as { data?: { id: string }[]; paging?: { next?: string }; error?: { message: string } };
    if (!res.ok) throw new Error(body.error?.message ?? 'Facebook didn’t answer.');
    ids.push(...(body.data ?? []).map((f) => f.id));
    url = body.paging?.next ?? null;
  }
  return ids.length ? rpc<number>('add_facebook_friends', { ids }) : 0;
}

/**
 * Connect Facebook after signing in some other way (or again, to refresh
 * friends): links the identity, then looks up friends who play. This is where
 * `user_friends` is asked for, not at sign-in.
 */
export async function connectFacebookFriends(): Promise<{ found?: number; error?: string }> {
  if (!backendEnabled || !supabase) return { found: features.facebookFriends ? 4 : 0 };
  try {
    const redirectTo = Linking.createURL('auth');
    const { data, error } = await supabase.auth.linkIdentity({ provider: 'facebook', options: { redirectTo, skipBrowserRedirect: true, scopes: FB_FRIENDS } });
    if (error || !data.url) throw error ?? new Error('Couldn’t reach Facebook.');
    const r = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
    if (r.type !== 'success') return { error: 'Facebook wasn’t connected.' };
    const code = new URL(r.url).searchParams.get('code');
    if (!code) return { error: 'Facebook wasn’t connected.' };
    const ex = await supabase.auth.exchangeCodeForSession(code);
    if (ex.error) throw ex.error;
    const token = ex.data.session?.provider_token;
    return { found: token ? await addFriendsFromFacebook(token) : 0 };
  } catch (e) {
    return { error: problem(e) };
  }
}

/** Is this username free? Checked as you type. */
export async function usernameFree(name: string): Promise<boolean> {
  if (!backendEnabled) return !['rafi', 'nabil', 'tasnia', 'sakib'].includes(name.toLowerCase());
  return rpc<boolean>('username_free', { username: name });
}

/** Your username, with the friend who invited you, if any. */
export async function claimUsername(name: string, referral?: string | null) {
  if (!backendEnabled) return name.toLowerCase();
  return rpc<string>('claim_username', { username: name, referral: referral ?? null });
}

/* ---------- Your phone number, confirmed by SMS ---------- */

/** Adds a number to your account; Supabase texts a 6-digit code to it. `e164` like +8801712345678. */
export async function sendPhoneCode(e164: string): Promise<{ error?: string }> {
  if (!backendEnabled || !supabase) return {};
  const { error } = await supabase.auth.updateUser({ phone: e164 });
  return error ? { error: problem(error) } : {};
}

export async function confirmPhoneCode(e164: string, token: string): Promise<{ error?: string }> {
  if (!backendEnabled || !supabase) return /^\d{6}$/.test(token) ? {} : { error: 'Enter the 6-digit code.' };
  const { error } = await supabase.auth.verifyOtp({ phone: e164, token, type: 'phone_change' });
  if (error) return { error: problem(error) };
  // Owners and referees are matched by this number, so it goes on the profile too (never shown to players).
  try {
    await rpc('sync_phone');
  } catch (e) {
    return { error: problem(e) };
  }
  return {};
}

/* ---------- What sign-up still needs ---------- */

export type SignupNeeds = { phone: boolean; email: boolean };

/** Whether this account still has to confirm a phone number or an email. Demo: from the session. */
export async function signupNeeds(demo: { phone?: string; email?: string }): Promise<SignupNeeds> {
  if (!backendEnabled || !supabase) return { phone: !demo.phone, email: !demo.email };
  const rows = await rpc<SignupNeeds[]>('signup_needs');
  return rows[0] ?? { phone: true, email: true };
}

/** The email this sign-in came with, if any. */
export async function signedInEmail(): Promise<string | null> {
  if (!backendEnabled || !supabase) return null;
  const { data } = await supabase.auth.getUser();
  return data.user?.email || null;
}

/* ---------- Your email, confirmed by a code ---------- */

export const validEmail = (e: string) => /^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(e.trim());

/** Adds an email to your account; Supabase emails a 6-digit code to it. */
export async function sendEmailCode(email: string): Promise<{ error?: string }> {
  if (!backendEnabled || !supabase) return {};
  const { error } = await supabase.auth.updateUser({ email: email.trim().toLowerCase() });
  return error ? { error: problem(error) } : {};
}

export async function confirmEmailCode(email: string, token: string): Promise<{ error?: string }> {
  if (!backendEnabled || !supabase) return /^\d{6}$/.test(token) ? {} : { error: 'Enter the 6-digit code.' };
  const { error } = await supabase.auth.verifyOtp({ email: email.trim().toLowerCase(), token, type: 'email_change' });
  return error ? { error: problem(error) } : {};
}
