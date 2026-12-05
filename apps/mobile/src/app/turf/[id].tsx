import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { placeLine, spotsWord } from '@/components/nearby';
import { PayShareSheet } from '@/components/slotCard';
import { Button, Card, Chip, goBack, hourLabel, Icon, Screen, Section, Segmented, taka, tap, Txt } from '@/components/ui';
import { nightKey, shiftNight } from '@/data/game';
import { freeSlots, lobbyOpen, metres, slotJoinable, spotsLeft } from '@/data/nearby';
import { dayKeyLabel, kickoffAt, minPlayers, openSeats, shareOf, SPLIT_LEAD_MS } from '@/data/solo';
import type { Format } from '@/data/types';
import { useHere } from '@/hooks/useHere';
import { useNow } from '@/hooks/useNow';
import { ME_ID, useLineUp } from '@/store/useLineUp';
import { color, radius, space } from '@/theme/tokens';
import { themed } from '@/theme/scheme';

type How = 'whole' | 'split';

export default function TurfDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const turf = useLineUp((s) => s.turfs[id]);
  const lobbies = useLineUp((s) => s.lobbies);
  const slots = useLineUp((s) => s.slots);
  const shares = useLineUp((s) => s.shares);
  const bookings = useLineUp((s) => s.bookings);
  const session = useLineUp((s) => s.session);
  const players = useLineUp((s) => s.players);
  const teams = useLineUp((s) => s.teams);
  const book = useLineUp((s) => s.bookSlot);
  const hold = useLineUp((s) => s.holdSlot);
  const invite = useLineUp((s) => s.inviteToSlot);
  const here = useHere();
  const now = useNow(30_000);
  const toast = useLineUp((s) => s.showToast);
  const tonight = nightKey(now);
  const [night, setNight] = useState(tonight);
  const [hour, setHour] = useState<number | null>(null);
  const [how, setHow] = useState<How>('split');
  const [format, setFormat] = useState<Format | null>(null);
  const [level, setLevel] = useState<'Casual' | 'Competitive'>('Casual');
  const [forTeam, setForTeam] = useState(false);
  const [paying, setPaying] = useState<{ shareId: string; slotId: string } | null>(null);

  const me = players[ME_ID];
  const myTeam = me?.teamIds[0] ? teams[me.teamIds[0]] : undefined;
  const isCaptain = myTeam?.captainId === ME_ID;

  if (!turf) {
    return (
      <Screen back title="Turf not found">
        <Txt v="dim">This turf may have been removed.</Txt>
      </Screen>
    );
  }

  const isTonight = night === tonight;
  const games = isTonight ? lobbies.filter((l) => l.turfId === turf.id && lobbyOpen(l, now)) : [];
  const free = isTonight ? freeSlots(turf, lobbies, now) : [];
  const player = session?.role === 'player';
  const fmt = format ?? turf.formats[0];
  const min = minPlayers(fmt);
  const share = shareOf(turf.pricePerHour, min);
  const splitOk = hour != null && kickoffAt(night, hour) - now >= SPLIT_LEAD_MS;
  const sharedAt = (h: number) => Object.values(slots).find((x) => x.turfId === turf.id && x.night === night && x.hour === h && x.status !== 'released');
  const nights = [tonight, shiftNight(tonight, 1), shiftNight(tonight, 2)];

  const go = () => {
    if (hour == null) return;
    if (how === 'whole' || !splitOk) {
      book(turf.id, hour, isTonight ? undefined : night);
      tap('success');
      toast(`Booked ${hourLabel(hour)} ${isTonight ? 'tonight' : dayKeyLabel(night)} at ${turf.name}`);
      goBack();
      return;
    }
    const r = hold({ turfId: turf.id, night, hour, format: fmt, level, wants: [], note: forTeam && myTeam ? `${myTeam.name} game` : '' });
    if (!r.ok) return toast(r.error);
    if (forTeam && myTeam) {
      for (const pid of myTeam.memberIds) {
        if (pid !== ME_ID) invite(r.slotId, pid);
      }
    }
    setPaying({ shareId: r.shareId, slotId: r.slotId });
  };

  return (
    <Screen
      back
      title={turf.name}
      subtitle={`${turf.address}. ${placeLine(turf.area, metres(here.coords, turf.coords))}`}
      footer={
        <>
          <View style={{ flex: 1 }}>
            <Txt v="title">{how === 'split' && splitOk ? taka(share) : taka(turf.pricePerHour)}</Txt>
            <Txt v="caption">
              {hour == null
                ? 'Pick a slot'
                : how === 'split' && splitOk
                  ? `Your share. ${min} players at ${taka(share)} cover the slot`
                  : `${hourLabel(hour)} to ${hourLabel((hour + 1) % 24)}, the whole slot`}
            </Txt>
          </View>
          <Button label={hour != null && how === 'split' && splitOk ? `Pay ${taka(share)} now` : 'Book slot'} disabled={hour == null || !player} onPress={go} />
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

      <Section title="When">
        <Segmented
          value={night}
          onChange={(n) => {
            setNight(n);
            setHour(null);
          }}
          options={nights.map((n, i) => ({ value: n, label: i === 0 ? 'Tonight' : i === 1 ? 'Tomorrow' : dayKeyLabel(n).split(' ')[0] }))}
        />
        <View style={styles.grid} accessibilityRole="radiogroup">
          {turf.slots.map((s) => {
            const selected = hour === s.hour;
            const shared = sharedAt(s.hour);
            if (shared && shared.bookerId !== ME_ID) {
              const left = openSeats(shared, shares);
              return (
                <Pressable
                  key={s.hour}
                  accessibilityRole="button"
                  accessibilityLabel={`${hourLabel(s.hour)}, split through LineUp, ${left} ${left === 1 ? 'seat' : 'seats'} left. Opens it`}
                  onPress={() => {
                    tap();
                    router.push({ pathname: '/lobby/[id]', params: { id: shared.id } });
                  }}
                  style={[styles.slot, styles.slotGame]}>
                  <Txt v="headline" tint={color.accent}>
                    {hourLabel(s.hour)}
                  </Txt>
                  <Txt v="caption" tint={color.accent}>
                    {left ? `${left} ${left === 1 ? 'seat' : 'seats'}` : 'Full'}
                  </Txt>
                </Pressable>
              );
            }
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
            const yours = isTonight ? s.status === 'mine' : !!shared || Object.values(bookings).some((b) => b.turfId === turf.id && b.date === night && b.hour === s.hour && b.bookedById === ME_ID);
            const taken = isTonight
              ? s.status !== 'open' || !slotJoinable(s.hour, now) || lobbies.some((l) => l.turfId === turf.id && l.hour === s.hour)
              : yours || Object.values(bookings).some((b) => b.turfId === turf.id && b.date === night && b.hour === s.hour);
            return (
              <Pressable
                key={s.hour}
                accessibilityRole="radio"
                accessibilityState={{ selected, disabled: taken }}
                accessibilityLabel={`${hourLabel(s.hour)}, ${yours ? 'booked by you' : taken ? 'taken' : 'open'}`}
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
                  {yours ? 'Yours' : taken ? 'Taken' : 'Open'}
                </Txt>
              </Pressable>
            );
          })}
        </View>
        {!isTonight ? <Txt v="caption">Other people’s bookings for later nights show once you pick a time.</Txt> : null}
      </Section>

      {player && hour != null ? (
        <Section title="How do you want to pay?">
          <View style={{ gap: space.sm }} accessibilityRole="radiogroup">
            <Option
              icon="account-group-outline"
              title={`Split it: pay your ${taka(share)} now`}
              body={
                splitOk
                  ? `The slot is held for you straight away. Invite people or let players nearby ask; it has 48 hours to reach ${taka(turf.pricePerHour)}. If it doesn’t, everyone gets their money back.`
                  : 'Splitting needs at least 3 hours to fill before kick-off. Pay the whole slot instead, or pick a later time.'
              }
              selected={how === 'split' && splitOk}
              disabled={!splitOk}
              onPress={() => setHow('split')}
            />
            <Option icon="cash" title={`Pay the whole slot, ${taka(turf.pricePerHour)}`} body="Book it now and pay the turf as you do today." selected={how === 'whole' || !splitOk} onPress={() => setHow('whole')} />
          </View>
          {how === 'split' && splitOk ? (
            <View style={{ gap: space.sm }}>
              {turf.formats.length > 1 ? (
                <View style={styles.wrap} accessibilityRole="radiogroup">
                  {turf.formats.map((f) => (
                    <Chip key={f} label={`${f}, ${taka(shareOf(turf.pricePerHour, minPlayers(f)))} each`} active={fmt === f} onPress={() => setFormat(f)} />
                  ))}
                </View>
              ) : null}
              <Segmented
                value={level}
                onChange={setLevel}
                options={[
                  { value: 'Casual', label: 'Casual' },
                  { value: 'Competitive', label: 'Competitive' },
                ]}
              />
              {isCaptain && myTeam ? (
                <Pressable
                  accessibilityRole="switch"
                  accessibilityState={{ checked: forTeam }}
                  accessibilityLabel={`Invite ${myTeam.name}`}
                  onPress={() => { tap(); setForTeam((f) => !f); }}
                  style={[styles.teamChip, forTeam && { borderColor: color.accent, backgroundColor: color.accentSoft }]}>
                  <View style={[styles.teamDot, { backgroundColor: myTeam.kit }]} />
                  <Txt v="label" style={{ flex: 1 }}>{myTeam.name}</Txt>
                  <Txt v="caption" tint={forTeam ? color.accent : color.inkFaint}>{forTeam ? 'Inviting' : 'Invite team'}</Txt>
                </Pressable>
              ) : null}
              <Txt v="caption">If more than {min} join, everyone pays less: the extra comes back as points after kick-off.</Txt>
            </View>
          ) : null}
        </Section>
      ) : null}

      {player && isTonight && free.length ? (
        <Card
          onPress={() => router.push({ pathname: '/host', params: { turfId: turf.id, hour: String(hour != null && free.includes(hour) ? hour : free[0]) } })}
          label={`Short of players? Start an open game at ${hourLabel(hour != null && free.includes(hour) ? hour : free[0])} and we’ll fill it with players nearby`}
          style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
          <View style={styles.hostIcon}>
            <Icon name="account-multiple-plus" tint={color.accent} />
          </View>
          <View style={{ flex: 1 }}>
            <Txt v="headline">Rather pay at the turf?</Txt>
            <Txt v="label">Start an open game at {hourLabel(hour != null && free.includes(hour) ? hour : free[0])}. Everyone pays their part at the turf, and it books itself when it’s full.</Txt>
          </View>
          <Icon name="chevron-right" tint={color.inkFaint} />
        </Card>
      ) : null}

      {paying ? (
        <PayShareSheet
          shareId={paying.shareId}
          onClose={() => {
            const slotId = paying.slotId;
            setPaying(null);
            // The server can refuse the hold after the phone showed it; then there's no game to open.
            if (useLineUp.getState().slots[slotId]) router.replace({ pathname: '/lobby/[id]', params: { id: slotId } });
          }}
        />
      ) : null}
    </Screen>
  );
}

function Option({ icon, title, body, selected, disabled, onPress }: { icon: 'account-group-outline' | 'cash'; title: string; body: string; selected: boolean; disabled?: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ selected, disabled }}
      accessibilityLabel={`${title}. ${body}`}
      disabled={disabled}
      onPress={() => {
        tap();
        onPress();
      }}
      style={[styles.option, selected && { borderColor: color.accent, backgroundColor: color.accentSoft }, disabled && { opacity: 0.55 }]}>
      <Icon name={icon} tint={selected ? color.accent : color.ink} />
      <View style={{ flex: 1, gap: 2 }}>
        <Txt v="headline">{title}</Txt>
        <Txt v="label">{body}</Txt>
      </View>
      <Icon name={selected ? 'radiobox-marked' : 'radiobox-blank'} tint={selected ? color.accent : color.lineStrong} />
    </Pressable>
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
  option: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md, padding: space.md, borderRadius: radius.md, borderWidth: 1.5, borderColor: color.line },
  teamChip: { flexDirection: 'row', alignItems: 'center', gap: space.sm, padding: space.md, borderRadius: radius.md, borderWidth: 1.5, borderColor: color.line },
  teamDot: { width: 14, height: 14, borderRadius: 7 },
}));
