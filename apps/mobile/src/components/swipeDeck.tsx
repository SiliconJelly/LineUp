import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { Animated, PanResponder, Platform, StyleSheet, View } from 'react-native';

import { useReducedMotion } from '@/hooks/useReducedMotion';
import { space } from '@/theme/tokens';

import { Button, tap } from './ui';

export type SwipeDir = 'left' | 'right';

const THRESHOLD = 110;

type Props<T> = {
  items: T[];
  keyOf: (item: T) => string;
  render: (item: T) => ReactNode;
  onSwipe: (item: T, dir: SwipeDir) => void;
  /** The right swipe's button: the screen's one volt action. */
  yes: string;
  no: string;
  yesHint?: string;
  noHint?: string;
};

/**
 * One card at a time: one yes or no. Swipe right for yes, left for no, or
 * use the two buttons under it (screen readers use the buttons). With less
 * motion the card fades out instead of flying off.
 */
export function SwipeDeck<T>(props: Props<T>) {
  const { items, keyOf, render } = props;
  const top = items[0];
  if (!top) return null;
  return (
    <View>
      {/* The next card peeks out behind this one. */}
      {items[1] ? (
        <View style={styles.behind} pointerEvents="none" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
          {render(items[1])}
        </View>
      ) : null}
      {/* Keyed by the card, so each new card starts in the middle. */}
      <TopCard key={keyOf(top)} item={top} {...props} />
    </View>
  );
}

function TopCard<T>({ item, render, onSwipe, yes, no, yesHint, noHint }: Props<T> & { item: T }) {
  const reduced = useReducedMotion();
  const native = Platform.OS !== 'web';
  const [x] = useState(() => new Animated.Value(0));
  const [fade] = useState(() => new Animated.Value(1));
  const [busy, setBusy] = useState(false);

  const go = useCallback(
    (dir: SwipeDir) => {
      if (busy) return;
      setBusy(true);
      tap(dir === 'right' ? 'success' : 'light');
      const done = () => {
        onSwipe(item, dir);
        // If the card is still here (the action didn't go through), bring it back.
        setTimeout(() => {
          x.setValue(0);
          fade.setValue(1);
          setBusy(false);
        }, 60);
      };
      if (reduced) Animated.timing(fade, { toValue: 0, duration: 160, useNativeDriver: native }).start(done);
      else Animated.timing(x, { toValue: dir === 'right' ? 600 : -600, duration: 220, useNativeDriver: native }).start(done);
    },
    [busy, item, onSwipe, reduced, native, x, fade],
  );

  const pan = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 8 && Math.abs(g.dx) > Math.abs(g.dy),
        onPanResponderMove: (_, g) => x.setValue(g.dx),
        onPanResponderRelease: (_, g) => {
          if (g.dx > THRESHOLD) go('right');
          else if (g.dx < -THRESHOLD) go('left');
          else if (reduced) x.setValue(0);
          else Animated.spring(x, { toValue: 0, useNativeDriver: native, friction: 6 }).start();
        },
        onPanResponderTerminate: () => x.setValue(0),
      }),
    [x, native, go, reduced],
  );
  const rotate = x.interpolate({ inputRange: [-300, 0, 300], outputRange: ['-8deg', '0deg', '8deg'] });

  return (
    <View style={{ gap: space.lg }}>
      <Animated.View {...pan.panHandlers} style={{ opacity: fade, transform: reduced ? [] : [{ translateX: x }, { rotate }] }}>
        {render(item)}
      </Animated.View>
      <View style={styles.buttons}>
        <Button kind="secondary" icon="close" label={no} accessibilityHint={noHint} disabled={busy} style={{ flex: 1 }} onPress={() => go('left')} />
        <Button icon="check" label={yes} accessibilityHint={yesHint} disabled={busy} style={{ flex: 1.4 }} onPress={() => go('right')} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  behind: { position: 'absolute', left: 0, right: 0, top: 10, transform: [{ scale: 0.96 }], opacity: 0.5 },
  buttons: { flexDirection: 'row', gap: space.md },
});
