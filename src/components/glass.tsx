import { BlurView } from 'expo-blur';
import type { ReactNode } from 'react';
import { Platform, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { look } from '@/theme/tokens';

/**
 * Extra style for surfaces that sit in the scroll (cards, chips, inputs).
 * On the web they blur what's behind them like the bars do. Native
 * keeps these as tinted panes: a live blur behind every card costs too much.
 */
export const frost: ViewStyle | null =
  Platform.OS === 'web' ? ({ backdropFilter: 'blur(22px) saturate(170%)', WebkitBackdropFilter: 'blur(22px) saturate(170%)' } as ViewStyle) : null;
export const frosted = () => (look.blur ? frost : null);

/**
 * The material bars, sheets and toasts are made of.
 *
 * A pane of glass. It blurs and brightens whatever scrolls behind it
 * and catches the light along its top edge. Android can't blur without
 * wrapping the whole screen, so there it's a denser white pane.
 *
 * Dark: the same pane in smoke. Both catch a bright rim along the edge.
 */
export function Pane({ children, style, radius = 0, tone }: { children?: ReactNode; style?: StyleProp<ViewStyle>; radius?: number | { top: number }; tone?: string }) {
  const round: ViewStyle = typeof radius === 'number' ? { borderRadius: radius } : { borderTopLeftRadius: radius.top, borderTopRightRadius: radius.top };
  // A pane with its own tone (the dark scoreboard sheet) is solid.
  if (tone) return <View style={[{ backgroundColor: tone, overflow: 'hidden' }, round, style]}>{children}</View>;
  const blurs = Platform.OS !== 'android';
  return (
    <View style={[styles.pane, round, { borderColor: look.edge }, style]}>
      {blurs ? <BlurView intensity={look.blurAmount} tint={look.blurTint} style={StyleSheet.absoluteFill} /> : null}
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: blurs ? look.paneWash : look.paneWashFlat }]} />
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  pane: { overflow: 'hidden', borderWidth: 1 },
});
