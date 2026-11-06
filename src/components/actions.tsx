import { LinearGradient } from 'expo-linear-gradient';
import { Pressable, StyleSheet, View } from 'react-native';

import { daysLabel, memberStatus, shortDate, statusCopy } from '@/data/business';
import type { Member, Plan, Turf } from '@/data/types';
import { ME_ID, useTurfy } from '@/store/useTurfy';
import { color, DEFAULT_KIT, font, KITS, radius, space } from '@/theme/tokens';

import { BallMark } from './brand';
import { Icon, Pill, tap, Txt, type IconName } from './ui';

/** Your kit colour, used to light screens that are about you. */
export function useKit() {
  return useTurfy((s) => s.players[ME_ID]?.kit) ?? DEFAULT_KIT;
}

export type RoundAction = { icon: IconName; label: string; onPress: () => void; primary?: boolean; hint?: string };

/** A row of round buttons under a hero, the way banking apps do quick actions. */
export function RoundActions({ items }: { items: RoundAction[] }) {
  return (
    <View style={styles.actions}>
      {items.map((a) => (
        <Pressable
          key={a.label}
          accessibilityRole="button"
          accessibilityLabel={a.label}
          accessibilityHint={a.hint}
          onPress={() => {
            tap();
            a.onPress();
          }}
          style={({ pressed }) => [styles.action, pressed && { transform: [{ scale: 0.94 }] }]}>
          <View style={[styles.circle, a.primary && { backgroundColor: color.accent, borderColor: color.accent }]}>
            <Icon name={a.icon} size={24} tint={a.primary ? color.onAccent : color.ink} />
          </View>
          <Txt v="label" tint={color.ink} numberOfLines={1} style={{ fontSize: 13 }}>
            {a.label}
          </Txt>
        </Pressable>
      ))}
    </View>
  );
}

/** A turf membership, shaped like a bank card. Colour comes from the turf so each looks its own. */
export function MembershipCard({ member, turf, plan, now, onPress, width = 280 }: { member: Member; turf: Turf; plan: Plan; now: number; onPress?: () => void; width?: number }) {
  const st = memberStatus(member, now);
  const hue = KITS[[...turf.id].reduce((n, c) => n + c.charCodeAt(0), 0) % KITS.length].hex;
  const h = width / 1.586;
  return (
    <Pressable
      accessibilityRole={onPress ? 'button' : 'image'}
      accessibilityLabel={`${turf.name} ${plan.name}. ${statusCopy[st].label}. ${st === 'overdue' ? 'Ran out' : 'Valid until'} ${shortDate(member.paidUntil)}. Shows your member pass`}
      disabled={!onPress}
      onPress={() => {
        tap();
        onPress?.();
      }}
      style={({ pressed }) => [{ width, height: h, borderRadius: radius.card, overflow: 'hidden' }, pressed && { transform: [{ scale: 0.98 }] }]}>
      <LinearGradient colors={[hue, color.boardRaised]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} locations={[0, 0.85]} style={StyleSheet.absoluteFill} />
      <View style={[StyleSheet.absoluteFill, { padding: space.lg, justifyContent: 'space-between' }]}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <View style={{ flex: 1 }}>
            <Txt v="headline" tint={color.onBoard} numberOfLines={1}>
              {turf.name}
            </Txt>
            <Txt v="label" tint="rgba(255,255,255,0.8)">
              {plan.name}
            </Txt>
          </View>
          <BallMark size={26} ball={color.onBoard} panel={color.board} />
        </View>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end' }}>
          <View>
            <Txt v="caption" tint="rgba(255,255,255,0.75)">
              {st === 'overdue' ? 'Ran out' : 'Valid until'}
            </Txt>
            <Txt v="headline" tint={color.onBoard} style={{ fontFamily: font.display, fontSize: 22, lineHeight: 26 }}>
              {shortDate(member.paidUntil)}
            </Txt>
          </View>
          <Pill label={st === 'active' ? daysLabel(member.paidUntil, now) : statusCopy[st].label} tone={st === 'active' ? 'board' : statusCopy[st].tone} />
        </View>
      </View>
    </Pressable>
  );
}

/** The card at the end of the memberships row that leads to joining one. */
export function JoinTile({ width = 160, onPress }: { width?: number; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Join a turf membership"
      onPress={() => {
        tap();
        onPress();
      }}
      style={({ pressed }) => [styles.joinTile, { width, height: 280 / 1.586 }, pressed && { backgroundColor: color.surfaceAlt }]}>
      <Icon name="plus-circle-outline" size={28} tint={color.accent} />
      <Txt v="headline" style={{ textAlign: 'center' }}>
        Join a turf
      </Txt>
      <Txt v="caption" style={{ textAlign: 'center' }}>
        Cheaper bookings and first pick of slots
      </Txt>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  actions: { flexDirection: 'row', justifyContent: 'space-between' },
  action: { alignItems: 'center', gap: space.sm, width: 76 },
  circle: { width: 56, height: 56, borderRadius: 28, backgroundColor: color.surfaceAlt, borderWidth: 1, borderColor: color.line, alignItems: 'center', justifyContent: 'center' },
  joinTile: {
    borderRadius: radius.card,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: color.lineStrong,
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.xs,
    padding: space.md,
  },
});
