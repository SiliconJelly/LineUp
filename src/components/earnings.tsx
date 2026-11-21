import { LinearGradient } from 'expo-linear-gradient';
import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { FadeInUp } from 'react-native-reanimated';
import Svg, { Circle } from 'react-native-svg';

import type { Kyc } from '@/data/types';
import { themed } from '@/theme/scheme';
import { color, font, grad, radius, space } from '@/theme/tokens';

import { Art, type ArtKind } from './art';
import { Float } from './backdrop';
import { Icon, taka, Txt } from './ui';

export type Bar = { key: string; label: string; value: number; now?: boolean; future?: boolean };

/**
 * The money, as one card: the number you opened the app for, how it compares,
 * and a bar for each night. Bars grow in once, from the bottom.
 */
export function MoneyCard({
  label,
  amount,
  change,
  compare,
  bars,
  footer,
  art = 'coin',
}: {
  label: string;
  amount: number;
  /** Percent against the period before, when there is one. */
  change?: number | null;
  compare?: string;
  bars?: Bar[];
  footer?: ReactNode;
  art?: ArtKind;
}) {
  const best = Math.max(1, ...(bars ?? []).map((b) => b.value));
  const up = (change ?? 0) >= 0;
  return (
    <View
      style={styles.card}
      accessible
      accessibilityLabel={`${label} ${taka(amount)}.${change != null ? ` ${up ? 'Up' : 'Down'} ${Math.abs(change)} percent ${compare ?? ''}.` : ''}`}>
      <LinearGradient colors={grad.money} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
      <Svg style={StyleSheet.absoluteFill} pointerEvents="none">
        <Circle cx="100%" cy="0%" r={150} fill="#FFFFFF" fillOpacity={0.08} />
        <Circle cx="0%" cy="100%" r={110} fill="#FFFFFF" fillOpacity={0.06} />
      </Svg>
      <Float depth={0.7} bob={4} rotate={12} style={styles.art}>
        <Art kind={art} size={84} />
      </Float>
      <Text style={styles.label}>{label}</Text>
      <Text style={styles.amount} numberOfLines={1} adjustsFontSizeToFit>
        {taka(amount)}
      </Text>
      {change != null ? (
        <View style={styles.change}>
          <Icon name={up ? 'trending-up' : 'trending-down'} size={16} tint="#FFFFFF" />
          <Text style={styles.changeText}>
            {Math.abs(change)}% {up ? 'more' : 'less'} {compare}
          </Text>
        </View>
      ) : null}
      {bars?.length ? (
        <View style={styles.bars} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {bars.map((b, i) => (
            <View key={b.key} style={styles.barCol}>
              <View style={styles.barTrack}>
                <Animated.View
                  entering={FadeInUp.delay(80 + i * 45).springify().damping(16)}
                  style={[styles.bar, { height: `${Math.max(b.value ? 8 : 0, (b.value / best) * 100)}%` }, b.now && { backgroundColor: '#FFFFFF' }, b.future && { opacity: 0 }]}
                />
              </View>
              <Text style={[styles.barLabel, b.now && { color: '#FFFFFF', fontFamily: font.bodyBold }]}>{b.label}</Text>
            </View>
          ))}
        </View>
      ) : null}
      {footer ? <View style={styles.footer}>{footer}</View> : null}
    </View>
  );
}

/** A small number under an icon: matches, owed, shop. */
export function Metric({ icon, value, label, tint }: { icon: Parameters<typeof Icon>[0]['name']; value: string | number; label: string; tint: string }) {
  return (
    <View style={styles.metric} accessible accessibilityLabel={`${label}: ${value}`}>
      <View style={[styles.metricIcon, { backgroundColor: color.surfaceAlt }]}>
        <Icon name={icon} size={18} tint={tint} />
      </View>
      <Txt v="numeral" numberOfLines={1} style={{ fontSize: 24, lineHeight: 28 }}>
        {value}
      </Txt>
      <Txt v="caption" numberOfLines={1}>
        {label}
      </Txt>
    </View>
  );
}

/** Where an owner's verification is, in three steps. */
export function KycBanner({ kyc }: { kyc: Kyc }) {
  if (kyc.status === 'verified') return null;
  const rejected = kyc.status === 'rejected';
  return (
    <Animated.View entering={FadeInUp.springify()} style={[styles.kyc, rejected && { borderColor: color.live }]}>
      <Art kind="shield" size={52} tone={rejected ? 'coral' : 'volt'} />
      <View style={{ flex: 1, gap: 2 }}>
        <Txt v="headline">{rejected ? 'Verification needs another look' : 'Verifying your turf'}</Txt>
        <Txt v="label">{rejected ? (kyc.note ?? 'LineUp couldn’t match your ID. Send clearer photos from Turf settings.') : 'Usually within a day. Players can book once it’s done, and we’ll text you.'}</Txt>
        {!rejected ? (
          <View style={styles.kycSteps}>
            {['Sent', 'Checking', 'Live'].map((s, i) => (
              <View key={s} style={{ flex: 1, gap: 4 }}>
                <View style={[styles.kycBar, i <= 1 && { backgroundColor: i === 0 ? color.go : color.accent }]} />
                <Txt v="caption" tint={i <= 1 ? color.ink : undefined}>
                  {s}
                </Txt>
              </View>
            ))}
          </View>
        ) : null}
      </View>
    </Animated.View>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    card: { borderRadius: radius.tile, padding: space.lg, paddingTop: space.xl, overflow: 'hidden', gap: space.xs, minHeight: 200 },
    art: { position: 'absolute', top: space.md, right: space.md },
    label: { fontFamily: font.bodySemi, fontSize: 15, color: 'rgba(255,255,255,0.85)' },
    amount: { fontFamily: font.display, fontSize: 60, lineHeight: 64, color: '#FFFFFF', fontVariant: ['tabular-nums'], marginRight: 84 },
    change: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 4, borderRadius: radius.pill, backgroundColor: 'rgba(255,255,255,0.18)' },
    changeText: { fontFamily: font.bodySemi, fontSize: 13, color: '#FFFFFF' },
    bars: { flexDirection: 'row', gap: 8, height: 92, marginTop: space.lg, alignItems: 'flex-end' },
    barCol: { flex: 1, alignItems: 'center', gap: 6, height: '100%' },
    barTrack: { flex: 1, width: '100%', justifyContent: 'flex-end', borderRadius: 8, backgroundColor: 'rgba(255,255,255,0.1)', overflow: 'hidden' },
    bar: { width: '100%', borderRadius: 8, backgroundColor: 'rgba(255,255,255,0.55)' },
    barLabel: { fontFamily: font.bodyMedium, fontSize: 11, color: 'rgba(255,255,255,0.75)' },
    footer: { marginTop: space.md, paddingTop: space.md, borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.18)' },
    metric: { flex: 1, flexBasis: 0, minWidth: 0, gap: 2, padding: space.md, borderRadius: radius.card, backgroundColor: color.glass, borderWidth: 1, borderColor: color.glassLine },
    metricIcon: { width: 34, height: 34, borderRadius: 12, alignItems: 'center', justifyContent: 'center', marginBottom: space.xs },
    kyc: { flexDirection: 'row', gap: space.md, padding: space.lg, borderRadius: radius.card, backgroundColor: color.glass, borderWidth: 1.5, borderColor: color.accent },
    kycSteps: { flexDirection: 'row', gap: space.sm, marginTop: space.sm },
    kycBar: { height: 5, borderRadius: 3, backgroundColor: color.lineStrong },
  }),
);
