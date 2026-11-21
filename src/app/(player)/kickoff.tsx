import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { backendEnabled } from '@/backend/client';
import { cancelSolo, loadBook, requestSolo } from '@/booking/actions';
import { KICKOFF_CREDIT, KICKOFF_WINDOWS, nextNights, nightLabel, SOLO_PAY_MIN, teamCore, type KickoffWindow } from '@/booking/rules';
import { myGames, useBook } from '@/booking/useBook';
import { GameCard, NightStrip, RadiusPicker, Toggle } from '@/components/booking';
import { frosted } from '@/components/glass';
import { Tile } from '@/components/tile';
import { Button, Card, hourLabel, Icon, Screen, Section, tap, Txt } from '@/components/ui';
import type { Position } from '@/data/types';
import { ME_ID, useLineUp } from '@/store/useLineUp';
import { themed } from '@/theme/scheme';
import { color, font, look, radius, space } from '@/theme/tokens';


const POSITIONS: { value: Position | 'any'; label: string }[] = [
  { value: 'any', label: 'Anywhere' },
  { value: 'GK', label: 'Keeper' },
  { value: 'DEF', label: 'Defence' },
  { value: 'MID', label: 'Midfield' },
  { value: 'FWD', label: 'Attack' },
];

/** No team? Say when you're free and LineUp drops you into a Kickoff side. */
function PlaySolo() {
  const me = useLineUp((s) => s.players[ME_ID]);
  const toast = useLineUp((s) => s.showToast);
  const solos = useBook((s) => s.solos);
  const games = useBook((s) => s.games);
  const [date, setDate] = useState(nextNights(1)[0].key);
  const [win, setWin] = useState<KickoffWindow>('prime');
  const [pos, setPos] = useState<Position | 'any'>(me.position ?? 'any');
  const [km, setKm] = useState(10);
  const waiting = solos.filter((r) => r.status === 'waiting');
  const matched = solos.filter((r) => r.status === 'matched' && r.gameId && games[r.gameId]?.status !== 'cancelled').slice(-1)[0];

  return (
    <Card style={{ gap: space.md }}>
      <View style={styles.head}>
        <View style={styles.headIcon}>
          <Icon name="account-search-outline" tint={color.onAccent} />
        </View>
        <View style={{ flex: 1 }}>
          <Txt v="headline">Play solo</Txt>
          <Txt v="label">Say when and how far you’ll go. LineUp puts you in a team that’s two short.</Txt>
        </View>
      </View>
      {matched ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => router.push({ pathname: '/squad/[id]', params: { id: matched.gameId! } })}
          style={[styles.matched, frosted()]}>
          <Icon name="check-decagram" tint={color.go} />
          <View style={{ flex: 1 }}>
            <Txt v="headline">You’re in a Kickoff</Txt>
            <Txt v="label">Pay your share within {SOLO_PAY_MIN} minutes to keep the spot.</Txt>
          </View>
          <Icon name="chevron-right" tint={color.inkFaint} />
        </Pressable>
      ) : null}
      {waiting.map((r) => (
        <View key={r.id} style={[styles.waiting, frosted()]} accessible accessibilityLabel={`Looking for a game ${nightLabel(r.date)}, ${hourLabel(r.hourFrom)} to ${hourLabel(r.hourTo)}`}>
          <View style={styles.pulse} />
          <View style={{ flex: 1 }}>
            <Txt v="label" tint={color.ink} style={{ fontFamily: font.bodySemi }}>
              Looking: {nightLabel(r.date)}, {hourLabel(r.hourFrom)} to {hourLabel(r.hourTo)}{r.km ? `, within ${r.km} km` : ''}
            </Txt>
            <Txt v="caption">We’ll tell you the moment a side has room.</Txt>
          </View>
          <Button compact kind="ghost" label="Stop" onPress={() => void cancelSolo(r.id)} />
        </View>
      ))}
      <NightStrip value={date} onChange={setDate} />
      <Toggle label="Time" value={win} onChange={setWin} options={KICKOFF_WINDOWS.map((w) => ({ value: w.key, label: w.label, caption: w.caption }))} />
      <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabel="Where you play">
        {POSITIONS.map((p) => {
          const on = p.value === pos;
          return (
            <Pressable
              key={p.value}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              onPress={() => {
                tap();
                setPos(p.value);
              }}
              style={[styles.chip, frosted(), on && { backgroundColor: look.pick, borderColor: look.pick }]}>
              <Txt v="label" tint={on ? look.onPick : color.ink} style={{ fontFamily: font.bodySemi }}>
                {p.label}
              </Txt>
            </Pressable>
          );
        })}
      </View>
      <RadiusPicker value={km} onChange={setKm} />
      <Button
        icon="lightning-bolt"
        label="Find me a game"
        onPress={async () => {
          const w = KICKOFF_WINDOWS.find((x) => x.key === win)!;
          const r = await requestSolo({ date, hourFrom: w.from, hourTo: w.to, position: pos === 'any' ? undefined : pos, km });
          if ('error' in r) return toast(r.error);
          tap('success');
          toast('Looking for a side near you');
        }}
      />
    </Card>
  );
}

/**
 * Kickoff: teams bring all but two a side and LineUp adds solo players, so a
 * team that's short still plays and a player with no team still gets a game.
 */
export default function Kickoff() {
  const games = useBook((s) => s.games);
  const teams = useLineUp((s) => s.teams);
  const captain = Object.values(teams).some((t) => t.captainId === ME_ID);
  const mine = myGames(games);

  useEffect(() => {
    if (backendEnabled) void loadBook();
  }, []);

  return (
    <Screen title="Kickoff" subtitle="Bring your team. LineUp brings the rest.">
      <Tile
        tone="volt"
        art="whistle"
        size="lg"
        title={captain ? 'Start a Kickoff' : 'Kickoff is for teams'}
        caption={captain ? `Say when and how far. LineUp finds the pitch and the opponents, and adds 2 solo players a side. Bring ${teamCore(5)} of 5.` : 'Captains start them. Play solo below and you’ll be added to one.'}
        badge={captain ? `৳${KICKOFF_CREDIT} credit per solo` : undefined}
        onPress={() => router.push('/kickoff-new')}
      />

      {mine.length ? (
        <Section title="Your games">
          <View style={{ gap: space.sm }}>
            {mine.map((g) => (
              <GameCard key={g.id} game={g} />
            ))}
          </View>
        </Section>
      ) : null}

      <PlaySolo />

    </Screen>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    head: { flexDirection: 'row', alignItems: 'center', gap: space.md },
    headIcon: { width: 44, height: 44, borderRadius: 22, backgroundColor: color.accent, alignItems: 'center', justifyContent: 'center' },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
    chip: { minHeight: 44, paddingHorizontal: space.md, justifyContent: 'center', borderRadius: radius.pill, backgroundColor: color.glass, borderWidth: 1, borderColor: look.edge },
    waiting: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md, borderRadius: radius.md + 4, backgroundColor: color.glass, borderWidth: 1, borderColor: look.edge },
    pulse: { width: 10, height: 10, borderRadius: 5, backgroundColor: color.accent },
    matched: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md, borderRadius: radius.md + 4, backgroundColor: color.goSoft, borderWidth: 1, borderColor: color.go },
  }),
);
