import type { Provider, SocialToken } from './social.types';

export type { Provider, SocialToken } from './social.types';

/**
 * The web preview has no native Google or Apple sheet. Live web sign-in goes
 * through Supabase OAuth redirects, which come with apps/web; until then the
 * live web preview offers phone and email, and the demo pretends.
 */
export async function providers(live: boolean): Promise<Provider[]> {
  return live ? [] : ['google', 'apple'];
}

export async function nativeSignIn(_provider: Provider): Promise<SocialToken | null> {
  throw new Error('Use your phone number or email to sign in here.');
}

export async function forgetSocial(): Promise<void> {}
