import * as WebBrowser from 'expo-web-browser';
import { ActivityIndicator, View } from 'react-native';

import { Txt } from '@/components/ui';
import { color, space } from '@/theme/tokens';

// On the web, SSLCommerz's checkout opens in a pop-up that lands here; this hands the result back to the app window.
WebBrowser.maybeCompleteAuthSession();

export default function PaymentReturn() {
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.md, backgroundColor: color.bg }}>
      <ActivityIndicator color={color.accent} />
      <Txt v="dim">Back to LineUp…</Txt>
    </View>
  );
}
