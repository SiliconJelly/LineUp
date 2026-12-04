import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { positionName } from '@/components/profile';
import { Button, Chip, Screen, Section, Segmented, Txt } from '@/components/ui';
import { nightKey, shiftNight } from '@/data/game';
import { dayKeyLabel, MAX_PARTY, rankDeck, type DeckFilter, type DeckWindow } from '@/data/solo';
import type { Format, Position } from '@/data/types';
import { useHere } from '@/hooks/useHere';
import { useNow } from '@/hooks/useNow';
import { ME_ID, useLineUp } from '@/store/useLineUp';
import { themed } from '@/theme/scheme';
import { space } from '@/theme/tokens';

const RADII = [2, 5, 10, 20];
const POSITIONS: (Position | 'any')[] = ['any', 'GK', 'DEF', 'MID', 'FWD'];
const FORMATS: (Format | 'any')[] = ['any', '5-a-side', '6-a-side', '7-a-side'];

/** Play now: already filled in from your profile. One tap shows the deck. */
export default function PlayNow() {
  const me = useLineUp((s) => s.players[ME_ID]);
  const slots = useLineUp((s) => s.slots);
  const shares = useLineUp((s) => s.shares);
  const requests = useLineUp((s) => s.seatRequests);
  const turfs = useLineUp((s) => s.turfs);
  const players = useLineUp((s) => s.players);
  const connections = useLineUp((s) => s.connections);
  const blocked = useLineUp((s) => s.blocked);
  const skipped = useLineUp((s) => s.skipped);
  const saveAutoJoin = useLineUp((s) => s.saveAutoJoin);
  const toast = useLineUp((s) => s.showToast);
  const here = useHere();
  const now = useNow(60_000);
  const tonight = nightKey(now);
  const [f, setF] = useState<DeckFilter>({ window: 'tonight', radiusKm: 10, position: me?.position ?? 'any', format: 'any', night: shiftNight(tonight, 2) });
  const set = (p: Partial<DeckFilter>) => setF((x) => ({ ...x, ...p }));
  const [party, setParty] = useState<string[]>([]);
  const friends = Object.keys(connections).filter((id) => connections[id] === 'connected' && players[id]);
  const toggle = (id: string) => setParty((x) => (x.includes(id) ? x.filter((y) => y !== id) : x.length < MAX_PARTY ? [...x, id] : x));
  const night = f.window === 'pick' ? (f.night ?? tonight) : f.window === 'tomorrow' ? shiftNight(tonight, 1) : tonight;

  // With friends, the server (or the demo) finds a game with room for all of you and asks for you.
  const findForUs = () => {
    const r = saveAutoJoin({ night, format: f.format === 'any' ? undefined : f.format, radiusKm: f.radiusKm, party, at: here.coords });
    if (!r.ok) return toast(r.error);
    if (!r.requestId) toast('Looking. We’ll ask to join as soon as a game has room for all of you');
    router.push('/requests');
  };

  const count = rankDeck({
    slots,
    shares,
    requests,
    turfs,
    players,
    rosters: {},
    connections,
    blocked,
    skipped: skipped.night === tonight ? skipped.ids : [],
    here: here.coords,
    me: ME_ID,
    filter: f,
    tonight,
    now,
  }).length;
  const when = f.window === 'pick' ? dayKeyLabel(f.night ?? tonight) : { now: 'Now', tonight: 'Tonight', tomorrow: 'Tomorrow', pick: '' }[f.window];

  return (
    <Screen
      back
      title="Play now"
      subtitle={`${when} · within ${f.radiusKm} km · ${f.position === 'any' ? 'any position' : f.position}`}
      footer={
        <>
          <Txt v="label" style={{ flex: 1 }} accessibilityLiveRegion="polite">
            {party.length
              ? `You + ${party.length}: we ask for a game with ${party.length + 1} seats`
              : count
                ? `${count} ${count === 1 ? 'game needs' : 'games need'} players`
                : 'Nothing yet. See what’s close anyway'}
          </Txt>
          {party.length ? (
            <Button label="Find a game for us" onPress={findForUs} />
          ) : (
            <Button
              label="Show me games"
              onPress={() => router.push({ pathname: '/solo/deck', params: { window: f.window, night: f.night ?? '', radius: String(f.radiusKm), position: f.position, format: f.format } })}
            />
          )}
        </>
      }>
      <Section title="When">
        <Segmented<DeckWindow>
          value={f.window}
          onChange={(window) => set({ window })}
          options={[
            { value: 'now', label: 'Now' },
            { value: 'tonight', label: 'Tonight' },
            { value: 'tomorrow', label: 'Tomorrow' },
            { value: 'pick', label: 'Pick' },
          ]}
        />
        {f.window === 'pick' ? (
          <View style={styles.wrap} accessibilityRole="radiogroup">
            {Array.from({ length: 6 }, (_, i) => shiftNight(tonight, i + 2)).map((n) => (
              <Chip key={n} label={dayKeyLabel(n)} active={f.night === n} onPress={() => set({ night: n })} />
            ))}
          </View>
        ) : null}
      </Section>

      <Section title="How far">
        <View style={styles.wrap} accessibilityRole="radiogroup">
          {RADII.map((r) => (
            <Chip key={r} label={`${r} km`} active={f.radiusKm === r} onPress={() => set({ radiusKm: r })} />
          ))}
        </View>
      </Section>

      <Section title="You play">
        <View style={styles.wrap} accessibilityRole="radiogroup">
          {POSITIONS.map((p) => (
            <Chip key={p} label={p === 'any' ? 'Anywhere' : positionName[p]} active={f.position === p} onPress={() => set({ position: p })} />
          ))}
        </View>
      </Section>

      <Section title="Format">
        <View style={styles.wrap} accessibilityRole="radiogroup">
          {FORMATS.map((x) => (
            <Chip key={x} label={x === 'any' ? 'Any' : x} active={f.format === x} onPress={() => set({ format: x })} />
          ))}
        </View>
      </Section>

      {friends.length ? (
        <Section title="Coming with friends">
          <View style={styles.wrap}>
            {friends.map((id) => (
              <Chip key={id} label={players[id].name.split(' ')[0]} active={party.includes(id)} onPress={() => toggle(id)} />
            ))}
          </View>
          <Txt v="caption">
            Up to {MAX_PARTY}: with you that’s half a squad. We find a game with room for all of you and ask the booker. When they say yes, each of you pays your own share.
          </Txt>
        </Section>
      ) : null}

      <Txt v="caption">Every game costs the same share for everyone. If more people join, you get the difference back as points after kick-off.</Txt>
    </Screen>
  );
}

const styles = themed(() => StyleSheet.create({ wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm } }));
