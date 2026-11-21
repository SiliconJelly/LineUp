import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { findKickoff } from '@/booking/actions';
import { KICKOFF_CREDIT, KICKOFF_WINDOWS, nextNights, teamCore, type KickoffWindow } from '@/booking/rules';
import { NightStrip, RadiusPicker, Toggle } from '@/components/booking';
import { frosted } from '@/components/glass';
import { Button, Card, Icon, Screen, Section, tap, Txt, type IconName } from '@/components/ui';
import { useHere } from '@/hooks/useHere';
import { ME_ID, useLineUp } from '@/store/useLineUp';
import { themed } from '@/theme/scheme';
import { color, look, radius, space } from '@/theme/tokens';

const STEPS = (perSide: number): { icon: IconName; text: string }[] => [
  { icon: 'map-marker-radius-outline', text: 'LineUp picks the pitch: the nearest one free in your hours, inside your distance.' },
  { icon: 'swap-horizontal', text: 'A team nearby that’s waiting gets matched against you, or you wait for one.' },
  { icon: 'account-group-outline', text: `Bring ${teamCore(perSide)} of ${perSide}. LineUp adds 2 solo players to your side, and you earn ৳${KICKOFF_CREDIT} for each.` },
];

/**
 * Start a Kickoff. No turf to choose: say when, how many and how far, and
 * LineUp organises the rest.
 */
export default function NewKickoff() {
  const teams = useLineUp((s) => s.teams);
  const here = useHere();
  const mine = Object.values(teams).filter((t) => t.captainId === ME_ID);
  const [teamId, setTeamId] = useState(mine[0]?.id);
  const [date, setDate] = useState(nextNights(1)[0].key);
  const [win, setWin] = useState<KickoffWindow>('prime');
  const [perSide, setPerSide] = useState(5);
  const [minutes, setMinutes] = useState<60 | 90>(60);
  const [km, setKm] = useState(10);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const go = async () => {
    if (!teamId) return;
    const w = KICKOFF_WINDOWS.find((x) => x.key === win)!;
    setBusy(true);
    setError(null);
    const r = await findKickoff({ teamId, date, hourFrom: w.from, hourTo: w.to, perSide, minutes, km });
    setBusy(false);
    if ('error' in r) return setError(r.error);
    tap('success');
    router.replace({ pathname: '/squad/[id]', params: { id: r.ok, fresh: '1' } });
  };

  if (!mine.length) {
    return (
      <Screen back title="Start a Kickoff">
        <Card style={{ gap: space.md }}>
          <Txt v="headline">Kickoff is for captains</Txt>
          <Txt v="dim">Ask your captain to start one, or play solo from the Kickoff tab: say how far you’ll go and LineUp puts you in a side.</Txt>
          <Button label="Play solo" icon="account-search-outline" onPress={() => router.replace('/kickoff')} />
        </Card>
      </Screen>
    );
  }

  return (
    <Screen
      back
      title="Start a Kickoff"
      subtitle="Say when and how far. LineUp finds the pitch and the opponents."
      footer={
        <View style={{ gap: space.sm, width: '100%' }}>
          {error ? (
            <Txt v="label" tint={color.live} accessibilityRole="alert">
              {error}
            </Txt>
          ) : null}
          <Button icon="whistle" label={busy ? 'Organising…' : 'Find us a game'} disabled={busy || !teamId} onPress={go} />
        </View>
      }>
      {mine.length > 1 ? (
        <Section title="Your team">
          <View style={styles.chips} accessibilityRole="radiogroup">
            {mine.map((t) => {
              const on = t.id === teamId;
              return (
                <Pressable
                  key={t.id}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: on }}
                  onPress={() => {
                    tap();
                    setTeamId(t.id);
                  }}
                  style={[styles.teamChip, frosted(), on && { backgroundColor: look.pick, borderColor: look.pick }]}>
                  <View style={[styles.kit, { backgroundColor: t.kit }]} />
                  <Txt v="headline" tint={on ? look.onPick : color.ink}>
                    {t.name}
                  </Txt>
                </Pressable>
              );
            })}
          </View>
        </Section>
      ) : (
        <View style={[styles.team, frosted()]}>
          <View style={[styles.kit, { backgroundColor: mine[0].kit }]} />
          <Txt v="headline" style={{ flex: 1 }}>
            {mine[0].name}
          </Txt>
          <Txt v="label">Captain</Txt>
        </View>
      )}

      <Section title="When">
        <NightStrip value={date} onChange={setDate} />
        <View style={{ height: space.sm }} />
        <Toggle label="Time" value={win} onChange={setWin} options={KICKOFF_WINDOWS.map((w) => ({ value: w.key, label: w.label, caption: w.caption }))} />
      </Section>

      <Section title="Game">
        <View style={{ gap: space.sm }}>
          <Toggle label="Players a side" value={perSide} onChange={setPerSide} options={[5, 6, 7].map((n) => ({ value: n, label: `${n}-a-side`, caption: `Bring ${teamCore(n)}` }))} />
          <Toggle
            label="How long"
            value={minutes}
            onChange={setMinutes}
            options={[
              { value: 60 as const, label: '1 hour' },
              { value: 90 as const, label: '1½ hours' },
            ]}
          />
        </View>
      </Section>

      <Section title="How far will you go?">
        <RadiusPicker value={km} onChange={setKm} />
        <View style={styles.from}>
          <Icon name={here.source === 'gps' ? 'crosshairs-gps' : 'map-marker-outline'} size={16} tint={color.accent} />
          <Txt v="caption">From {here.source === 'gps' ? 'where you are' : `the middle of ${here.area}`}</Txt>
        </View>
      </Section>

      <Card style={{ gap: space.md }}>
        <Txt v="headline">LineUp organises it</Txt>
        {STEPS(perSide).map((s) => (
          <View key={s.text} style={styles.step}>
            <View style={styles.stepIcon}>
              <Icon name={s.icon} size={18} tint={color.accent} />
            </View>
            <Txt v="body" style={{ flex: 1 }}>
              {s.text}
            </Txt>
          </View>
        ))}
      </Card>
    </Screen>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    from: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: space.sm },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
    teamChip: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 48, paddingHorizontal: space.md, borderRadius: radius.pill, backgroundColor: color.glass, borderWidth: 1, borderColor: look.edge },
    team: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 56, paddingHorizontal: space.lg, borderRadius: radius.card, backgroundColor: color.glass, borderWidth: 1, borderColor: look.edge },
    kit: { width: 14, height: 14, borderRadius: 7, borderWidth: 1, borderColor: color.lineStrong },
    step: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md },
    stepIcon: { width: 36, height: 36, borderRadius: 18, backgroundColor: color.accentSoft, alignItems: 'center', justifyContent: 'center' },
  }),
);
