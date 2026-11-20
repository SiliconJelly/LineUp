import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Button, Card, Chip, firstName, Icon, KitSwatch, Screen, Section, Segmented, tap, Txt } from '@/components/ui';
import { balance, clockTime, modeLabel, playingMin, slotStart, SIDE_KIT, SIDE_NAME } from '@/data/game';
import type { Format, GameMode, Side } from '@/data/types';
import { useNow } from '@/hooks/useNow';
import { useLineUp } from '@/store/useLineUp';
import { color, radius, space } from '@/theme/tokens';
import { themed } from '@/theme/scheme';

const HALF_LENGTHS = [10, 15, 20, 25];
const TARGETS = [3, 5, 7];
const CAPS = [20, 30, 45];
/** A breather between halves, counted when checking the game fits the slot. */
const BREAK_MIN = 3;

function Choice({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <View style={{ gap: space.sm }}>
      <Txt v="label">{label}</Txt>
      <View style={styles.wrap}>{children}</View>
    </View>
  );
}

export default function GameSetup() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const booking = useLineUp((s) => s.bookings[id]);
  const turf = useLineUp((s) => (booking ? s.turfs[booking.turfId] : undefined));
  const players = useLineUp((s) => s.players);
  const startGame = useLineUp((s) => s.startGame);
  const now = useNow(30_000);

  const [format, setFormat] = useState<Format | null>(null);
  const [kind, setKind] = useState<GameMode['kind']>('timed');
  const [halves, setHalves] = useState<1 | 2>(2);
  const [halfMin, setHalfMin] = useState(20);
  const [target, setTarget] = useState(5);
  const [capMin, setCapMin] = useState(30);
  /** Players moved by hand. Everyone else follows the balanced split. */
  const [moves, setMoves] = useState<Record<string, Side>>({});

  if (!booking || !turf) return null;

  const fmt = format ?? turf.formats[0];
  const mode: GameMode = kind === 'timed' ? { kind, halves, halfMin } : { kind, target, capMin };
  const here = booking.rosterIds.filter((pid) => booking.checkedInIds.includes(pid));
  const balanced = balance(here, players);
  const sideOf = (pid: string): Side => moves[pid] ?? (balanced.A.includes(pid) ? 'A' : 'B');
  const sides: Record<Side, string[]> = { A: here.filter((p) => sideOf(p) === 'A'), B: here.filter((p) => sideOf(p) === 'B') };
  const finish = now + (playingMin(mode) + (kind === 'timed' && halves === 2 ? BREAK_MIN : 0)) * 60_000;
  const slotEnd = slotStart(booking.hour, now) + 60 * 60_000;
  const overruns = finish > slotEnd;
  const perSide = Number(fmt[0]);
  const ready = sides.A.length > 0 && sides.B.length > 0;

  return (
    <Screen
      back
      title="New game"
      subtitle={`${turf.name}, ${here.length} players here`}
      footer={
        <Button
          icon="whistle"
          label={ready ? `Kick off, ${sides.A.length} v ${sides.B.length}` : 'Each side needs a player'}
          disabled={!ready}
          style={{ flex: 1 }}
          onPress={() => {
            const gameId = startGame(booking.id, { format: fmt, mode, sides });
            tap('success');
            router.replace({ pathname: '/game/[id]', params: { id: gameId } });
          }}
        />
      }>
      <Section title="Match type">
        <Segmented
          value={kind}
          onChange={setKind}
          options={[
            { value: 'timed', label: 'Timed' },
            { value: 'race', label: 'First to' },
          ]}
        />
        <Card style={{ gap: space.lg }}>
          {kind === 'timed' ? (
            <>
              <Choice label="Periods">
                <Chip label="One period" active={halves === 1} onPress={() => setHalves(1)} />
                <Chip label="Two halves" active={halves === 2} onPress={() => setHalves(2)} />
              </Choice>
              <Choice label={halves === 2 ? 'Minutes each half' : 'Minutes'}>
                {HALF_LENGTHS.map((m) => (
                  <Chip key={m} label={`${m}`} active={halfMin === m} onPress={() => setHalfMin(m)} />
                ))}
              </Choice>
            </>
          ) : (
            <>
              <Choice label="Goals to win">
                {TARGETS.map((t) => (
                  <Chip key={t} label={`First to ${t}`} active={target === t} onPress={() => setTarget(t)} />
                ))}
              </Choice>
              <Choice label="Time cap, minutes">
                {CAPS.map((m) => (
                  <Chip key={m} label={`${m}`} active={capMin === m} onPress={() => setCapMin(m)} />
                ))}
              </Choice>
            </>
          )}
          <Choice label="Format">
            {turf.formats.map((f) => (
              <Chip key={f} label={f} active={fmt === f} onPress={() => setFormat(f)} />
            ))}
          </Choice>
          <View style={[styles.fit, overruns && { backgroundColor: color.warnSoft }]} accessibilityLiveRegion="polite">
            <Icon name={overruns ? 'clock-alert-outline' : 'clock-check-outline'} size={18} tint={overruns ? color.warn : color.accent} />
            <Txt v="label" tint={overruns ? color.warn : color.accent} style={{ flex: 1 }}>
              {modeLabel(mode)}. Ends around {clockTime(finish)}
              {overruns ? `, after your slot ends at ${clockTime(slotEnd)}` : ''}.
            </Txt>
          </View>
        </Card>
      </Section>

      <Section title="Sides" action={{ label: 'Rebalance', onPress: () => setMoves({}) }}>
        <Txt v="caption">Split evenly by rating. Tap a player to swap them across.</Txt>
        <View style={styles.sides}>
          {(['A', 'B'] as const).map((side) => (
            <Card key={side} padded={false} style={{ flex: 1, overflow: 'hidden' }}>
              <View style={styles.sideHead}>
                <KitSwatch kit={SIDE_KIT[side]} sizePx={16} />
                <Txt v="headline" style={{ flex: 1 }}>
                  {SIDE_NAME[side]}
                </Txt>
                <Txt v="label" tint={sides[side].length > perSide ? color.warn : undefined}>
                  {sides[side].length}/{perSide}
                </Txt>
              </View>
              {sides[side].map((pid) => (
                <Pressable
                  key={pid}
                  accessibilityRole="button"
                  accessibilityLabel={`${players[pid].name}, ${SIDE_NAME[side]}. Move to ${SIDE_NAME[side === 'A' ? 'B' : 'A']}`}
                  onPress={() => {
                    tap();
                    setMoves((m) => ({ ...m, [pid]: side === 'A' ? 'B' : 'A' }));
                  }}
                  style={({ pressed }) => [styles.player, pressed && { backgroundColor: color.surfaceAlt }]}>
                  <Txt numberOfLines={1} style={{ flex: 1 }}>
                    {firstName(players[pid].name)}
                  </Txt>
                  <Icon name={side === 'A' ? 'arrow-right' : 'arrow-left'} size={16} tint={color.inkFaint} />
                </Pressable>
              ))}
              {sides[side].length === 0 ? (
                <Txt v="caption" style={{ padding: space.md }}>
                  Nobody yet
                </Txt>
              ) : null}
            </Card>
          ))}
        </View>
      </Section>
    </Screen>
  );
}

const styles = themed(() => StyleSheet.create({
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  fit: { flexDirection: 'row', gap: space.sm, alignItems: 'center', padding: space.md, borderRadius: radius.md, backgroundColor: color.accentSoft },
  sides: { flexDirection: 'row', gap: space.md },
  sideHead: { flexDirection: 'row', alignItems: 'center', gap: space.sm, padding: space.md, borderBottomWidth: 1, borderBottomColor: color.line },
  player: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 48, paddingHorizontal: space.md },
}));
