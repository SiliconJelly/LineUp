import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { backendEnabled } from '@/backend/client';
import { applyDraft, holdSlot, serverAvailability } from '@/booking/actions';
import { availability, fillLineup, formatOf, HOLD_MIN, kitName, moveSpot, nextNights, OPEN_NIGHTS, perSideOf, pickKits, priceFor, shareOf, shuffleLineup, type LineupGame, type SlotInfo } from '@/booking/rules';
import { creditFor, passAt, turfCredit, useBook } from '@/booking/useBook';
import { FriendPicker, NightStrip, SlotGrid, Toggle } from '@/components/booking';
import { LineupSheet, sideNameFor } from '@/components/lineup';
import { InviteGate } from '@/components/verify';
import { frosted } from '@/components/glass';
import { Avatar, Button, Card, hourLabel, Icon, Screen, Section, taka, tap, Txt, type IconName } from '@/components/ui';
import type { Side, Spot } from '@/data/types';
import { distanceLabel } from '@/data/game';
import { areaCoords, metres } from '@/data/nearby';
import { useHere } from '@/hooks/useHere';
import { ME_ID, useLineUp } from '@/store/useLineUp';
import { themed } from '@/theme/scheme';
import { color, font, look, radius, space } from '@/theme/tokens';

/** Areas you can browse turfs in. "Near me" uses your location. */
const AREAS = ['Near me', 'Dhanmondi', 'Gulshan', 'Banani', 'Mirpur', 'Uttara', 'Mohammadpur', 'Bashundhara'];
/** How far from an area's middle its turfs can be. */
const AREA_KM = 6;

const STEPS: { icon: IconName; text: string }[] = [
  { icon: 'timer-sand', text: `We hold the slot for ${HOLD_MIN} minutes. Pay your share and it’s held until 3 hours before kick-off.` },
  { icon: 'account-multiple-plus', text: 'Send the link. Every friend pays their own share from their phone.' },
  { icon: 'check-decagram', text: 'Booked the moment the last share is in. Nobody fronts the whole pitch.' },
];

