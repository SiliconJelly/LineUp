import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeInUp } from 'react-native-reanimated';

import { career, checkinWindow, clockMs, lines, mmss, periodMs, score, sideName, slotStart } from '@/data/game';
import type { Booking, Game } from '@/data/types';
import { useNow } from '@/hooks/useNow';
import { WALLETS } from '@/payments/wallets';
import { ME_ID, useLineUp } from '@/store/useLineUp';
import { themed } from '@/theme/scheme';
import { color, font, radius, space } from '@/theme/tokens';

import { Art } from './art';
import { Button, Icon, hourLabel, tap, Txt, type IconName } from './ui';

const SLOT_MS = 60 * 60_000;

/** One number in your game: goals, assists, saves, cards. */
function StatChip({ icon, value, label, tint }: { icon: IconName; value: number; label: string; tint?: string }) {
  return (
    <View style={styles.chip} accessible accessibilityLabel={`${value} ${label}`}>
      <Icon name={icon} size={16} tint={tint ?? color.onBoard} />
      <Txt style={styles.chipValue}>{value}</Txt>
      <Txt v="caption" tint={color.onBoardDim}>
        {label}
      </Txt>
    </View>
  );
}

/**
 * Your booked slot, while it's happening: from check-in to the final
 * whistle. The big clock is the match clock when a game is on, otherwise the
 * time to kick-off or the time left on the turf. Under it, your numbers in
 * tonight's game, and what to do next.
 */
export function Matchday({ booking }: { booking: Booking }) {
  // The clock ticks every second while this is on screen.
  const now = useNow(1000);
  const turf = useLineUp((s) => s.turfs[booking.turfId]);
  const games = useLineUp((s) => s.games);
  const me = useLineUp((s) => s.players[ME_ID]);
  const game: Game | undefined =
    Object.values(games).find((g) => g.bookingId === booking.id && g.status !== 'finished') ??
    Object.values(games)
      .filter((g) => g.bookingId === booking.id)
      .sort((a, b) => b.startedAt - a.startedAt)[0];
  if (!turf) return null;

  const start = slotStart(booking.hour, now);
  const end = start + SLOT_MS;
  const here = booking.checkedInIds.includes(ME_ID);
  const live = game && game.status !== 'finished';
  const [big, small] = live
    ? [mmss((game.period - 1) * periodMs(game.mode) + clockMs(game, now)), game.status === 'break' ? 'Half-time' : `Match clock, ${game.period === 1 ? 'first' : 'second'} half`]
    : now < start
      ? [mmss(start - now), 'To kick-off']
      : [mmss(Math.max(0, end - now)), `Left on the turf, until ${hourLabel((booking.hour + 1) % 24)}`];

  const mine = game ? lines(game)[ME_ID] : undefined;
  const season = me ? career(me, games).stats : undefined;
  const s = game ? score(game) : undefined;
  const open = checkinWindow(booking, now).state === 'open';

  const action = live
    ? { label: 'Open the match', icon: 'scoreboard-outline' as IconName, go: () => router.push({ pathname: '/game/[id]', params: { id: game.id } }) }
    : here
      ? { label: booking.gameIds.length ? 'Start the next game' : 'Pick sides', icon: 'account-group-outline' as IconName, go: () => router.push({ pathname: '/booking/[id]/setup', params: { id: booking.id } }) }
      : { label: open ? 'Check in' : 'Open booking', icon: 'map-marker-check-outline' as IconName, go: () => router.push({ pathname: '/booking/[id]', params: { id: booking.id } }) };

  return (
    <Animated.View entering={FadeInUp.springify()} style={styles.board} accessibilityLabel={`Matchday at ${turf.name}. ${big}, ${small}`}>
      <LinearGradient colors={['rgba(198,244,50,0.16)', 'rgba(198,244,50,0)']} start={{ x: 0, y: 0 }} end={{ x: 0.6, y: 0.6 }} style={StyleSheet.absoluteFill} />
      <View style={styles.top}>
        <View style={styles.liveRow}>
          <View style={[styles.dot, { backgroundColor: live ? color.live : here ? '#FFFFFF' : '#C6F432' }]} />
          <Txt v="label" tint={color.onBoard} numberOfLines={1} style={{ flexShrink: 1 }}>
            {live ? 'Live' : here ? 'Checked in' : 'Matchday'} at {turf.name}
          </Txt>
        </View>
        <Txt v="label" tint={color.onBoardDim}>
          {hourLabel(booking.hour)} slot
        </Txt>
      </View>

      <View style={{ gap: 2 }}>
        <Txt style={styles.clock} accessibilityLiveRegion="polite">
          {big}
        </Txt>
        <Txt v="label" tint={color.onBoardDim}>
          {small}
        </Txt>
      </View>

      {game && s ? (
        <View style={styles.score}>
          <Txt v="headline" tint={color.onBoardDim} style={{ flex: 1 }} numberOfLines={1}>
            {sideName(game, 'A')}
          </Txt>
          <Txt style={styles.scoreNum}>
            {s.A} – {s.B}
          </Txt>
          <Txt v="headline" tint={color.onBoardDim} style={{ flex: 1, textAlign: 'right' }} numberOfLines={1}>
            {sideName(game, 'B')}
          </Txt>
        </View>
      ) : null}

      <View style={{ gap: space.sm }}>
        <Txt v="caption" tint={color.onBoardDim}>
          {mine ? 'You, this game' : 'Your season so far'}
        </Txt>
        <View style={styles.chips}>
          {mine ? (
            <>
              <StatChip icon="soccer" value={mine.goals} label={mine.goals === 1 ? 'goal' : 'goals'} tint="#C6F432" />
              <StatChip icon="shoe-cleat" value={mine.assists} label={mine.assists === 1 ? 'assist' : 'assists'} />
              <StatChip icon="hand-back-left-outline" value={mine.saves} label={mine.saves === 1 ? 'save' : 'saves'} />
              <StatChip icon="cards-outline" value={mine.yellow + mine.red} label="cards" tint={mine.yellow + mine.red ? '#F5C518' : undefined} />
            </>
          ) : season ? (
            <>
              <StatChip icon="soccer" value={season.goals} label="goals" tint="#C6F432" />
              <StatChip icon="shoe-cleat" value={season.assists} label="assists" />
              <StatChip icon="trophy-outline" value={season.wins} label="wins" />
              <StatChip icon="star-outline" value={season.motm} label="MOTM" />
            </>
          ) : null}
        </View>
      </View>

      <Button
        kind="light"
        icon={action.icon}
        label={action.label}
        onPress={() => {
          tap();
          action.go();
        }}
      />
    </Animated.View>
  );
}

