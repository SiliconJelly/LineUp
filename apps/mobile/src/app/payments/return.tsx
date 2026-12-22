import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useEffect } from 'react';
import { ActivityIndicator, Platform, View } from 'react-native';

import { Txt } from '@/components/ui';
import { color, space } from '@/theme/tokens';

// On the web, SSLCommerz's checkout opens in a pop-up that lands here; this hands the result back to the app window.
WebBrowser.maybeCompleteAuthSession();

export default function PaymentReturn() {
  // On a phone the checkout's own code confirms the payment; the app link only brings LineUp back, so don't stay here.
  useEffect(() => {
    if (Platform.OS === 'web') return;
    if (router.canGoBack()) router.back();
    else router.replace('/');
  }, []);

  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.md, backgroundColor: color.bg }}>
      <ActivityIndicator color={color.accent} />
      <Txt v="dim">Back to LineUp…</Txt>
    </View>
  );
}
