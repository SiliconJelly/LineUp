import { LinearGradient } from 'expo-linear-gradient';
import { Platform, Pressable, StyleSheet, View } from 'react-native';

import type { Tournament } from '@/data/types';
import { useLineUp } from '@/store/useLineUp';
import { themed } from '@/theme/scheme';
import { color, font, radius, space, tier } from '@/theme/tokens';

import { Icon, LiveTag, Pill, taka, tap, Txt } from './ui';

export const prizePool = (t: Tournament) => t.prizes.reduce((n, p) => n + p.amount, 0);

/** The cup as a trophy cabinet: gold, the prize pool big, and how many places are left. */
export function PrizeHero({ t, onPress }: { t: Tournament; onPress?: () => void }) {
  const turf = useLineUp((s) => s.turfs[t.turfId]);
  const left = t.maxTeams - t.teamIds.length;
  const body = (
    <View style={styles.hero}>
      <LinearGradient colors={[tier.gold.from, tier.gold.to, '#5A3D0C']} locations={[0, 0.55, 1]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
      <View style={styles.trophy} aria-hidden>
        <Icon name="trophy" size={120} tint="rgba(43,30,5,0.16)" />
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        {t.status === 'live' ? <LiveTag /> : <Pill label={t.closes ? `Registration closes ${t.closes}` : 'Registration open'} tone="board" />}
        <Txt v="caption" tint={tier.gold.ink}>
          {t.dates}
        </Txt>
      </View>
      <View>
        <Txt v="label" tint={tier.gold.ink}>
          Prize money
        </Txt>
        <Txt style={styles.pool} tint={tier.gold.ink}>
          {taka(prizePool(t))}
        </Txt>
      </View>
      <View>
        <Txt v="title" tint={tier.gold.ink}>
          {t.name}
        </Txt>
        <Txt v="label" tint={tier.gold.ink} style={{ opacity: 0.8 }}>
          {t.format} at {turf?.name}. Entry {taka(t.entryFee)} a team
        </Txt>
      </View>
      <View style={{ gap: 6 }}>
        <View style={styles.bar}>
          <View style={[styles.fill, { width: `${(t.teamIds.length / t.maxTeams) * 100}%` }]} />
        </View>
        <Txt v="caption" tint={tier.gold.ink}>
          {t.status === 'live' ? `${t.teamIds.length} teams playing` : left > 0 ? `${left} of ${t.maxTeams} places left` : 'Full. Join the waiting list at the turf'}
        </Txt>
      </View>
    </View>
  );
  if (!onPress) return body;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${t.name}. Prize money ${taka(prizePool(t))}. ${t.status === 'live' ? 'Playing now' : `${left} places left, entry ${taka(t.entryFee)}`}`}
      onPress={() => {
        tap();
        onPress();
      }}
      style={({ pressed }) => pressed && { transform: [{ scale: 0.98 }] }}>
      {body}
    </Pressable>
  );
}

/** Rules shown in the app, as the stores require for any contest with prizes. */
export function OfficialRules({ t }: { t: Tournament }) {
  const store = Platform.OS === 'ios' ? 'Apple' : Platform.OS === 'android' ? 'Google' : 'Apple and Google';
  const lines = [
    `Organised and paid out by ${t.organiser}. LineUp runs registration, fixtures and live scores.`,
    `Entry is ${taka(t.entryFee)} a team and covers turf hire, referees and balls. Teams of ${t.format.replace('-a-side', '')} plus up to three substitutes, all registered on LineUp.`,
    'Prizes are won on the turf: group stage, then knockouts. No chance or betting is involved.',
    `Prize money: ${t.prizes.map((p) => `${p.place} ${taka(p.amount)}`).join(', ')}. Paid by the organiser to the captain’s LineUp wallet within 7 days of the final.`,
    'Withdraw before fixtures are published for a full refund. After that, entry fees are not refunded.',
    'Results come from the referee’s scoreboard in LineUp. Disputes go to the organiser, whose decision is final.',
    `${store} ${store.includes(' and ') ? 'are not sponsors of this tournament and are' : 'is not a sponsor of this tournament and is'} not involved in it in any way.`,
  ];
  return (
    <View style={{ gap: space.sm }}>
      {lines.map((l, i) => (
        <View key={i} style={{ flexDirection: 'row', gap: space.sm }}>
          <Txt v="label" tint={color.accent} style={{ width: 18, fontFamily: font.bodySemi }}>
            {i + 1}
          </Txt>
          <Txt v="label" style={{ flex: 1 }}>
            {l}
          </Txt>
        </View>
      ))}
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  hero: { borderRadius: radius.card, overflow: 'hidden', padding: space.lg, gap: space.lg, minHeight: 300 },
  trophy: { position: 'absolute', right: -10, top: 40 },
  pool: { fontFamily: font.display, fontSize: 64, lineHeight: 68, fontVariant: ['tabular-nums'] },
  bar: { height: 6, borderRadius: 3, backgroundColor: 'rgba(43,30,5,0.2)', overflow: 'hidden' },
  fill: { height: 6, borderRadius: 3, backgroundColor: tier.gold.ink },
}));
