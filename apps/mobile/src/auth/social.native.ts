import * as AppleAuthentication from 'expo-apple-authentication';
import * as Crypto from 'expo-crypto';

import type { Provider, SocialToken } from './social.types';

export type { Provider, SocialToken } from './social.types';

const webClientId = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID ?? '';
const iosClientId = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID || undefined;

type GoogleModule = typeof import('@react-native-google-signin/google-signin');
let google: GoogleModule | null = null;

/**
 * The Google module is native code: it isn't in Expo Go, and loading it there
 * throws. It's loaded on first use so the rest of the app still runs.
 */
async function loadGoogle(): Promise<GoogleModule> {
  if (google) return google;
  try {
    const g = await import('@react-native-google-signin/google-signin');
    g.GoogleSignin.configure({ webClientId, iosClientId });
    google = g;
    return g;
  } catch {
    throw new Error('Google sign-in needs the LineUp app build, not Expo Go. Use your phone number or email instead.');
  }
}

/**
 * The ways this phone can sign in besides phone and email. Apple only where
 * the system offers it (iOS). Google once the build has its client id; the
 * offline demo pretends either way.
 */
export async function providers(live: boolean): Promise<Provider[]> {
  const out: Provider[] = [];
  if (!live || webClientId) out.push('google');
  if (await AppleAuthentication.isAvailableAsync().catch(() => false)) out.push('apple');
  return out;
}

/**
 * Asks Google or Apple who this is, on the phone itself. Returns their signed
 * ID token for the backend to check with Supabase, or null if the person
 * closed the sheet.
 */
export async function nativeSignIn(provider: Provider): Promise<SocialToken | null> {
  return provider === 'apple' ? apple() : googleSignIn();
}

async function apple(): Promise<SocialToken | null> {
  // Apple gets the hash; Supabase gets the raw nonce and checks they match.
  const nonce = Crypto.randomUUID();
  const hashed = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, nonce);
  try {
    const c = await AppleAuthentication.signInAsync({
      requestedScopes: [AppleAuthentication.AppleAuthenticationScope.FULL_NAME, AppleAuthentication.AppleAuthenticationScope.EMAIL],
      nonce: hashed,
    });
    if (!c.identityToken) throw new Error('Apple didn’t confirm who you are. Try again.');
    // Apple shares your name only the first time; it starts your profile.
    const name = [c.fullName?.givenName, c.fullName?.familyName].filter(Boolean).join(' ');
    return { idToken: c.identityToken, nonce, name: name || undefined };
  } catch (e) {
    if ((e as { code?: string }).code === 'ERR_REQUEST_CANCELED') return null;
    throw e;
  }
}

async function googleSignIn(): Promise<SocialToken | null> {
  const g = await loadGoogle();
  try {
    await g.GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
    const r = await g.GoogleSignin.signIn();
    if (!g.isSuccessResponse(r)) return null;
    if (!r.data.idToken) throw new Error('Google didn’t confirm who you are. Try again.');
    return { idToken: r.data.idToken, name: r.data.user.name ?? undefined };
  } catch (e) {
    if (g.isErrorWithCode(e)) {
      if (e.code === g.statusCodes.SIGN_IN_CANCELLED || e.code === g.statusCodes.IN_PROGRESS) return null;
      if (e.code === g.statusCodes.PLAY_SERVICES_NOT_AVAILABLE) throw new Error('Update Google Play services on this phone, then try again.');
    }
    throw e;
  }
}

/** After signing out, the next Google sign-in asks which account again. */
export async function forgetSocial(): Promise<void> {
  await google?.GoogleSignin.signOut().catch(() => null);
}
