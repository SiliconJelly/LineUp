import {
  AnekBangla_400Regular,
  AnekBangla_500Medium,
  AnekBangla_600SemiBold,
  AnekBangla_700Bold,
  useFonts,
} from '@expo-google-fonts/anek-bangla';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { BigShouldersDisplay_600SemiBold, BigShouldersDisplay_800ExtraBold } from '@expo-google-fonts/big-shoulders-display';
import { DarkTheme, DefaultTheme, router, Stack, ThemeProvider, usePathname, type ErrorBoundaryProps, type Href } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useSyncExternalStore } from 'react';
import { Pressable, Text, useColorScheme, View } from 'react-native';

import { BackendBridge } from '@/backend/BackendBridge';
import { backendEnabled } from '@/backend/client';
import { useSync } from '@/backend/sync';
import { LaunchCurtain } from '@/components/brand';
import { homeHref, ToastHost } from '@/components/ui';
import { listenForTaps } from '@/iot/notify';
import { RealtimeBridge } from '@/realtime/RealtimeBridge';
import { useLineUp } from '@/store/useLineUp';
import { setScheme, takePlace } from '@/theme/scheme';
import { TiltProvider } from '@/theme/tilt';
import { color } from '@/theme/tokens';

SplashScreen.preventAutoHideAsync();

/** True once the saved session and data have been read from the phone. */
function useHydrated() {
  return useSyncExternalStore(
    (cb) => useLineUp.persist.onFinishHydration(cb),
    () => useLineUp.persist.hasHydrated(),
    () => false,
  );
}

/** After the screens remount for a new theme, puts you back where you were. */
/** A tapped "Paid, it's dropping" notification opens the machine screen. */
function NotificationTaps() {
  useEffect(() => listenForTaps(), []);
  return null;
}

function KeepPlace() {
  const here = usePathname();
  const done = useRef(false);
  useEffect(() => {
    if (done.current) return;
    done.current = true;
    const to = takePlace();
    if (to && to !== here) router.replace(to as Href);
  }, [here]);
  return null;
}

/**
 * Signing in, finishing setup and signing out each move you to a new home.
 * The guards alone would drop you on whatever screen is left in the history,
 * which on the web can be a page you read on the way, like the terms.
 */
function StageRedirect({ stage }: { stage: string }) {
  const here = usePathname();
  const prev = useRef(stage);
  // From a stage change until you've arrived home, keep steering there. On the
  // web the history step back can land after the first redirect.
  const steering = useRef(false);
  useEffect(() => {
    if (prev.current !== stage) {
      prev.current = stage;
      steering.current = true;
    }
    if (!steering.current) return;
    const home = homeHref();
    if (here === home) {
      steering.current = false;
      return;
    }
    const t = setTimeout(() => router.replace(home), 0);
    return () => clearTimeout(t);
  }, [stage, here]);
  return null;
}

/**
 * When a screen crashes: say so plainly and offer a way back, instead of a
 * blank screen. Uses system fonts in case the crash came before ours loaded.
 */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  useEffect(() => {
    SplashScreen.hideAsync();
    console.error(error);
  }, [error]);
  return (
    <View style={{ flex: 1, backgroundColor: color.bg, padding: 24, justifyContent: 'center', gap: 12 }}>
      <Text accessibilityRole="header" style={{ color: color.ink, fontSize: 28, fontWeight: '700' }}>
        This screen hit a problem
      </Text>
      <Text style={{ color: color.inkDim, fontSize: 16, lineHeight: 24 }}>
        Your bookings, games and payments are safe. Try again, or go back to the start.
      </Text>
      <Text selectable style={{ color: color.inkFaint, fontSize: 13 }}>
        {error.message}
      </Text>
      <Pressable accessibilityRole="button" onPress={retry} style={{ marginTop: 12, minHeight: 52, borderRadius: 26, backgroundColor: color.accent, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ color: color.onAccent, fontSize: 17, fontWeight: '600' }}>Try again</Text>
      </Pressable>
      <Pressable accessibilityRole="button" onPress={() => router.replace(homeHref())} style={{ minHeight: 48, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ color: color.ink, fontSize: 16 }}>Go to the start</Text>
      </Pressable>
    </View>
  );
}

