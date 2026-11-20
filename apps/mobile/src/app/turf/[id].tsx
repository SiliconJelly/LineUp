import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { placeLine, spotsWord } from '@/components/nearby';
import { Button, Card, Chip, goBack, hourLabel, Icon, IconButton, Screen, Section, taka, tap, Txt } from '@/components/ui';
import { freeSlots, lobbyOpen, metres, slotJoinable, spotsLeft } from '@/data/nearby';
import { useHere } from '@/hooks/useHere';
import { useNow } from '@/hooks/useNow';
import { useLineUp } from '@/store/useLineUp';
import { color, radius, space } from '@/theme/tokens';
import { themed } from '@/theme/scheme';

export default function TurfDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const turf = useLineUp((s) => s.turfs[id]);
  const lobbies = useLineUp((s) => s.lobbies);
  const session = useLineUp((s) => s.session);
  const book = useLineUp((s) => s.bookSlot);
  const here = useHere();
  const now = useNow(30_000);
  const toast = useLineUp((s) => s.showToast);
  const [hour, setHour] = useState<number | null>(null);
  const [split, setSplit] = useState(10);

  if (!turf) {
    return (
      <Screen back title="Turf not found">
        <Txt v="dim">This turf may have been removed.</Txt>
      </Screen>
    );
  }

  const games = lobbies.filter((l) => l.turfId === turf.id && lobbyOpen(l, now));
  const free = freeSlots(turf, lobbies, now);
  const player = session?.role === 'player';

  return (
    <Screen
      back
      title={turf.name}
      subtitle={`${turf.address}. ${placeLine(turf.area, metres(here.coords, turf.coords))}`}
      footer={
        <>
          <View style={{ flex: 1 }}>
            <Txt v="title">{taka(turf.pricePerHour)}</Txt>
            <Txt v="caption">{hour != null ? `${hourLabel(hour)} to ${hourLabel((hour + 1) % 24)}, ${taka(Math.ceil(turf.pricePerHour / split))} each` : 'Pick a slot'}</Txt>
          </View>
          <Button
            label="Book slot"
            disabled={hour == null}
            onPress={() => {
              if (hour == null) return;
              book(turf.id, hour);
              tap('success');
              toast(`Booked ${hourLabel(hour)} at ${turf.name}`);
              goBack();
            }}
          />
        </>
      }>
      <View style={styles.wrap}>
        {turf.formats.map((f) => (
          <Chip key={f} label={f} />
        ))}
        {turf.rooftop ? <Chip label="Rooftop" icon="office-building-outline" /> : null}
        {turf.amenities.map((a) => (
          <Chip key={a} label={a} />
        ))}
      </View>

      <Section title="Tonight">
        <View style={styles.grid} accessibilityRole="radiogroup">
          {turf.slots.map((s) => {
            const selected = hour === s.hour;
            const game = games.find((g) => g.hour === s.hour);
            if (game && s.status === 'open') {
              return (
                <Pressable
                  key={s.hour}
                  accessibilityRole="button"
                  accessibilityLabel={`${hourLabel(s.hour)}, open game with ${spotsWord(spotsLeft(game))} left. Opens the game`}
                  onPress={() => {
                    tap();
                    router.push({ pathname: '/lobby/[id]', params: { id: game.id } });
                  }}
                  style={[styles.slot, styles.slotGame]}>
                  <Txt v="headline" tint={color.accent}>
                    {hourLabel(s.hour)}
                  </Txt>
                  <Txt v="caption" tint={color.accent}>
                    {spotsWord(spotsLeft(game))}
                  </Txt>
                </Pressable>
              );
            }
            const taken = s.status !== 'open' || !slotJoinable(s.hour, now) || lobbies.some((l) => l.turfId === turf.id && l.hour === s.hour);
            return (
              <Pressable
                key={s.hour}
                accessibilityRole="radio"
                accessibilityState={{ selected, disabled: taken }}
                accessibilityLabel={`${hourLabel(s.hour)}, ${s.status === 'mine' ? 'booked by you' : taken ? 'taken' : 'open'}`}
                disabled={taken}
                onPress={() => {
                  tap();
                  setHour(s.hour);
                }}
                style={[styles.slot, taken && styles.slotTaken, selected && { backgroundColor: color.accent, borderColor: color.accent }]}>
                <Txt v="headline" tint={selected ? color.onAccent : taken ? color.inkFaint : color.ink}>
                  {hourLabel(s.hour)}
                </Txt>
                <Txt v="caption" tint={selected ? color.onAccent : undefined}>
                  {s.status === 'mine' ? 'Yours' : taken ? 'Taken' : 'Open'}
                </Txt>
              </Pressable>
            );
          })}
        </View>
      </Section>

      {player && free.length ? (
        <Card
          onPress={() => router.push({ pathname: '/host', params: { turfId: turf.id, hour: String(hour != null && free.includes(hour) ? hour : free[0]) } })}
          label={`Short of players? Start an open game at ${hourLabel(hour != null && free.includes(hour) ? hour : free[0])} and we’ll fill it with players nearby`}
          style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
          <View style={styles.hostIcon}>
            <Icon name="account-multiple-plus" tint={color.accent} />
          </View>
          <View style={{ flex: 1 }}>
            <Txt v="headline">Short of players?</Txt>
            <Txt v="label">Start an open game at {hourLabel(hour != null && free.includes(hour) ? hour : free[0])}. We’ll fill it with players nearby and book it when it’s full.</Txt>
          </View>
          <Icon name="chevron-right" tint={color.inkFaint} />
        </Card>
      ) : null}

      <Section title="Split the fee">
        <Card style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
          <View style={{ flex: 1 }}>
            <Txt v="headline">{taka(Math.ceil(turf.pricePerHour / split))} each</Txt>
            <Txt v="label">Shared between {split} players by bKash or Nagad</Txt>
          </View>
          <IconButton icon="minus" label="Fewer players" filled onPress={() => setSplit((n) => Math.max(2, n - 1))} />
          <Txt v="numeral" style={{ minWidth: 28, textAlign: 'center' }} accessibilityLiveRegion="polite">
            {split}
          </Txt>
          <IconButton icon="plus" label="More players" filled onPress={() => setSplit((n) => Math.min(16, n + 1))} />
        </Card>
      </Section>
    </Screen>
  );
}

const styles = themed(() => StyleSheet.create({
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  slot: {
    width: '23.5%',
    minHeight: 64,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: color.lineStrong,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: color.surface,
  },
  slotTaken: { borderColor: color.surfaceAlt, backgroundColor: color.surfaceAlt },
  slotGame: { borderColor: color.accent, backgroundColor: color.accentSoft },
  hostIcon: { width: 44, height: 44, borderRadius: 22, backgroundColor: color.accentSoft, alignItems: 'center', justifyContent: 'center' },
}));
