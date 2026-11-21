import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { signInWith, type Provider } from '@/auth/social';
import { backendEnabled } from '@/backend/client';
import { WELCOME_CREDIT } from '@/booking/rules';
import { useBook } from '@/booking/useBook';
import { Backdrop } from '@/components/backdrop';
import { Wordmark } from '@/components/brand';
import { HeroCluster } from '@/components/hero';
import { Checkbox, Icon, tap, Txt } from '@/components/ui';
import { useLineUp } from '@/store/useLineUp';
import { themed } from '@/theme/scheme';
import { color, font, radius, space } from '@/theme/tokens';

const BRAND: Record<Provider, { label: string; icon: 'google' | 'facebook' | 'apple'; bg: string; ink: string }> = {
  google: { label: 'Continue with Google', icon: 'google', bg: '#FFFFFF', ink: '#1F1F1F' },
  facebook: { label: 'Continue with Facebook', icon: 'facebook', bg: '#1877F2', ink: '#FFFFFF' },
  apple: { label: 'Continue with Apple', icon: 'apple', bg: '', ink: '' },
};

/** A sign-in button in the provider's own colours, as their brand rules ask. */
function ProviderButton({ provider, onPress, busy, disabled }: { provider: Provider; onPress: () => void; busy: boolean; disabled: boolean }) {
  const b = BRAND[provider];
  // Apple's follows the theme: white on dark, black on light.
  const bg = b.bg || color.ink;
  const ink = b.ink || color.bg;
  const label = b.label;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled, busy }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.provider, { backgroundColor: bg }, provider === 'google' && styles.google, disabled && { opacity: 0.5 }, pressed && { transform: [{ scale: 0.98 }] }]}>
      {busy ? <ActivityIndicator color={ink} /> : <Icon name={b.icon} size={22} tint={provider === 'google' ? '#4285F4' : ink} />}
      <Txt style={[styles.providerText, { color: ink }]}>{label}</Txt>
    </Pressable>
  );
}

/**
 * Signing in: what LineUp is, then one tap with Google, Facebook or Apple. No
 * password. Next you confirm your mobile number (and an email, if the sign-in
 * didn't bring one), then pick a username.
 */
