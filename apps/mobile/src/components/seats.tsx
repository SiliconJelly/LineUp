import { StyleSheet, View } from 'react-native';

import { useNow } from '@/hooks/useNow';
import { themed } from '@/theme/scheme';
import { color, radius, space } from '@/theme/tokens';
import { timeLeft } from '@/data/solo';

import { Icon, taka, Txt } from './ui';

/**
 * One dot per seat: filled when paid. The dots past the minimum are the
 * extra seats (subs), drawn smaller, so you can see when the game is on
 * and how much room is left.
 */
export function SeatDots({ paid, min, max, small }: { paid: number; min: number; max: number; small?: boolean }) {
  const toGo = Math.max(0, min - paid);
  const label = toGo ? `${paid} of ${min} paid, ${toGo} to go` : `${paid} paid${max > paid ? `, ${max - paid} ${max - paid === 1 ? 'seat' : 'seats'} left` : ', full'}`;
  return (
    <View style={styles.dots} accessible accessibilityLabel={label}>
      {Array.from({ length: Math.max(max, paid) }, (_, i) => {
        const extra = i >= min;
        const on = i < paid;
        const d = (small ? 10 : 14) - (extra ? 4 : 0);
        return <View key={i} style={{ width: d, height: d, borderRadius: d / 2, backgroundColor: on ? color.go : 'transparent', borderWidth: 1.5, borderColor: on ? color.go : color.lineStrong }} />;
      })}
    </View>
  );
}

/** How much of the price is in, in taka. */
export function MoneyBar({ collected, price }: { collected: number; price: number }) {
  const pct = price ? Math.min(1, collected / price) : 0;
  return (
    <View style={{ gap: space.xs }} accessible accessibilityLabel={`${taka(Math.min(collected, price))} of ${taka(price)} paid${collected > price ? `, ${taka(collected - price)} extra comes back as points` : ''}`}>
      <View style={styles.track}>
        <View style={[styles.fill, { width: `${pct * 100}%` }]} />
      </View>
      <View style={styles.between}>
        <Txt v="label" tint={color.ink}>
          {taka(Math.min(collected, price))} of {taka(price)}
        </Txt>
        {collected > price ? <Txt v="label">+{taka(collected - price)} back as points</Txt> : null}
      </View>
    </View>
  );
}

/**
 * Time left, in words, ticking down. Every second in the last hour, every
 * half minute before that. Screen readers hear it when focused, not on every tick.
 */
export function Countdown({ until, suffix = 'left', icon = 'timer-sand', tone = 'ink' }: { until: number; suffix?: string; icon?: 'timer-sand' | 'clock-outline'; tone?: 'ink' | 'warn' }) {
  // Every half minute, and every second once it's inside the last hour.
  const coarse = useNow(30_000);
  const close = until - coarse < 60 * 60_000;
  const fine = useNow(1000, close);
  const now = close ? Math.max(fine, coarse) : coarse;
  const left = until - now;
  const urgent = left < 60 * 60_000;
  const tint = tone === 'warn' || urgent ? color.warn : color.ink;
  const text = left > 0 ? `${timeLeft(left)} ${suffix}` : 'Time’s up';
  return (
    <View style={styles.count} accessible accessibilityLabel={text}>
      <Icon name={icon} size={18} tint={tint} />
      <Txt v="headline" tint={tint}>
        {text}
      </Txt>
    </View>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    dots: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignItems: 'center' },
    track: { height: 10, borderRadius: radius.md, backgroundColor: color.surfaceAlt, overflow: 'hidden' },
    fill: { height: 10, borderRadius: radius.md, backgroundColor: color.go },
    between: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: space.sm },
    count: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  }),
);
