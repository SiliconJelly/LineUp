import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { NearbyMap } from '@/components/map';
import { placeLine, SpotsBar, spotsWord, turfPins, whenLabel } from '@/components/nearby';
import { positionName } from '@/components/profile';
import { Avatar, Button, Card, Chip, firstName, hourLabel, Icon, Pill, Screen, Stat, taka, tap, Txt } from '@/components/ui';
import { distanceLabel } from '@/data/game';
import { bestFreeSlot, filled, lobbyOpen, metres, rankGames, spotsLeft } from '@/data/nearby';
import type { Position } from '@/data/types';
import { useHere, useWatchLocation } from '@/hooks/useHere';
import { useNow } from '@/hooks/useNow';
import { ME_ID, useLineUp } from '@/store/useLineUp';
import { color, space } from '@/theme/tokens';
import { themed } from '@/theme/scheme';

const RADII = [6, 12, 30];
const AS: { value: Position | 'any'; label: string }[] = [
  { value: 'any', label: 'Anywhere' },
  { value: 'GK', label: 'Keeper' },
  { value: 'DEF', label: 'Defence' },
  { value: 'MID', label: 'Midfield' },
  { value: 'FWD', label: 'Attack' },
];

/** Solo player, one tap: the closest open game that needs you. */
export default function Find() {
  useWatchLocation();
  const here = useHere();
  const now = useNow(15_000);
  const turfs = useLineUp((s) => s.turfs);
  const lobbies = useLineUp((s) => s.lobbies);
  const players = useLineUp((s) => s.players);
  const join = useLineUp((s) => s.joinLobby);
  const openChatWith = useLineUp((s) => s.openChatWith);
  const me = players[ME_ID];
  const [radiusKm, setRadius] = useState(30);
  const [as, setAs] = useState<Position | 'any'>(me.position);
  const [skipped, setSkipped] = useState<string[]>([]);
  const [searching, setSearching] = useState(true);
  const [run, setRun] = useState(0);
  const [joinedId, setJoinedId] = useState<string | null>(null);

  // A short sweep so you can see it looking; results are live underneath.
  useEffect(() => {
    const t = setTimeout(() => setSearching(false), 1400);
    return () => clearTimeout(t);
  }, [run]);

  const research = () => {
    setSkipped([]);
    setSearching(true);
    setRun((r) => r + 1);
  };

  const ranked = rankGames(lobbies, turfs, here.coords, { id: ME_ID, position: as }, radiusKm, now);
  const joined = joinedId ? lobbies.find((l) => l.id === joinedId) : undefined;
  const pool = ranked.filter((g) => !skipped.includes(g.lobby.id));
  const match = joined ? { lobby: joined, turf: turfs[joined.turfId], m: metres(here.coords, turfs[joined.turfId].coords), needsYou: false } : (pool[0] ?? ranked[0]);
  const index = match ? ranked.findIndex((g) => g.lobby.id === match.lobby.id) : -1;
  const free = !match ? bestFreeSlot(turfs, lobbies, here.coords, radiusKm, now) : null;
  const openCount = lobbies.filter((l) => lobbyOpen(l, now)).length;
  const focus = match?.turf ?? free?.turf;
  const host = match ? players[match.lobby.hostId] : undefined;

  const footer = searching ? undefined : joined && match ? (
    <>
      <Button kind="secondary" label="Message host" accessibilityHint={`Opens a chat with ${host?.name}`} style={{ flex: 1 }} onPress={() => router.push({ pathname: '/chat/[id]', params: { id: openChatWith(match.lobby.hostId) } })} />
      <Button label="Done" style={{ flex: 1 }} onPress={() => router.back()} />
    </>
  ) : match ? (
    <>
      {ranked.length > 1 ? (
        <Button
          kind="secondary"
          label="Show another"
          style={{ flex: 1 }}
          onPress={() => setSkipped((s) => (pool.length > 1 ? [...s, match.lobby.id] : []))}
        />
      ) : null}
      <Button
        label={`Join, ${taka(match.lobby.splitPerHead)}`}
        style={{ flex: 1 }}
        accessibilityHint={`Joins the ${hourLabel(match.lobby.hour)} game at ${match.turf.name}`}
        onPress={() => {
          join(match.lobby.id);
          setJoinedId(match.lobby.id);
          tap('success');
        }}
      />
    </>
  ) : undefined;

  return (
    <Screen back title="Find a game" footer={footer}>
      <NearbyMap
        me={here.coords}
        meAccuracy={here.accuracy}
        radiusKm={radiusKm}
        height={250}
        searching={searching}
        pins={turfPins(turfs, lobbies, now, true).map((p) => (focus && p.id === `t:${focus.id}` && !searching ? { ...p, dim: false } : p))}
        selectedId={!searching && focus ? `t:${focus.id}` : null}
        route={!searching && focus ? focus.coords : null}
      />

      <View style={{ gap: space.md }}>
        <View style={styles.prefRow}>
          <Txt v="label" style={styles.prefLabel}>
            Within
          </Txt>
          {RADII.map((r) => (
            <Chip
              key={r}
              label={`${r} km`}
              active={radiusKm === r}
              onPress={() => {
                setRadius(r);
                research();
              }}
            />
          ))}
        </View>
        <View style={styles.prefRow}>
          <Txt v="label" style={styles.prefLabel}>
            Play as
          </Txt>
          {AS.map((a) => (
            <Chip
              key={a.value}
              label={a.label}
              active={as === a.value}
              onPress={() => {
                setAs(a.value);
                research();
              }}
            />
          ))}
        </View>
      </View>

      {searching ? (
        <Card style={styles.center}>
          <ActivityIndicator color={color.accent} />
          <Txt v="headline" accessibilityLiveRegion="polite">
            Looking within {radiusKm} km of {here.source === 'gps' ? 'you' : here.area}
          </Txt>
          <Txt v="dim" style={{ textAlign: 'center' }}>
            Checking {openCount} open {openCount === 1 ? 'game' : 'games'} for space{as !== 'any' ? ` and who needs ${positionName[as].toLowerCase()}s` : ''}.
          </Txt>
        </Card>
      ) : joined && match ? (
        <Card style={styles.center}>
          <View style={styles.tick}>
            <Icon name="check" size={30} tint={color.onAccent} />
          </View>
          <Txt v="title" accessibilityLiveRegion="polite">
            You’re in
          </Txt>
          <Txt v="dim" style={{ textAlign: 'center' }}>
            {hourLabel(match.lobby.hour)} at {match.turf.name}. {firstName(host?.name)} can see you’re coming. Pay your {taka(match.lobby.splitPerHead)} share at the turf.
          </Txt>
          <Button kind="ghost" label="See the game" onPress={() => router.replace({ pathname: '/lobby/[id]', params: { id: match.lobby.id } })} />
        </Card>
      ) : match ? (
        <Card style={{ gap: space.md }}>
          <View style={styles.between}>
            <Pill icon="lightning-bolt" label={index <= 0 ? 'Best match' : `Option ${index + 1} of ${ranked.length}`} tone="accent" />
            <Txt v="label">{whenLabel(match.lobby.hour, now)}</Txt>
          </View>
          <View>
            <Txt v="title" accessibilityLiveRegion="polite">
              {hourLabel(match.lobby.hour)} at {match.turf.name}
            </Txt>
            <Txt v="label">{placeLine(match.turf.area, match.m)}</Txt>
          </View>
          <SpotsBar lobby={match.lobby} light />
          <View style={styles.between}>
            <Txt v="label">
              {filled(match.lobby)} of {match.lobby.size} in
            </Txt>
            <Txt v="label" tint={color.accent}>
              {spotsWord(spotsLeft(match.lobby))} left
            </Txt>
          </View>
          {match.needsYou ? (
            <View style={styles.reason}>
              <Icon name="check-circle" size={18} tint={color.accent} />
              <Txt style={{ flex: 1 }}>They need {as === 'any' ? 'players' : positionName[as as Position].toLowerCase()}. That’s you.</Txt>
            </View>
          ) : null}
          <View style={styles.reason}>
            <View style={{ flexDirection: 'row' }}>
              {match.lobby.joinedIds.slice(0, 4).map((id, i) => (
                <View key={id} style={{ marginLeft: i ? -8 : 0, borderRadius: 16, borderWidth: 2, borderColor: color.surface }}>
                  <Avatar name={players[id]?.name ?? '?'} sizePx={28} />
                </View>
              ))}
            </View>
            <Txt v="label" style={{ flex: 1 }} numberOfLines={2}>
              {firstName(host?.name)}’s game. {match.lobby.note}
            </Txt>
          </View>
          <View style={styles.stats}>
            <Stat value={taka(match.lobby.splitPerHead)} label="Each pays" />
            <Stat value={match.lobby.format.replace('-a-side', 'v' + match.lobby.format[0])} label="Format" />
            <Stat value={match.lobby.level} label="Level" />
          </View>
        </Card>
      ) : (
        <Card style={{ gap: space.md }}>
          <Txt v="headline">No games with space within {radiusKm} km</Txt>
          {free ? (
            <>
              <Txt v="dim">
                {free.turf.name} is empty at {hourLabel(free.hour)}, {distanceLabel(free.m)} away. Start a game there and we’ll invite players near you. It books itself when it fills.
              </Txt>
              <Button icon="plus" label={`Start a game at ${hourLabel(free.hour)}`} onPress={() => router.push({ pathname: '/host', params: { turfId: free.turf.id, hour: String(free.hour) } })} />
            </>
          ) : (
            <Txt v="dim">Every turf nearby is taken tonight. Look a little further.</Txt>
          )}
          {radiusKm < 30 ? (
            <Button
              kind="secondary"
              label="Look within 30 km"
              onPress={() => {
                setRadius(30);
                research();
              }}
            />
          ) : null}
        </Card>
      )}

      {match && !joined && !searching ? (
        <Button kind="ghost" icon="plus" label="Or start your own game" onPress={() => router.push('/host')} />
      ) : null}
    </Screen>
  );
}

const styles = themed(() => StyleSheet.create({
  prefRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm },
  prefLabel: { width: 56 },
  center: { alignItems: 'center', gap: space.sm, paddingVertical: space.xl },
  tick: { width: 56, height: 56, borderRadius: 28, backgroundColor: color.accent, alignItems: 'center', justifyContent: 'center' },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm },
  reason: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  stats: { flexDirection: 'row', borderTopWidth: 1, borderColor: color.line, paddingTop: space.md },
}));
