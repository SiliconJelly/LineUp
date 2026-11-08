import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Defs, Ellipse, RadialGradient, Stop } from 'react-native-svg';

import { themed } from '@/theme/scheme';
import { color, font, radius, space, type Vivid } from '@/theme/tokens';

import { Art, type ArtKind } from './art';
import { Float } from './backdrop';
import { Icon, type IconName } from './ui';

export type Floater = { kind: ArtKind; x: number; y: number; size: number; depth: number; tone?: Vivid; rotate?: number; delay?: number };
export type FloatChip = { icon: IconName; text: string; x: number; y: number; tint: string; depth?: number; delay?: number };

/**
 * A cluster of floating objects around one big one, with a glow beneath it.
 * Positions are fractions of the box. Chips are small glass labels that
 * float too, like bits of the app drifting past.
 */
export function HeroCluster({ items, chips = [], height = 300, glow, style }: { items: Floater[]; chips?: FloatChip[]; height?: number; glow?: string; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[{ height }, style]} aria-hidden pointerEvents="none">
      <Svg style={StyleSheet.absoluteFill}>
        <Defs>
          <RadialGradient id="heroGlow" cx="50%" cy="50%" r="50%">
            <Stop offset="0" stopColor={glow ?? color.accent} stopOpacity={0.5} />
            <Stop offset="1" stopColor={glow ?? color.accent} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Ellipse cx="50%" cy="82%" rx="36%" ry="9%" fill="url(#heroGlow)" />
      </Svg>
      {items.map((it, i) => (
        <Float
          key={i}
          depth={it.depth}
          delay={it.delay ?? i * 260}
          rotate={it.rotate ?? 0}
          bob={4 + it.depth * 4}
          period={3000 + i * 420}
          style={{ position: 'absolute', left: `${it.x * 100}%`, top: `${it.y * 100}%`, marginLeft: -it.size / 2, marginTop: -it.size / 2 }}>
          <Art kind={it.kind} size={it.size} tone={it.tone} />
        </Float>
      ))}
      {chips.map((c, i) => (
        <Float key={`c${i}`} depth={c.depth ?? 1.2} delay={c.delay ?? 600 + i * 300} bob={5} style={{ position: 'absolute', left: `${c.x * 100}%`, top: `${c.y * 100}%` }}>
          <View style={styles.chip}>
            <View style={[styles.chipDot, { backgroundColor: c.tint }]}>
              <Icon name={c.icon} size={13} tint="#FFFFFF" />
            </View>
            <Text style={styles.chipText}>{c.text}</Text>
          </View>
        </Float>
      ))}
    </View>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    chip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingLeft: 5,
      paddingRight: space.md,
      paddingVertical: 5,
      borderRadius: radius.pill,
      backgroundColor: color.glass,
      borderWidth: 1,
      borderColor: color.glassLine,
      shadowColor: '#000',
      shadowOpacity: 0.18,
      shadowRadius: 10,
      shadowOffset: { width: 0, height: 4 },
    },
    chipDot: { width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
    chipText: { fontFamily: font.bodySemi, fontSize: 13, color: color.ink },
  }),
);