export default function RootLayout() {
  const [fontsLoaded] = useFonts({
    AnekBangla_400Regular,
    AnekBangla_500Medium,
    AnekBangla_600SemiBold,
    AnekBangla_700Bold,
    BigShouldersDisplay_600SemiBold,
    BigShouldersDisplay_800ExtraBold,
  });
  const hydrated = useHydrated();
  const session = useLineUp((s) => s.session);
  const pref = useLineUp((s) => s.themePref);
  const system = useColorScheme();
  const mode = pref === 'system' ? (system === 'light' ? 'light' : 'dark') : pref;
  // Everything below reads the palette for this mode.
  setScheme(mode);
  // A live build waits for the first load from the server, so nothing flashes in and out.
  const synced = useSync((s) => s.ready);
  const ready = fontsLoaded && hydrated && (!backendEnabled || synced);

  useEffect(() => {
    if (ready) SplashScreen.hideAsync();
  }, [ready]);

  // The backend bridge sits in the same place in both branches so it never remounts.
  const bridge = backendEnabled ? <BackendBridge /> : null;
  // No colour here: on the web this frame is rendered on the server before the theme is known.
  if (!ready)
    return (
      <>
        {bridge}
        <View style={{ flex: 1 }} />
      </>
    );

  const signedIn = !!session;
  const onboarded = !!session?.userId;
  const role = session?.role;
  const base = mode === 'light' ? DefaultTheme : DarkTheme;
  const nav = {
    ...base,
    colors: { ...base.colors, background: color.bg, card: color.surface, text: color.ink, primary: color.accent, border: color.line, notification: color.live },
  };

  return (
    // Drag-to-move and resize on the owner's schedule need the gesture root.
    <GestureHandlerRootView style={{ flex: 1 }}>
      {bridge}
      <RealtimeBridge />
      {/* A new theme remounts the screens so every style is rebuilt with the new palette. */}
      <ThemeProvider key={mode} value={nav}>
        <TiltProvider>
        <StatusBar style={mode === 'light' ? 'dark' : 'light'} />
        <KeepPlace />
        <NotificationTaps />
        <StageRedirect stage={!signedIn ? 'out' : !onboarded ? 'setup' : (role ?? 'player')} />
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: color.bg } }}>
          <Stack.Protected guard={!signedIn}>
            <Stack.Screen name="welcome" options={{ animation: 'fade' }} />
          </Stack.Protected>
          <Stack.Protected guard={signedIn && !onboarded}>
            <Stack.Screen name="onboarding" options={{ animation: 'fade' }} />
          </Stack.Protected>
          <Stack.Protected guard={onboarded && role === 'player'}>
            <Stack.Screen name="(player)" />
            <Stack.Screen name="find" />
            <Stack.Screen name="host" />
            <Stack.Screen name="lobby/[id]" />
            <Stack.Screen name="messages" />
            <Stack.Screen name="meet" />
            <Stack.Screen name="scan" />
            <Stack.Screen name="pass" />
            <Stack.Screen name="memberships" />
            <Stack.Screen name="book" options={{ animation: 'slide_from_bottom' }} />
            <Stack.Screen name="kickoff-new" options={{ animation: 'slide_from_bottom' }} />
            <Stack.Screen name="squad/[id]" />
            <Stack.Screen name="invite" />
            <Stack.Screen name="vend/[machineId]" options={{ animation: 'slide_from_bottom' }} />
          </Stack.Protected>
          <Stack.Protected guard={onboarded && role === 'owner'}>
            <Stack.Screen name="owner" />
            <Stack.Screen name="member/[id]" />
          </Stack.Protected>
          <Stack.Protected guard={onboarded && role === 'referee'}>
            <Stack.Screen name="referee" />
          </Stack.Protected>
          <Stack.Protected guard={onboarded && role !== 'player'}>
            <Stack.Screen name="fixture/[id]" />
          </Stack.Protected>
          {/* The registration and payment page is public: owners share its link. */}
          <Stack.Screen name="join/[turfId]" />
          {/* Invite links: a friend's game, or a friend's referral. They work signed out too. */}
          <Stack.Screen name="j/[code]" />
          <Stack.Screen name="r/[username]" />
          <Stack.Screen name="payments/return" />
          {/* A machine's QR sticker and NFC tag open this, signed in or not. */}
          <Stack.Screen name="m/[machineId]" />
          <Stack.Screen name="privacy" />
          <Stack.Screen name="terms" />
          <Stack.Screen name="game/[id]" options={{ animation: 'fade_from_bottom' }} />
        </Stack>
        <ToastHost />
        <LaunchCurtain />
        </TiltProvider>
      </ThemeProvider>
    </GestureHandlerRootView>
  );
}
