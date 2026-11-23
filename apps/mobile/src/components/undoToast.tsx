import { useEffect, useEffectEvent, useState } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useReducedMotion } from '@/hooks/useReducedMotion';
import { themed } from '@/theme/scheme';
import { color, radius, space } from '@/theme/tokens';

import { Button, Txt } from './ui';

export const UNDO_MS = 5000;

/**
 * "Asked Rafi to join · Undo" for five seconds after a swipe. Undo calls
 * `onUndo`; otherwise `onDone` runs when the time is up (or when the next
 * swipe replaces it), which is when a held-back action is sent.
 */
export function UndoToast({ item, onUndo, onDone }: { item: { key: string; text: string } | null; onUndo: () => void; onDone: () => void }) {
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const [bar] = useState(() => new Animated.Value(1));
  const finish = useEffectEvent(() => onDone());
  useEffect(() => {
    if (!item) return;
    bar.setValue(1);
    if (!reduced) Animated.timing(bar, { toValue: 0, duration: UNDO_MS, useNativeDriver: false }).start();
    const t = setTimeout(() => finish(), UNDO_MS);
    return () => clearTimeout(t);
  }, [item, bar, reduced]);
  if (!item) return null;
  return (
    <View style={[styles.wrap, { bottom: insets.bottom + space.md }]} accessibilityLiveRegion="polite" accessibilityRole="alert">
      <View style={styles.row}>
        <Txt v="label" tint={color.onBoard} style={{ flex: 1 }} numberOfLines={2}>
          {item.text}
        </Txt>
        <Button compact kind="light" label="Undo" accessibilityHint="Takes back what you just did" onPress={onUndo} />
      </View>
      {reduced ? null : (
        <Animated.View style={[styles.bar, { width: bar.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }) }]} />
      )}
    </View>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    wrap: { position: 'absolute', left: space.lg, right: space.lg, borderRadius: radius.card, backgroundColor: color.board, overflow: 'hidden' },
    row: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md, paddingLeft: space.lg },
    bar: { height: 3, backgroundColor: color.accent },
  }),
);