function Chips({ options, value, onChange, label }: { options: string[]; value: string; onChange: (v: string) => void; label: string }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm, paddingRight: space.lg }} accessibilityRole="radiogroup" accessibilityLabel={label}>
      {options.map((o) => {
        const on = o === value;
        return (
          <Pressable
            key={o}
            accessibilityRole="radio"
            accessibilityState={{ selected: on }}
            onPress={() => {
              tap();
              onChange(o);
            }}
            style={[styles.chip, frosted(), on && { backgroundColor: look.pick, borderColor: look.pick }]}>
            {o === 'Near me' ? <Icon name="crosshairs-gps" size={16} tint={on ? look.onPick : color.accent} /> : null}
            <Txt v="label" tint={on ? look.onPick : color.ink} style={{ fontFamily: font.bodySemi }}>
              {o}
            </Txt>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

/**
 * Book a pitch in shares: you choose the area, the turf, the night, how long
 * and the slot. Holding it opens the game room, where friends join from a link
 * and each pays their own share.
 */
export default function Book() {
  const params = useLocalSearchParams<{ turfId?: string; date?: string; hour?: string }>();
  const here = useHere();
  const turfs = useLineUp((s) => s.turfs);
  const teams = useLineUp((s) => s.teams);
  const bookings = useLineUp((s) => s.bookings);
  const games = useBook((s) => s.games);
  const blocks = useBook((s) => s.blocks);

  const [area, setArea] = useState(() => (params.turfId && turfs[params.turfId] ? (AREAS.find((a) => turfs[params.turfId!].area.startsWith(a)) ?? 'Near me') : 'Near me'));
  const from = area === 'Near me' ? here.coords : areaCoords(area);
  const list = useMemo(() => {
    const all = Object.values(turfs).sort((a, b) => metres(from, a.coords) - metres(from, b.coords));
    if (area === 'Near me') return all.slice(0, 10);
    const inArea = all.filter((t) => metres(from, t.coords) <= AREA_KM * 1000);
    return inArea.length ? inArea : all.slice(0, 4);
  }, [turfs, from, area]);

  const [picked, setPicked] = useState(params.turfId && turfs[params.turfId] ? params.turfId : undefined);
  const turfId = picked && list.some((t) => t.id === picked) ? picked : list[0]?.id;
  const turf = turfId ? turfs[turfId] : undefined;
  // A team that cancelled here has a pass: reschedule credit, and the newest night a day early.
  const pass = useBook((s) => passAt(s, turfId));
  const rebook = useBook((s) => turfCredit(s, turfId));
  const credit = useBook((s) => creditFor(s, turfId));
  const nightCount = pass ? OPEN_NIGHTS + 1 : OPEN_NIGHTS;
  const [pickedDate, setDate] = useState(params.date ?? nextNights(1)[0].key);
  const date = nextNights(nightCount).some((n) => n.key === pickedDate) ? pickedDate : nextNights(1)[0].key;
  const earlyNight = pass ? nextNights(nightCount)[OPEN_NIGHTS] : undefined;
  const [perSide, setPerSide] = useState(() => (turf ? perSideOf(turf.formats[0]) : 5));
  const [minutes, setMinutes] = useState<60 | 90>(60);
  const [hour, setHour] = useState<number | null>(params.hour ? Number(params.hour) : null);
  const memberOf = Object.values(teams).filter((t) => t.memberIds.includes(ME_ID));
  const [teamId, setTeamId] = useState<string | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const side = turf && !turf.formats.includes(formatOf(perSide)) ? perSideOf(turf.formats[0]) : perSide;

  // Your team before booking: who's coming, the kits, and LineUp's positions and numbers.
  const players = useLineUp((s) => s.players);
  const friends = useBook((s) => s.friends);
  const toast = useLineUp((s) => s.showToast);
  const prefOf = (id: string) => players[id]?.position;
  const [draft, setDraft] = useState<{ kits: { A: string; B: string }; spots: Spot[] }>(() => {
    // Dealt out once; changes come from you, the shuffle, or new players.
    const g = fillLineup({ kind: 'squad', perSide: 5, hostId: ME_ID, kits: pickKits(), spots: [{ playerId: ME_ID, side: 'A', via: 'host' }] }, (id) => useLineUp.getState().players[id]?.position);
    return { kits: g.kits!, spots: g.spots };
  });
  const [managing, setManaging] = useState(false);
  const [adding, setAdding] = useState(false);
  const draftGame: LineupGame = { kind: 'squad', perSide: side, hostId: ME_ID, kits: draft.kits, spots: draft.spots.slice(0, 2 * side) };
  const pool = [...new Set([...friends, ...(teamId ? (teams[teamId]?.memberIds ?? []) : [])])].filter((id) => id !== ME_ID && players[id] && !draft.spots.some((x) => x.playerId === id));
  const addToDraft = (ids: string[]) =>
    setDraft((d) => {
      let spots = d.spots;
      for (const playerId of ids) {
        const a = spots.filter((x) => x.side === 'A').length;
        const b = spots.filter((x) => x.side === 'B').length;
        spots = [...spots, { playerId, side: (a <= b ? 'A' : 'B') as Side, via: 'friend' as const }];
      }
      return { ...d, spots: fillLineup({ ...draftGame, spots }, prefOf).spots };
    });

  // The server knows every booking and calendar block; offline, work it out here.
  const [remote, setRemote] = useState<{ key: string; slots: SlotInfo[] } | null>(null);
  const key = `${turfId}:${date}`;
  useEffect(() => {
    if (!backendEnabled || !turfId) return;
    let on = true;
    serverAvailability(turfId, date)
      .then((r) => on && setRemote({ key: `${turfId}:${date}`, slots: r.map((x) => ({ hour: x.hour, state: x.state, minutesFree: (x.minutes_free as 0 | 60 | 90) ?? 0 })) }))
      .catch(() => {});
    return () => {
      on = false;
    };
  }, [turfId, date]);
  const legacy = Object.values(bookings).filter((b) => b.turfId === turfId && b.date === date).map((b) => b.hour);
  const slots = turf ? (remote?.key === key ? remote.slots : availability(turf, date, Object.values(games), blocks, legacy)) : [];
  const slot = slots.find((s) => s.hour === hour);
  const fits = !!slot && slot.state === 'free' && slot.minutesFree >= minutes;

  const price = turf ? priceFor(turf, minutes) : 0;
  const share = shareOf(price, side);
  const off = Math.min(credit, share);

  const hold = async () => {
    if (!turf || hour == null || !fits) return;
    setBusy(true);
    setError(null);
    const r = await holdSlot({ turfId: turf.id, date, hour, minutes, perSide: side, kind: 'squad', teamId });
    if ('error' in r) {
      setBusy(false);
      return setError(r.error);
    }
    // The team you arranged comes with you: kits, players, positions and numbers.
    const applied = await applyDraft(r.ok, { kits: draftGame.kits!, spots: draftGame.spots });
    setBusy(false);
    if (applied.skipped) toast(`Send ${applied.skipped === 1 ? 'your friend' : 'your friends'} the link to join`);
    tap('success');
    router.replace({ pathname: '/squad/[id]', params: { id: r.ok, fresh: '1' } });
  };

  return (
    <Screen
      back
      title="Book a pitch"
      subtitle="Your turf, your time. Split it with friends."
      footer={
        <View style={{ gap: space.sm, width: '100%' }}>
          {fits ? (
            <View style={styles.sum} accessible accessibilityLabel={`${taka(price)} pitch, ${2 * side} players, ${taka(share)} each${off ? `, you pay ${taka(share - off)} after your bonus` : ''}`}>
              <View style={{ flex: 1 }}>
                <Txt v="caption">
                  {taka(price)} ÷ {2 * side} players
                </Txt>
                <Txt v="headline">
                  Your share{' '}
                  {off ? (
                    <Txt v="headline" tint={color.inkFaint} style={{ textDecorationLine: 'line-through' }}>
                      {taka(share)}
                    </Txt>
                  ) : null}{' '}
                  {taka(share - off)}
                </Txt>
              </View>
              {off ? (
                <View style={styles.offBadge}>
                  <Icon name="tag-outline" size={14} tint={color.onAccent} />
                  <Txt v="caption" tint={color.onAccent} style={{ fontFamily: font.bodySemi }}>
                    −{taka(off)}
                  </Txt>
                </View>
              ) : null}
            </View>
          ) : null}
          {error ? (
            <Txt v="label" tint={color.live} accessibilityRole="alert">
              {error}
            </Txt>
          ) : null}
          <Button icon="account-multiple-plus" label={busy ? 'Holding…' : fits ? `Hold ${hourLabel(hour!)} and invite friends` : 'Pick a time'} disabled={busy || !fits} onPress={hold} />
        </View>
      }>
      <Section title="Area">
        <Chips
          label="Area"
          options={AREAS}
          value={area}
          onChange={(a) => {
            setArea(a);
            setPicked(undefined);
            setHour(null);
          }}
        />
      </Section>

      <Section title={`Turfs${area === 'Near me' ? ' near you' : ` in ${area}`}`}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm, paddingRight: space.lg }} accessibilityRole="radiogroup">
          {list.map((t) => {
            const on = t.id === turfId;
            return (
              <Pressable
                key={t.id}
                accessibilityRole="radio"
                accessibilityState={{ selected: on }}
                accessibilityLabel={`${t.name}, ${t.area}, ${distanceLabel(metres(from, t.coords))}, ${taka(t.pricePerHour)} an hour`}
                onPress={() => {
                  tap();
                  setPicked(t.id);
                  setHour(null);
                }}
                style={({ pressed }) => [styles.turf, frosted(), on && { borderColor: color.accent, backgroundColor: color.accentSoft }, pressed && { transform: [{ scale: 0.98 }] }]}>
                <Txt v="headline" numberOfLines={1}>
                  {t.name}
                </Txt>
                <Txt v="label" numberOfLines={1}>
                  {t.area}, {distanceLabel(metres(from, t.coords))}
                </Txt>
                <Txt v="label" tint={color.ink} style={{ fontFamily: font.bodySemi }}>
                  {taka(t.pricePerHour)}/hr
                </Txt>
              </Pressable>
            );
          })}
        </ScrollView>
      </Section>

      <Section title="Your team">
        <View style={[styles.team, frosted()]}>
          <View style={styles.teamTop}>
            <View style={styles.kitPair} accessibilityLabel={`${kitName(draftGame.kits?.A)} side against ${kitName(draftGame.kits?.B)} side`}>
              <View style={[styles.kitBig, { backgroundColor: draftGame.kits?.A }]} />
              <View style={[styles.kitBig, styles.kitBack, { backgroundColor: draftGame.kits?.B }]} />
            </View>
            <View style={{ flex: 1 }}>
              <Txt v="headline">
                {draftGame.spots.length === 1 ? 'Just you so far' : `You and ${draftGame.spots.length - 1} ${draftGame.spots.length === 2 ? 'other' : 'others'}`}
              </Txt>
              <Txt v="label">
                {kitName(draftGame.kits?.A)} v {kitName(draftGame.kits?.B)}. LineUp dealt out positions and numbers.
              </Txt>
            </View>
          </View>
          {draftGame.spots.length > 1 ? (
            <View style={styles.faces}>
              {draftGame.spots.slice(0, 8).map((x) => (
                <Avatar key={x.playerId} name={players[x.playerId]?.name ?? 'You'} sizePx={32} kit={draftGame.kits?.[x.side]} />
              ))}
            </View>
          ) : null}
          <View style={{ flexDirection: 'row', gap: space.sm }}>
            <Button compact kind="secondary" icon="account-group-outline" label="Manage your team" style={{ flex: 1 }} onPress={() => setManaging(true)} />
          </View>
          <InviteGate compact>
            <Button compact kind="ghost" icon="account-multiple-plus" label="Add players now" onPress={() => setAdding(true)} />
          </InviteGate>
          <Txt v="caption">Everyone you add pays their own share once the slot is held. Or skip this and send the link after.</Txt>
        </View>
      </Section>

      {memberOf.length ? (
        <Section title="Book for">
          <Chips
            label="Book for"
            options={['Friends', ...memberOf.map((t) => t.name)]}
            value={memberOf.find((t) => t.id === teamId)?.name ?? 'Friends'}
            onChange={(n) => setTeamId(memberOf.find((t) => t.name === n)?.id)}
          />
        </Section>
      ) : null}

      <Section title="When">
        {pass && turf && earlyNight ? (
          <View style={[styles.pass, frosted()]} accessibilityRole="summary">
            <Icon name="calendar-sync-outline" tint={color.accent} />
            <Txt v="label" tint={color.ink} style={{ flex: 1 }}>
              {rebook ? `${taka(rebook)} credit to rebook at ${turf.name}. ` : ''}
              {earlyNight.weekday} opens to your team a day before anyone else. Until{' '}
              {new Date(pass.until).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}.
            </Txt>
          </View>
        ) : null}
        <NightStrip
          days={nightCount}
          value={date}
          onChange={(d) => {
            setDate(d);
            setHour(null);
          }}
        />
      </Section>

      <View style={{ gap: space.sm }}>
        <Toggle
          label="Players a side"
          value={side}
          onChange={(v) => setPerSide(v)}
          options={[5, 6, 7].map((n) => ({ value: n, label: `${n}-a-side`, caption: `${2 * n} players`, disabled: !!turf && !turf.formats.includes(formatOf(n)) }))}
        />
        <Toggle
          label="How long"
          value={minutes}
          onChange={(v) => setMinutes(v)}
          options={[
            { value: 60 as const, label: '1 hour', caption: turf ? taka(priceFor(turf, 60)) : undefined },
            { value: 90 as const, label: '1½ hours', caption: turf ? taka(priceFor(turf, 90)) : undefined },
          ]}
        />
      </View>

      <Section title={`Kick-off at ${turf?.name ?? 'the turf'}, ${nextNights(8).find((n) => n.key === date)?.weekday ?? ''}`}>
        <SlotGrid slots={slots} minutes={minutes} value={hour} onChange={setHour} price={price} />
      </Section>

      <LineupSheet
        open={managing}
        onClose={() => setManaging(false)}
        game={draftGame}
        me={ME_ID}
        sideName={sideNameFor(draftGame, () => undefined)}
        canLead={() => true}
        onSpot={(who, patch) => {
          const r = moveSpot(draftGame, who, patch, prefOf);
          if ('error' in r) return r.error;
          setDraft({ kits: r.ok.kits!, spots: r.ok.spots });
          return null;
        }}
        onKit={(s, hex) => {
          if (draftGame.kits?.[s === 'A' ? 'B' : 'A'].toLowerCase() === hex.toLowerCase()) return 'The other side wears that. Pick another.';
          setDraft((d) => ({ ...d, kits: { ...d.kits, [s]: hex } }));
          return null;
        }}
        onShuffle={() => {
          const g = shuffleLineup(draftGame, ['A', 'B'], prefOf);
          setDraft({ kits: g.kits!, spots: g.spots });
          return null;
        }}
      />
      <FriendPicker open={adding} onClose={() => setAdding(false)} pool={pool} max={2 * side - draftGame.spots.length} title="Add players" onAdd={addToDraft} />

      <Card style={{ gap: space.md }}>
        <Txt v="headline">How booking works</Txt>
        {STEPS.map((s) => (
          <View key={s.text} style={styles.step}>
            <View style={styles.stepIcon}>
              <Icon name={s.icon} size={18} tint={color.accent} />
            </View>
            <Txt v="body" style={{ flex: 1 }}>
              {s.text}
            </Txt>
          </View>
        ))}
        <Pressable accessibilityRole="link" onPress={() => router.push('/kickoff-new')} style={styles.alt}>
          <Icon name="whistle" size={18} tint={color.accent} />
          <Txt v="label" tint={color.ink} style={{ flex: 1 }}>
            Short of players or need opponents? Start a Kickoff and LineUp organises it.
          </Txt>
          <Icon name="chevron-right" size={18} tint={color.inkFaint} />
        </Pressable>
      </Card>
    </Screen>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    pass: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md, borderRadius: radius.card, backgroundColor: color.glass, borderWidth: 1, borderColor: look.edge },
    team: { gap: space.md, padding: space.lg, borderRadius: radius.card, backgroundColor: color.glass, borderWidth: 1, borderColor: look.edge },
    teamTop: { flexDirection: 'row', alignItems: 'center', gap: space.md },
    kitPair: { width: 52, height: 40 },
    kitBig: { position: 'absolute', left: 0, top: 0, width: 36, height: 36, borderRadius: 18, borderWidth: 2, borderColor: color.bg },
    kitBack: { left: 18, top: 4 },
    faces: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
    chip: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, paddingHorizontal: space.md, borderRadius: radius.pill, backgroundColor: color.glass, borderWidth: 1, borderColor: look.edge },
    turf: { width: 184, gap: 2, padding: space.md, borderRadius: radius.card, backgroundColor: color.glass, borderWidth: 1.5, borderColor: look.edge },
    step: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md },
    stepIcon: { width: 36, height: 36, borderRadius: 18, backgroundColor: color.accentSoft, alignItems: 'center', justifyContent: 'center' },
    alt: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 48, paddingTop: space.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line },
    sum: { flexDirection: 'row', alignItems: 'center', gap: space.md },
    offBadge: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: space.sm, paddingVertical: 6, borderRadius: radius.pill, backgroundColor: color.accent },
  }),
);
