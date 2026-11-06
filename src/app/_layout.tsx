import {
  AnekBangla_400Regular,
  AnekBangla_500Medium,
  AnekBangla_600SemiBold,
  AnekBangla_700Bold,
  useFonts,
} from '@expo-google-fonts/anek-bangla';
import { BigShouldersDisplay_600SemiBold, BigShouldersDisplay_800ExtraBold } from '@expo-google-fonts/big-shoulders-display';
import { DarkTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useSyncExternalStore } from 'react';
import { View } from 'react-native';

import { LaunchCurtain } from '@/components/brand';
import { ToastHost } from '@/components/ui';
import { RealtimeBridge } from '@/realtime/RealtimeBridge';
import { useTurfy } from '@/store/useTurfy';
import { color } from '@/theme/tokens';

SplashScreen.preventAutoHideAsync();

const theme = {
  ...DarkTheme,
  colors: { ...DarkTheme.colors, background: color.bg, card: color.surface, text: color.ink, primary: color.accent, border: color.line, notification: color.live },
};

/** True once the saved session and data have been read from the phone. */
function useHydrated() {
  return useSyncExternalStore(
    (cb) => useTurfy.persist.onFinishHydration(cb),
    () => useTurfy.persist.hasHydrated(),
    () => false,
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
  const session = useTurfy((s) => s.session);
  const ready = fontsLoaded && hydrated;

  useEffect(() => {
    if (ready) SplashScreen.hideAsync();
  }, [ready]);

  if (!ready) return <View style={{ flex: 1, backgroundColor: color.bg }} />;

  const signedIn = !!session;
  const onboarded = !!session?.userId;

  return (
    <ThemeProvider value={theme}>
      <StatusBar style="light" />
      <RealtimeBridge />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: color.bg } }}>
        <Stack.Protected guard={!signedIn}>
          <Stack.Screen name="welcome" />
        </Stack.Protected>
        <Stack.Protected guard={signedIn && !onboarded}>
          <Stack.Screen name="onboarding" />
        </Stack.Protected>
        <Stack.Protected guard={onboarded && session?.role === 'player'}>
          <Stack.Screen name="(player)" />
          <Stack.Screen name="find" />
          <Stack.Screen name="host" />
          <Stack.Screen name="lobby/[id]" />
          <Stack.Screen name="messages" />
          <Stack.Screen name="meet" />
          <Stack.Screen name="scan" />
          <Stack.Screen name="pass" />
          <Stack.Screen name="memberships" />
        </Stack.Protected>
        <Stack.Protected guard={onboarded && session?.role === 'owner'}>
          <Stack.Screen name="owner" />
          <Stack.Screen name="member/[id]" />
        </Stack.Protected>
        {/* The registration and payment page is public: owners share its link. */}
        <Stack.Screen name="join/[turfId]" />
        <Stack.Screen name="payments/return" />
        <Stack.Screen name="game/[id]" options={{ animation: 'fade_from_bottom' }} />
      </Stack>
      <ToastHost />
      <LaunchCurtain />
    </ThemeProvider>
  );
}
