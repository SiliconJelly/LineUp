import { useEffect, useId, type ReactNode } from 'react';
import { StyleSheet, useWindowDimensions, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withDelay, withRepeat, withTiming, type SharedValue } from 'react-native-reanimated';
import Svg, { Circle, Defs, RadialGradient, Stop } from 'react-native-svg';

import { scheme } from '@/theme/scheme';
import { useTilt } from '@/theme/tilt';
import { backdrop, motion } from '@/theme/tokens';

type Blob = { tint: string; x: number; y: number; r: number; depth: number; alpha: number };

function Light({ blob, i, w, h, t, x, y, intensity }: { blob: Blob; i: number; w: number; h: number; t: SharedValue<number>; x: SharedValue<number>; y: SharedValue<number>; intensity: number }) {
  const id = `bd${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const d = Math.max(w, h) * blob.r * 1.6;
  const moved = useAnimatedStyle(() => {
    const a = (t.get() + i * 0.27) * Math.PI * 2;
    return {
      transform: [
        { translateX: x.get() * 42 * blob.depth + Math.cos(a) * 22 * blob.depth },
        { translateY: y.get() * 42 * blob.depth + Math.sin(a) * 16 * blob.depth },
        { scale: 1 + Math.sin(a * 2) * 0.05 },
      ],
    };
  });
  return (
    <Animated.View style={[{ position: 'absolute', left: blob.x * w - d / 2, top: blob.y * h - d / 2, width: d, height: d }, moved]}>
      <Svg width={d} height={d}>
        <Defs>
          <RadialGradient id={id} cx="50%" cy="50%" r="50%">
            <Stop offset="0" stopColor={blob.tint} stopOpacity={blob.alpha * intensity} />
            <Stop offset="0.5" stopColor={blob.tint} stopOpacity={blob.alpha * intensity * 0.42} />
            <Stop offset="1" stopColor={blob.tint} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Circle cx={d / 2} cy={d / 2} r={d / 2} fill={`url(#${id})`} />
      </Svg>
    </Animated.View>
  );
}

/**
 * The coloured light behind a screen. Four soft lights drift on a slow loop
 * and lean as the phone tilts, nearer ones further, so the screen has depth.
 * Still when motion is off. Decorative and untouchable.
 */
export function Backdrop({ intensity = 1, style, children }: { intensity?: number; style?: StyleProp<ViewStyle>; children?: ReactNode }) {
  const pal = backdrop[scheme()];
  const { width, height } = useWindowDimensions();
  const { x, y, on } = useTilt();
  const t = useSharedValue(0);
  useEffect(() => {
    if (!on) {
      cancelAnimation(t);
      return;
    }
    t.set(withDelay(200, withRepeat(withTiming(1, { duration: motion.drift, easing: Easing.linear }), -1, false)));
    return () => cancelAnimation(t);
  }, [on, t]);
  return (
    <View pointerEvents="none" aria-hidden style={[StyleSheet.absoluteFill, { backgroundColor: pal.base, overflow: 'hidden' }, style]}>
      {pal.blobs.map((b, i) => (
        <Light key={i} blob={b} i={i} w={width} h={height} t={t} x={x} y={y} intensity={intensity} />
      ))}
      {children}
    </View>
  );
}

/**
 * Lifts its child off the screen: bobs gently and slides against the tilt,
 * the opposite way to the backdrop's light, so it seems to float in front.
 */
export function Float({
  children,
  depth = 1,
  bob = 6,
  period = 3400,
  delay = 0,
  rotate = 0,
  style,
}: {
  children: ReactNode;
  depth?: number;
  /** How far it bobs, in points. 0 holds it still apart from the tilt. */
  bob?: number;
  period?: number;
  delay?: number;
  rotate?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const { x, y, on } = useTilt();
  const t = useSharedValue(0.5);
  useEffect(() => {
    if (!on || !bob) return;
    t.set(withDelay(delay, withRepeat(withTiming(1, { duration: period, easing: Easing.inOut(Easing.sin) }), -1, true)));
    return () => cancelAnimation(t);
  }, [on, bob, delay, period, t]);
  const moved = useAnimatedStyle(() => ({
    transform: [
      { translateX: x.get() * -16 * depth },
      { translateY: y.get() * -16 * depth + (t.get() - 0.5) * bob * 2 },
      { rotate: `${rotate + (t.get() - 0.5) * 5 + x.get() * 4 * depth}deg` },
    ],
  }));
  return (
    <Animated.View pointerEvents="none" aria-hidden style={[style, moved]}>
      {children}
    </Animated.View>
  );
}
