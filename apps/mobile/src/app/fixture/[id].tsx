import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Avatar, Button, Card, Chip, firstName, KitSwatch, Screen, Section, Txt } from '@/components/ui';
import type { GameMode } from '@/data/types';
import { useLineUp } from '@/store/useLineUp';
import { themed } from '@/theme/scheme';
import { color, space } from '@/theme/tokens';

const HALVES = [10, 15, 20, 25];

/** Kick-off for a cup fixture: the two squads and the length of each half. */
export default function FixtureSetup() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const m = useLineUp((s) => s.matches[id]);
  const teams = useLineUp((s) => s.teams);
  const players = useLineUp((s) => s.players);
  const turfs = useLineUp((s) => s.turfs);
  const session = useLineUp((s) => s.session);
  const start = useLineUp((s) => s.startFixture);
  const [half, setHalf] = useState(m ? Math.round(m.durationMin / 2) : 25);

  if (!m) {
    return (
      <Screen back title="Fixture not found">
        <Txt v="dim">The organiser may have moved it.</Txt>
      </Screen>
    );
  }
  const home = teams[m.homeId];
  const away = teams[m.awayId];
  if (!home || !away) return null;
  const allowed = session?.userId === m.refereeId || (session?.role === 'owner' && session.turfId === m.turfId);

  return (
    <Screen
      back
      title={`${home.short} v ${away.short}`}
      subtitle={`${m.round ?? 'Cup fixture'}, ${m.kickoff} at ${turfs[m.turfId]?.name}`}
      footer={
        <Button
          icon="whistle"
          label={`Kick off, ${half} min halves`}
          disabled={!allowed}
          style={{ flex: 1 }}
          onPress={() => {
            const mode: GameMode = { kind: 'timed', halves: 2, halfMin: half };
            const gid = start(m.id, mode);
            router.replace({ pathname: '/game/[id]', params: { id: gid } });
          }}
        />
      }>
      {!allowed ? <Txt v="label" tint={color.warn}>Only the assigned referee can start this fixture.</Txt> : null}
      <View style={{ flexDirection: 'row', gap: space.md }}>
        {[home, away].map((t, i) => (
          <Card key={t.id} style={{ flex: 1, gap: space.md }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
              <KitSwatch kit={t.kit} sizePx={16} />
              <Txt v="headline" numberOfLines={1} style={{ flex: 1 }}>
                {t.short}
              </Txt>
            </View>
            <Txt v="caption">{i === 0 ? 'Home' : 'Away'}, {t.memberIds.length} players</Txt>
            <View style={{ gap: space.sm }}>
              {t.memberIds.map((pid) => (
                <View key={pid} style={styles.player}>
                  <Avatar name={players[pid]?.name ?? '?'} sizePx={28} />
                  <Txt v="label" tint={color.ink} numberOfLines={1} style={{ flex: 1 }}>
                    {firstName(players[pid]?.name)}
                  </Txt>
                </View>
              ))}
            </View>
          </Card>
        ))}
      </View>

      <Section title="Each half">
        <View style={styles.wrap}>
          {HALVES.map((h) => (
            <Chip key={h} label={`${h} min`} active={half === h} onPress={() => setHalf(h)} />
          ))}
        </View>
        <Txt v="caption">The score, scorers and cards go straight into the cup table and the Golden Boot as you log them.</Txt>
      </Section>
    </Screen>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    player: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
    wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  }),
);
