import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { backendEnabled } from '@/backend/client';
import { refresh, useSync } from '@/backend/sync';
import { loadBook } from '@/booking/actions';
import { font, space } from '@/theme/tokens';

/** Which backend this build talks to, from EXPO_PUBLIC_APP_ENV (staging, production) or none for the offline demo. */
export const appEnv = backendEnabled ? (process.env.EXPO_PUBLIC_APP_ENV ?? 'production') : 'demo';

/** A small fixed tag so nobody mistakes a staging build for the real thing. */
export function StagingBadge() {
  const insets = useSafeAreaInsets();
  if (appEnv !== 'staging') return null;
  return (
    <View pointerEvents="none" accessibilityRole="text" accessibilityLabel="Staging build" style={[styles.badge, { top: insets.top + 4, right: insets.right + space.sm }]}>
      <Text style={styles.badgeText}>STAGING</Text>
    </View>
  );
}

/**
 * When the server can't be reached or refuses a load, say so and offer to try
 * again. A live build never falls back to demo data, so without this the
 * screens would just look empty.
 */
export function ServerErrorBanner() {
  const error = useSync((s) => s.error);
  const insets = useSafeAreaInsets();
  if (!backendEnabled || !error) return null;
  return (
    <View accessibilityRole="alert" accessibilityLiveRegion="polite" style={[styles.banner, { bottom: insets.bottom + 88 }]}>
      <Text style={styles.bannerText}>{error}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Try loading again"
        onPress={() => {
          useSync.setState({ error: null });
          void refresh();
          void loadBook();
        }}
        style={({ pressed }) => [styles.retry, pressed && { opacity: 0.7 }]}>
        <Text style={styles.retryText}>Try again</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: { position: 'absolute', zIndex: 1000, backgroundColor: '#F5B700', borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 },
  badgeText: { color: '#1A1300', fontFamily: font.display, fontSize: 11, letterSpacing: 1.2 },
  banner: {
    position: 'absolute',
    zIndex: 999,
    left: space.lg,
    right: space.lg,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    padding: space.md,
    borderRadius: 14,
    backgroundColor: '#3A1116',
    borderWidth: 1,
    borderColor: '#D7263D',
  },
  bannerText: { flex: 1, color: '#FFE3E6', fontSize: 14 },
  retry: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, backgroundColor: '#FFE3E6' },
  retryText: { color: '#3A1116', fontWeight: '600' },
});

