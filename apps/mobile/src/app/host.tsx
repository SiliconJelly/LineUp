import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { placeLine, whenLabel } from '@/components/nearby';
import { Button, Card, Chip, Empty, Field, hourLabel, Icon, List, ListRow, Screen, Section, Segmented, Sheet, taka, tap, Txt } from '@/components/ui';
import { formatSize, freeSlots, metres } from '@/data/nearby';
import type { Format, Lobby } from '@/data/types';
import { useHere } from '@/hooks/useHere';
import { useNow } from '@/hooks/useNow';
import { ME_ID, useLineUp } from '@/store/useLineUp';
import { color, font, radius, space } from '@/theme/tokens';
import { themed } from '@/theme/scheme';

/** Turn an empty slot into an open game that fills itself. */
export default function Host() {
  const params = useLocalSearchParams<{ turfId?: string; hour?: string }>();
  const here = useHere();
  const now = useNow(30_000);
  const turfs = useLineUp((s) => s.turfs);
  const lobbies = useLineUp((s) => s.lobbies);
  const players = useLineUp((s) => s.players);
  const teams = useLineUp((s) => s.teams);
  const hostLobby = useLineUp((s) => s.hostLobby);
  const inviteToLobby = useLineUp((s) => s.inviteToLobby);

  const options = Object.values(turfs)
    .map((t) => ({ t, m: metres(here.coords, t.coords), free: freeSlots(t, lobbies, now) }))
    .filter((x) => x.free.length)
    .sort((a, b) => a.m - b.m);

  const [turfPick, setTurfPick] = useState<string | undefined>(params.turfId);
  const [hourPick, setHourPick] = useState<number | null>(params.hour != null ? Number(params.hour) : null);
  const [formatPick, setFormat] = useState<Format | null>(null);
  const [level, setLevel] = useState<Lobby['level']>('Casual');
  const [keeper, setKeeper] = useState(false);
  const [note, setNote] = useState('');
  const [choosing, setChoosing] = useState(false);
  const [forTeam, setForTeam] = useState(false);

  const me = players[ME_ID];
  const myTeam = me?.teamIds[0] ? teams[me.teamIds[0]] : undefined;
  const isCaptain = myTeam?.captainId === ME_ID;

  // Fall back gracefully if the slot you picked was just taken.
  const choice = options.find((o) => o.t.id === turfPick) ?? options[0];
  if (!choice) {
    return (
      <Screen back title="Start a game">
        <Empty icon="soccer-field" title="No empty slots tonight" body="Every turf is booked or already has an open game. Join one of those instead." action={<Button kind="secondary" label="Find a game" onPress={() => router.replace('/find')} />} />
      </Screen>
    );
  }
  const turf = choice.t;
  const hour = hourPick != null && choice.free.includes(hourPick) ? hourPick : choice.free[0];
  const format = formatPick && turf.formats.includes(formatPick) ? formatPick : turf.formats[0];
  const size = formatSize(format);
  const each = Math.ceil(turf.pricePerHour / size / 10) * 10;
  const lost = hourPick != null && hourPick !== hour && choice.t.id === turfPick;

  return (
    <Screen
      back
      title="Start a game"
      subtitle="Pick an empty slot. We’ll fill it with players near you."
      footer={
        <>
          <View style={{ flex: 1 }}>
            <Txt v="title">{taka(each)} each</Txt>
            <Txt v="caption">
              {size} players, {hourLabel(hour)} tonight
            </Txt>
          </View>
          <Button
            icon="account-multiple-plus"
            label="Open game"
            accessibilityHint={`Holds ${hourLabel(hour)} at ${turf.name} and invites players nearby`}
            onPress={() => {
              const id = hostLobby({
                turfId: turf.id,
                hour,
                format,
                level,
                wants: keeper ? ['GK'] : [],
                note: note.trim() || (forTeam && myTeam ? `${myTeam.name} game` : `${level} ${format}. Everyone welcome, we split the fee.`),
              });
              if (forTeam && myTeam) {
                for (const pid of myTeam.memberIds) {
                  if (pid !== ME_ID) inviteToLobby(id, pid);
                }
              }
              tap('success');
              router.replace({ pathname: '/lobby/[id]', params: { id } });
            }}
          />
        </>
      }>
      <Card style={styles.turf}>
        <View style={styles.turfIcon}>
          <Icon name="soccer-field" tint={color.accent} />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Txt v="headline" numberOfLines={1}>
            {turf.name}
          </Txt>
          <Txt v="label" numberOfLines={2}>
            {placeLine(turf.area, choice.m)}
          </Txt>
        </View>
        {options.length > 1 ? <Button compact kind="ghost" label="Change" accessibilityHint="Pick another turf with an empty slot" onPress={() => setChoosing(true)} /> : null}
      </Card>

      <Section title="When">
        <View style={styles.wrap}>
          {choice.free.map((h) => {
            const w = whenLabel(h, now);
            return <Chip key={h} label={w === hourLabel(h) ? w : `${hourLabel(h)}, ${w.toLowerCase()}`} active={h === hour} onPress={() => setHourPick(h)} />;
          })}
        </View>
        {lost ? (
          <Txt v="caption" tint={color.warn} accessibilityRole="alert">
            {hourLabel(hourPick!)} was just booked by someone else. We’ve picked {hourLabel(hour)}.
          </Txt>
        ) : null}
      </Section>

      <Section title="Format">
        {turf.formats.length > 1 ? (
          <Segmented value={format} onChange={setFormat} options={turf.formats.map((f) => ({ value: f, label: f }))} />
        ) : (
          <Txt v="dim">{format} only at this turf.</Txt>
        )}
      </Section>

      <Section title="Level">
        <Segmented
          value={level}
          onChange={setLevel}
          options={[
            { value: 'Casual', label: 'Casual' },
            { value: 'Competitive', label: 'Competitive' },
          ]}
        />
      </Section>

      <Section title="Anyone you need?">
        <View style={styles.wrap}>
          <Chip icon="hand-back-right-outline" label="We need a keeper" active={keeper} onPress={() => setKeeper((k) => !k)} />
        </View>
        <Txt v="caption">Keepers nearby see your game first.</Txt>
      </Section>

      {isCaptain && myTeam ? (
        <Section title="Your team">
          <Pressable
            accessibilityRole="checkbox"
            accessibilityLabel={`Invite ${myTeam.name}`}
            accessibilityState={{ checked: forTeam }}
            onPress={() => { setForTeam((v) => !v); tap(); }}
            style={[styles.teamChip, forTeam && { borderColor: color.accent, backgroundColor: color.accentSoft }]}>
            <View style={[styles.teamDot, { backgroundColor: myTeam.kit || color.accent }]} />
            <Txt v="caption" tint={forTeam ? color.accent : color.inkFaint}>{forTeam ? 'Inviting' : 'Invite team'}</Txt>
          </Pressable>
        </Section>
      ) : null}

      <Field label="Note for players" helper="Optional. Bibs, skill level, who it’s for." placeholder="Bibs provided. Mixed game, all welcome." value={note} onChangeText={setNote} maxLength={120} />

      <Card style={{ gap: space.md }}>
        <Txt v="headline">How it fills</Txt>
        {[
          `${turf.name} holds ${hourLabel(hour)} for you for 30 minutes.`,
          'Players near the turf who are free tonight get a ping and join.',
          `When ${size} are in, it’s booked and everyone pays ${taka(each)} at the turf.`,
        ].map((t, i) => (
          <View key={t} style={styles.step}>
            <View style={styles.stepNum}>
              <Txt v="label" tint={color.accent} style={{ fontFamily: font.bodySemi }}>
                {i + 1}
              </Txt>
            </View>
            <Txt style={{ flex: 1 }}>{t}</Txt>
          </View>
        ))}
      </Card>

      <Sheet open={choosing} title="Turfs with empty slots" onClose={() => setChoosing(false)}>
        <View style={{ padding: space.lg }}>
          <List>
            {options.map((o) => (
              <ListRow
                key={o.t.id}
                title={o.t.name}
                subtitle={`${placeLine(o.t.area, o.m)}. Empty at ${o.free.slice(0, 3).map(hourLabel).join(', ')}`}
                right={o.t.id === turf.id ? <Icon name="check" tint={color.accent} /> : undefined}
                chevron={false}
                label={`${o.t.name}${o.t.id === turf.id ? ', selected' : ''}`}
                onPress={() => {
                  setTurfPick(o.t.id);
                  setHourPick(null);
                  setChoosing(false);
                }}
              />
            ))}
          </List>
        </View>
      </Sheet>
    </Screen>
  );
}

const styles = themed(() => StyleSheet.create({
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  turf: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  turfIcon: { width: 44, height: 44, borderRadius: 22, backgroundColor: color.accentSoft, alignItems: 'center', justifyContent: 'center' },
  step: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md },
  stepNum: { width: 26, height: 26, borderRadius: 13, backgroundColor: color.accentSoft, alignItems: 'center', justifyContent: 'center', marginTop: 1 },
  teamChip: { flexDirection: 'row', alignItems: 'center', gap: space.sm, alignSelf: 'flex-start', padding: space.md, borderRadius: radius.md, borderWidth: 1.5, borderColor: color.line },
  teamDot: { width: 10, height: 10, borderRadius: 5 },
}));
