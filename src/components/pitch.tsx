import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Defs, Line, RadialGradient, Rect, Stop } from 'react-native-svg';

import type { Player } from '@/data/types';
import { themed } from '@/theme/scheme';
import { color, font, radius, space } from '@/theme/tokens';

const grass = ['#1E8A54', '#1A7F4C'];

/** Top-down pitch with the player's touch zones as floodlight glow. */
export function HeatPitch({ player, width = 300 }: { player: Player; width?: number }) {
  const h = width * 1.4;
  const pad = 12;
  const w = width - pad * 2;
  const ph = h - pad * 2;
  const zones = [...player.heat].sort((a, b) => b.w - a.w);
  const where = zones[0].y > 0.65 ? 'the final third' : zones[0].y < 0.35 ? 'their own box' : 'midfield';
  const line = 'rgba(255,255,255,0.85)';
  return (
    <View accessible accessibilityLabel={`Touch map: ${player.name.split(' ')[0]} spends most time in ${where}.`} style={{ borderRadius: radius.card, overflow: 'hidden' }}>
      <Svg width={width} height={h}>
        <Defs>
          <RadialGradient id="glow" cx="50%" cy="50%" r="50%">
            <Stop offset="0" stopColor={color.flood} stopOpacity="0.95" />
            <Stop offset="0.5" stopColor={color.flood} stopOpacity="0.4" />
            <Stop offset="1" stopColor={color.flood} stopOpacity="0" />
          </RadialGradient>
        </Defs>
        {Array.from({ length: 10 }, (_, i) => (
          <Rect key={i} x={0} y={(h / 10) * i} width={width} height={h / 10} fill={grass[i % 2]} />
        ))}
        {zones.map((z, i) => (
          <Circle key={i} cx={pad + z.x * w} cy={pad + (1 - z.y) * ph} r={w * 0.3 * (0.55 + z.w * 0.45)} fill="url(#glow)" opacity={0.5 + z.w * 0.5} />
        ))}
        <Rect x={pad} y={pad} width={w} height={ph} stroke={line} strokeWidth={1.5} fill="none" />
        <Line x1={pad} y1={pad + ph / 2} x2={pad + w} y2={pad + ph / 2} stroke={line} strokeWidth={1.5} />
        <Circle cx={pad + w / 2} cy={pad + ph / 2} r={w * 0.16} stroke={line} strokeWidth={1.5} fill="none" />
        <Rect x={pad + w * 0.25} y={pad} width={w * 0.5} height={ph * 0.13} stroke={line} strokeWidth={1.5} fill="none" />
        <Rect x={pad + w * 0.25} y={pad + ph * 0.87} width={w * 0.5} height={ph * 0.13} stroke={line} strokeWidth={1.5} fill="none" />
      </Svg>
      <Text style={styles.attackLabel}>Attacking ↑</Text>
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  attackLabel: { position: 'absolute', right: 16, top: 16, fontFamily: font.bodyMedium, fontSize: 12, color: 'rgba(255,255,255,0.9)' },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.lg, minHeight: 60 },
  side: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.sm, minWidth: 0 },
}));
