import { LinearGradient } from 'expo-linear-gradient';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import Svg, { Circle } from 'react-native-svg';

import { font, radius, size as type, space, spring, vivid, type Vivid } from '@/theme/tokens';

import { Art, type ArtKind } from './art';
import { Float } from './backdrop';
import { Icon, tap } from './ui';

/** Presses in a touch when held, springs back on release. Wrap anything tappable. */
export function usePressScale(to = 0.96) {
  const s = useSharedValue(1);
  const style = useAnimatedStyle(() => ({ transform: [{ scale: s.get() }] }));
  return {
    style,
    onPressIn: () => s.set(withSpring(to, spring.press)),
    onPressOut: () => s.set(withSpring(1, spring.press)),
  };
}

const heights = { sm: 112, md: 140, lg: 184 } as const;
const artSizes = { sm: 64, md: 84, lg: 128 } as const;

/**
 * A vivid card: a coloured gradient, a big drawn object breaking out of the
 * top corner, and two lines of text. For the few things a screen is for:
 * home's actions, the shop, sign-up choices, an owner's money.
 */
export function Tile({
  tone,
  art,
  title,
  caption,
  onPress,
  size = 'md',
  badge,
  label,
  hint,
  selected,
  role = 'button',
  style,
  children,
}: {
  tone: Vivid;
  art?: ArtKind;
  title: string;
  caption?: string;
  onPress?: () => void;
  size?: keyof typeof heights;
  /** A short tag in the top left, like "3 near you". */
  badge?: string;
  label?: string;
  hint?: string;
  selected?: boolean;
  role?: 'button' | 'radio';
  style?: StyleProp<ViewStyle>;
  children?: ReactNode;
}) {
  const t = vivid[tone];
  const press = usePressScale();
  // White tiles take dark rings and a dark tag; lime and black take white ones.
  const white = t.from === '#FFFFFF';
  const mark = white ? '#090A09' : '#FFFFFF';
  const pick = t.ink === '#090A09' ? '#090A09' : '#C6F432';
  const body = (
    <Animated.View style={[styles.tile, { minHeight: heights[size] }, selected && { borderWidth: 3, borderColor: pick }, press.style]}>
      <LinearGradient colors={[t.from, t.to]} start={{ x: 1, y: 0 }} end={{ x: 0, y: 1 }} style={StyleSheet.absoluteFill} />
      {/* Two quiet rings: depth without another colour. */}
      <Svg style={StyleSheet.absoluteFill} pointerEvents="none" aria-hidden>
        <Circle cx="92%" cy="8%" r={heights[size] * 0.62} fill="none" stroke={mark} strokeOpacity={white ? 0.05 : 0.16} strokeWidth={18} />
        <Circle cx="96%" cy="0%" r={heights[size] * 0.3} fill={mark} fillOpacity={white ? 0.04 : 0.1} />
      </Svg>
      {art ? (
        <Float depth={0.55} bob={0} rotate={-8} style={[styles.art, { width: artSizes[size], height: artSizes[size] }]}>
          <Art kind={art} size={artSizes[size]} tone={tone} />
        </Float>
      ) : null}
      {badge ? (
        <View style={[styles.badge, { backgroundColor: t.ink === '#FFFFFF' ? 'rgba(255,255,255,0.18)' : 'rgba(9,10,9,0.1)' }]}>
          <Text style={[styles.badgeText, { color: t.ink }]}>{badge}</Text>
        </View>
      ) : null}
      <View style={{ flex: 1 }} />
      <View style={{ gap: 2, paddingRight: art && size === 'sm' ? 0 : space.lg }}>
        <Text style={[styles.title, { color: t.ink }, size === 'lg' && { fontSize: type.title, lineHeight: 28 }]} numberOfLines={2}>
          {title}
        </Text>
        {caption ? (
          <Text style={[styles.caption, { color: t.ink }]} numberOfLines={2}>
            {caption}
          </Text>
        ) : null}
      </View>
      {children}
      {selected ? (
        <View style={[styles.check, { backgroundColor: pick }]}>
          <Icon name="check-bold" size={16} tint={pick === '#090A09' ? '#FFFFFF' : '#090A09'} />
        </View>
      ) : null}
    </Animated.View>
  );
  if (!onPress) return <View style={style}>{body}</View>;
  return (
    <Pressable
      accessibilityRole={role}
      accessibilityLabel={label ?? [title, caption].filter(Boolean).join('. ')}
      accessibilityHint={hint}
      accessibilityState={role === 'radio' ? { selected: !!selected } : undefined}
      onPressIn={press.onPressIn}
      onPressOut={press.onPressOut}
      onPress={() => {
        tap();
        onPress();
      }}
      style={style}>
      {body}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  tile: { borderRadius: radius.tile, padding: space.lg, overflow: 'hidden', gap: space.xs, borderWidth: 1, borderColor: 'rgba(128, 134, 124, 0.22)' },
  art: { position: 'absolute', top: -6, right: -4 },
  badge: { alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 3, borderRadius: radius.pill, backgroundColor: 'rgba(255,255,255,0.22)' },
  badgeText: { fontFamily: font.bodySemi, fontSize: 12, lineHeight: 18 },
  title: { fontFamily: font.bodyBold, fontSize: type.headline + 1, lineHeight: 24 },
  caption: { fontFamily: font.bodyMedium, fontSize: type.caption, lineHeight: 18, opacity: 0.88 },
  check: { position: 'absolute', top: space.md, left: space.md, width: 26, height: 26, borderRadius: 13, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
});