/**
 * The drink that sells itself: a cold Red Bull from the turf's machine, one
 * tap from bKash. Shown on matchday and whenever you're at a turf with a machine.
 */
export function RefuelCard({ turfId }: { turfId: string }) {
  const machine = useLineUp((s) => Object.values(s.machines).find((m) => m.turfId === turfId));
  const item = useLineUp((s) => {
    const drinks = Object.values(s.shopItems).filter((i) => machine && i.machineId === machine.id && i.stock > 0);
    return drinks.find((i) => i.art === 'redbull') ?? drinks[0];
  });
  const wallet = useLineUp((s) => WALLETS[s.walletApp].name);
  if (!machine || !item) return null;
  const go = () => {
    tap();
    router.push({ pathname: '/vend/[machineId]', params: { machineId: machine.id, item: item.id } });
  };
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${item.name}, ${item.detail}, ৳${item.price}. Scan to buy with ${wallet} or points`}
      onPress={go}
      style={({ pressed }) => [styles.refuel, pressed && { transform: [{ scale: 0.98 }] }]}>
      <LinearGradient colors={['#262B26', '#050605']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
      <View style={styles.refuelGlow} />
      <View style={styles.can}>
        <Art kind={item.art} size={150} tone={item.tone} />
      </View>
      <View style={{ flex: 1, gap: space.xs, paddingVertical: space.lg, paddingRight: space.lg }}>
        <Txt v="caption" tint="#BCC3B8">
          Refuel at the machine
        </Txt>
        <Txt style={styles.refuelName}>{item.name}</Txt>
        <Txt v="label" tint="#E6EAE2">
          {item.detail}
        </Txt>
        <Txt style={styles.refuelPrice}>৳{item.price}</Txt>
        <View style={styles.scanPill}>
          <Icon name="qrcode-scan" size={18} tint="#0B0D0C" />
          <Txt v="label" tint="#0B0D0C" style={{ fontFamily: font.bodyBold }}>
            Scan to buy
          </Txt>
        </View>
        <Txt v="caption" tint="#BCC3B8">
          {wallet} or points. {item.stock} left
        </Txt>
      </View>
    </Pressable>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    board: { backgroundColor: color.board, borderRadius: radius.card, padding: space.lg, gap: space.lg, borderWidth: 1, borderColor: 'rgba(198,244,50,0.35)', overflow: 'hidden' },
    top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md },
    liveRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, flexShrink: 1 },
    dot: { width: 8, height: 8, borderRadius: 4 },
    clock: { fontFamily: font.display, fontSize: 76, lineHeight: 78, color: '#C6F432', fontVariant: ['tabular-nums'], letterSpacing: 1 },
    score: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.sm, borderTopWidth: 1, borderBottomWidth: 1, borderColor: color.boardLine },
    scoreNum: { fontFamily: font.display, fontSize: 40, lineHeight: 44, color: color.onBoard },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
    chip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: space.md, minHeight: 36, borderRadius: radius.pill, backgroundColor: color.boardRaised, borderWidth: 1, borderColor: color.boardLine },
    chipValue: { fontFamily: font.display, fontSize: 20, lineHeight: 24, color: color.onBoard },
    refuel: { flexDirection: 'row', alignItems: 'center', minHeight: 196, borderRadius: radius.tile, overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)' },
    refuelGlow: { position: 'absolute', left: -40, top: 10, width: 220, height: 220, borderRadius: 110, backgroundColor: '#C6F432', opacity: 0.14 },
    can: { width: 132, alignItems: 'center', justifyContent: 'center', transform: [{ rotate: '-8deg' }] },
    refuelName: { fontFamily: font.bodyBold, fontSize: 24, lineHeight: 28, color: '#FFFFFF' },
    refuelPrice: { fontFamily: font.display, fontSize: 34, lineHeight: 38, color: '#C6F432' },
    scanPill: { flexDirection: 'row', alignItems: 'center', gap: space.sm, alignSelf: 'flex-start', paddingHorizontal: space.lg, minHeight: 44, borderRadius: radius.pill, backgroundColor: '#C6F432', marginTop: space.xs },
  }),
);