export default function Welcome() {
  const insets = useSafeAreaInsets();
  const agreedAt = useLineUp((s) => s.agreedAt);
  const agree = useLineUp((s) => s.agreeTerms);
  const signIn = useLineUp((s) => s.signIn);
  const referredBy = useBook((s) => s.referredBy);
  const invite = useBook((s) => s.pendingInvite);
  const [busy, setBusy] = useState<Provider | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Apple sign-in is required on iOS next to Google and Facebook, and works on the web too.
  const providers: Provider[] = Platform.OS === 'android' ? ['google', 'facebook'] : ['google', 'facebook', 'apple'];

  const go = async (p: Provider) => {
    if (!agreedAt) return setError('Tick the box to agree to the terms and privacy policy.');
    setError(null);
    setBusy(p);
    const r = await signInWith(p);
    if (!r.ok) {
      setBusy(null);
      if (r.error) setError(r.error);
      return;
    }
    tap('success');
    if (backendEnabled) {
      // BackendBridge hears the sign-in and loads your account. Facebook friends who play come with it.
      if (r.providerToken) {
        import('@/auth/social').then(({ addFriendsFromFacebook }) => addFriendsFromFacebook(r.providerToken!).catch(() => {}));
      }
      return;
    }
    // Demo: signed in as a new player. Google and Apple bring an email; a
    // Facebook account may not, so the demo asks for one.
    if (p === 'facebook') useBook.getState().connectFacebook();
    setTimeout(() => {
      signIn('');
      const s = useLineUp.getState().session;
      if (s && p !== 'facebook') useLineUp.setState({ session: { ...s, email: p === 'google' ? 'you@gmail.com' : 'you@privaterelay.appleid.com' } });
    }, 350);
  };

  return (
    <View style={{ flex: 1, backgroundColor: color.bg }}>
      <Backdrop intensity={1.25} />
      <View style={[styles.wrap, { paddingTop: insets.top + space.md, paddingBottom: insets.bottom + space.lg }]}>
        <View style={styles.brand}>
          <Wordmark size={28} />
        </View>
        <HeroCluster
          height={300}
          items={[
            { kind: 'ball', x: 0.5, y: 0.48, size: 150, depth: 1.1 },
            { kind: 'shirt', x: 0.14, y: 0.2, size: 74, depth: 0.7, tone: 'coral', rotate: -14 },
            { kind: 'whistle', x: 0.86, y: 0.18, size: 64, depth: 1.6, rotate: 12 },
            { kind: 'cone', x: 0.12, y: 0.74, size: 66, depth: 0.9, rotate: -8 },
            { kind: 'pin', x: 0.86, y: 0.72, size: 58, depth: 1.4, tone: 'teal' },
          ]}
          chips={[
            { icon: 'account-group-outline', text: 'Split with friends', x: 0.02, y: 0.46, tint: '#090A09' },
            { icon: 'tag-outline', text: `৳${WELCOME_CREDIT} sign-up bonus`, x: 0.56, y: 0.9, tint: '#3F6B00' },
          ]}
        />
        <View style={{ gap: space.sm }}>
          <Txt accessibilityRole="header" style={styles.hero}>
            Book the pitch. Split it with the squad.
          </Txt>
          <Txt v="dim" style={{ fontSize: 17, lineHeight: 25 }}>
            Pick a slot, send the link, everyone pays their share. No team? Kickoff puts you in one.
          </Txt>
        </View>
        {referredBy || invite ? (
          <Animated.View entering={FadeIn} style={styles.invited}>
            <Icon name="tag-outline" size={18} tint={color.accent} />
            <Txt v="label" tint={color.ink} style={{ flex: 1 }}>
              {invite ? 'You’re invited to a game.' : `@${referredBy} invited you.`} {`Your ৳${WELCOME_CREDIT} sign-up bonus is waiting.`}
            </Txt>
          </Animated.View>
        ) : null}
        <View style={{ flex: 1 }} />
        <View style={{ gap: space.md }}>
          {providers.map((p) => (
            <ProviderButton key={p} provider={p} busy={busy === p} disabled={!!busy} onPress={() => void go(p)} />
          ))}
          <Checkbox
            checked={!!agreedAt}
            onChange={(v) => {
              agree(v);
              setError(null);
            }}
            label="I agree to the Terms of use and Privacy policy">
            <Txt v="label">
              I agree to the{' '}
              <Txt v="label" tint={color.accent} accessibilityRole="link" onPress={() => router.push({ pathname: '/terms', params: { consent: '1' } })} style={styles.link}>
                Terms of use
              </Txt>{' '}
              and{' '}
              <Txt v="label" tint={color.accent} accessibilityRole="link" onPress={() => router.push({ pathname: '/privacy', params: { consent: '1' } })} style={styles.link}>
                Privacy policy
              </Txt>
            </Txt>
          </Checkbox>
          {error ? (
            <Txt v="label" tint={color.live} accessibilityRole="alert">
              {error}
            </Txt>
          ) : null}
          <Txt v="caption" style={{ textAlign: 'center' }}>
            Next, confirm your mobile number. We never post for you, and other players only see your username.
          </Txt>
          {!backendEnabled ? (
            <Txt v="caption" style={{ textAlign: 'center' }}>
              Demo build: no account is created. Tap any button.
            </Txt>
          ) : null}
        </View>
      </View>
    </View>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    wrap: { flex: 1, paddingHorizontal: space.lg, gap: space.lg, width: '100%', maxWidth: 520, alignSelf: 'center' },
    brand: { flexDirection: 'row', alignItems: 'center', minHeight: 44 },
    hero: { fontFamily: font.bodyBold, fontSize: 36, lineHeight: 40, letterSpacing: -1, color: color.ink },
    link: { textDecorationLine: 'underline' },
    invited: { flexDirection: 'row', alignItems: 'center', gap: space.sm, padding: space.md, borderRadius: radius.md, backgroundColor: color.accentSoft },
    provider: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.sm, minHeight: 56, borderRadius: radius.pill, paddingHorizontal: space.lg },
    google: { borderWidth: 1, borderColor: '#DADCE0' },
    providerText: { fontFamily: font.bodySemi, fontSize: 17 },
  }),
);
