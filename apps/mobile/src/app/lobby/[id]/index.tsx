import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Animated, Platform, Pressable, Share, StyleSheet, View } from 'react-native';

import { NearbyMap } from '@/components/map';
import { SharedSlotScreen } from '@/components/sharedSlot';
import { useReducedMotion } from '@/hooks/useReducedMotion';
import { placeLine, PlayerRow, SpotsBar, spotsWord, wantsLabel, whenLabel } from '@/components/nearby';
import { Avatar, Button, Card, firstName, hourLabel, List, ListRow, Pill, Screen, Section, Sheet, taka, tap, Txt } from '@/components/ui';
import { clockTime, distanceM } from '@/data/game';
import { filled, lobbyOpen, metres, playerSpot, spotsLeft } from '@/data/nearby';
import type { Player } from '@/data/types';
import { useHere } from '@/hooks/useHere';
import { useNow } from '@/hooks/useNow';
import { realtime } from '@/realtime';
import { ME_ID, useLineUp } from '@/store/useLineUp';
import { color, space } from '@/theme/tokens';
import { themed } from '@/theme/scheme';

/** Someone in the game. New arrivals fade in, so you can watch it fill. */
function Member({ player, fresh, host, onPress }: { player: Player; fresh: boolean; host: boolean; onPress: () => void }) {
  const reduced = useReducedMotion();
  const [v] = useState(() => new Animated.Value(fresh ? 0 : 1));
  useEffect(() => {
    if (!fresh) return;
    if (reduced) v.setValue(1);
    else Animated.spring(v, { toValue: 1, useNativeDriver: Platform.OS !== 'web', damping: 14 }).start();
  }, [fresh, reduced, v]);
  return (
    <Animated.View style={{ opacity: v, transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] }) }] }}>
      <Pressable accessibilityRole="button" accessibilityLabel={`${player.name}${host ? ', host' : ''}. Opens their profile`} onPress={onPress} style={styles.member}>
        <Avatar name={player.name} sizePx={44} ring={host ? color.accent : undefined} />
        <Txt v="caption" numberOfLines={1} style={{ maxWidth: 64, textAlign: 'center' }}>
          {player.id === ME_ID ? 'You' : firstName(player.name)}
        </Txt>
      </Pressable>
    </Animated.View>
  );
}

/** A shared slot (split through LineUp) or an open game: the same link opens either. */
export default function LobbyRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const slot = useLineUp((s) => s.slots[id] ?? Object.values(s.slots).find((x) => x.lobbyId === id));
  return slot ? <SharedSlotScreen slot={slot} /> : <LobbyScreen />;
}

function LobbyScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const lobby = useLineUp((s) => s.lobbies.find((l) => l.id === id));
  const turf = useLineUp((s) => (lobby ? s.turfs[lobby.turfId] : undefined));
  const players = useLineUp((s) => s.players);
  const join = useLineUp((s) => s.joinLobby);
  const leave = useLineUp((s) => s.leaveLobby);
  const cancel = useLineUp((s) => s.cancelLobby);
  const confirm = useLineUp((s) => s.confirmLobby);
  const invite = useLineUp((s) => s.inviteToLobby);
  const openChatWith = useLineUp((s) => s.openChatWith);
  const toast = useLineUp((s) => s.showToast);
  const here = useHere();
  const now = useNow(15_000);
  const [firstSeen] = useState(() => new Set(lobby?.joinedIds ?? []));
  const [cancelling, setCancelling] = useState(false);

  if (!lobby || !turf) {
    return (
      <Screen back title="Game not found">
        <Txt v="dim">The host may have cancelled it.</Txt>
      </Screen>
    );
  }

  const m = metres(here.coords, turf.coords);
  const mine = lobby.hostId === ME_ID;
  const joined = lobby.joinedIds.includes(ME_ID);
  const left = spotsLeft(lobby);
  const n = filled(lobby);
  const open = lobbyOpen(lobby, now);
  const booked = lobby.status === 'booked';
  const host = players[lobby.hostId];
  const regulars = n - lobby.joinedIds.length;
  const need = wantsLabel(lobby.wants);
  const mid = { lat: (here.coords.lat + turf.coords.lat) / 2, lng: (here.coords.lng + turf.coords.lng) / 2 };

  const status = booked ? (left ? `Booked, ${spotsWord(left)} still open` : 'Booked and full') : open ? (mine ? 'Filling' : `${spotsWord(left)} left`) : left ? 'Kick-off has passed' : 'Full';
  const line = mine
    ? booked
      ? left
        ? 'The slot is yours. People can keep joining until it’s full.'
        : `The slot is yours. Check in when you get there.`
      : `${turf.name} holds it until ${clockTime(lobby.holdUntil ?? now)}. It books itself when ${lobby.size} are in.`
    : joined
      ? `You’re in. Pay your ${taka(lobby.splitPerHead)} share at the turf.`
      : left
        ? `${spotsWord(left)} left. ${firstName(host?.name)} sees you the moment you join.`
        : 'This game is full.';

  const invitable = Object.values(players)
    .filter((p) => p.id !== ME_ID && !lobby.joinedIds.includes(p.id))
    .map((p) => ({ p, m: distanceM(playerSpot(p), turf.coords) }))
    .sort((a, b) => (lobby.wants?.includes(b.p.position) ? 1 : 0) - (lobby.wants?.includes(a.p.position) ? 1 : 0) || a.m - b.m)
    .slice(0, 5);

  const share = async () => {
    try {
      await Share.share({
        message: `Join my ${lobby.format} at ${turf.name}, ${hourLabel(lobby.hour)} tonight. ${spotsWord(left)} left, ${taka(lobby.splitPerHead)} each. lineup.app/game/${lobby.id}`,
      });
    } catch {
      toast('Couldn’t open sharing on this device');
    }
  };

  let footer;
  if (mine && !booked) {
    footer = (
      <>
        <Button kind="secondary" label="Cancel" style={{ flex: 1 }} onPress={() => setCancelling(true)} />
        <Button icon="share-variant" label="Share invite" style={{ flex: 1.4 }} onPress={share} />
      </>
    );
  } else if (mine && booked && lobby.bookingId) {
    footer = (
      <>
        {left ? <Button kind="secondary" icon="share-variant" label="Share" style={{ flex: 1 }} onPress={share} /> : null}
        <Button icon="map-marker-check-outline" label="Open booking" style={{ flex: 1.4 }} onPress={() => router.push({ pathname: '/booking/[id]', params: { id: lobby.bookingId! } })} />
      </>
    );
  } else if (joined) {
    footer = (
      <>
        <Button
          kind="secondary"
          label="Leave"
          style={{ flex: 1 }}
          onPress={() => {
            leave(lobby.id);
            toast(`You left the ${hourLabel(lobby.hour)} game`);
          }}
        />
        <Button icon="message-text-outline" label="Message host" accessibilityHint={`Opens a chat with ${host?.name}`} style={{ flex: 1.4 }} onPress={() => router.push({ pathname: '/chat/[id]', params: { id: openChatWith(lobby.hostId) } })} />
      </>
    );
  } else {
    footer = (
      <>
        <View style={{ flex: 1 }}>
          <Txt v="title">{taka(lobby.splitPerHead)}</Txt>
          <Txt v="caption">each, paid at the turf</Txt>
        </View>
        <Button
          label={open ? 'Join game' : status}
          disabled={!open}
          onPress={() => {
            join(lobby.id);
            tap('success');
            toast(`You’re in. ${hourLabel(lobby.hour)} at ${turf.name}`);
          }}
        />
      </>
    );
  }

  return (
    <Screen back title={`${hourLabel(lobby.hour)} at ${turf.name}`} subtitle={placeLine(turf.area, m)} footer={footer}>
      <NearbyMap
        me={here.coords}
        center={mid}
        radiusKm={Math.max(0.7, (m / 1000) * 0.7)}
        ring={false}
        height={180}
        route={turf.coords}
        pins={[{ id: 't', at: turf.coords, tone: 'game', label: turf.name, a11y: turf.name }]}
        selectedId="t"
      />

      <Card style={{ gap: space.md }}>
        <View style={styles.between}>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: space.sm }}>
            <Txt v="numeral" accessibilityLiveRegion="polite" accessibilityLabel={`${n} of ${lobby.size} players in`}>
              {n}
            </Txt>
            <Txt v="label">of {lobby.size} players in</Txt>
          </View>
          <Pill label={status} tone={booked || open ? 'accent' : 'neutral'} icon={booked ? 'check' : undefined} />
        </View>
        <SpotsBar lobby={lobby} light />
        <Txt v="dim">{line}</Txt>
        {mine && !booked && n >= Math.ceil(lobby.size / 2) ? (
          <Button
            kind="ghost"
            icon="calendar-check"
            label={`Book now with ${n} players`}
            onPress={() => {
              confirm(lobby.id);
              tap('success');
              toast(`Booked ${hourLabel(lobby.hour)} at ${turf.name}`);
            }}
          />
        ) : null}
      </Card>

      <Section title="Who’s in">
        <View style={styles.members}>
          {lobby.joinedIds.map((pid) =>
            players[pid] ? (
              <Member key={pid} player={players[pid]} host={pid === lobby.hostId} fresh={!firstSeen.has(pid)} onPress={() => router.push({ pathname: '/player/[id]', params: { id: pid } })} />
            ) : null,
          )}
          {regulars > 0 ? (
            <View style={styles.member} accessible accessibilityLabel={`${regulars} regulars not on LineUp`}>
              <View style={styles.more}>
                <Txt v="label" tint={color.ink}>
                  +{regulars}
                </Txt>
              </View>
              <Txt v="caption">Regulars</Txt>
            </View>
          ) : null}
        </View>
      </Section>

      <List>
        <ListRow title="Format" right={<Txt v="label">{lobby.format}</Txt>} />
        <ListRow title="Level" right={<Txt v="label">{lobby.level}</Txt>} />
        <ListRow title="When" right={<Txt v="label">{whenLabel(lobby.hour, now) === hourLabel(lobby.hour) ? `${hourLabel(lobby.hour)} tonight` : `${hourLabel(lobby.hour)}, ${whenLabel(lobby.hour, now).toLowerCase()}`}</Txt>} />
        {need ? <ListRow title="Looking for" right={<Txt v="label">{need.replace('Needs ', '')}</Txt>} /> : null}
        <ListRow title={`Hosted by ${mine ? 'you' : host?.name}`} subtitle={lobby.note} onPress={mine ? undefined : () => router.push({ pathname: '/player/[id]', params: { id: lobby.hostId } })} />
      </List>

      {mine && open ? (
        <Section title="Invite players nearby">
          <Txt v="label">
            {lobby.wants?.length ? `The position you need comes first, then whoever is closest to ${turf.name}.` : `Closest to ${turf.name} first.`} Most people answer within a minute.
          </Txt>
          <List inset={space.lg + 44 + space.md}>
            {invitable.map(({ p, m: pm }) => {
              const asked = lobby.invitedIds?.includes(p.id);
              return (
                <PlayerRow
                  key={p.id}
                  player={p}
                  m={pm}
                  reason={lobby.wants?.includes(p.position) ? 'The position you need' : undefined}
                  action={
                    asked ? (
                      <Pill label="Invited" />
                    ) : (
                      <Button
                        compact
                        kind="secondary"
                        label="Invite"
                        accessibilityHint={`Asks ${firstName(p.name)} to join`}
                        onPress={() => {
                          invite(lobby.id, p.id);
                          realtime.publish({ kind: 'lobby.invite', lobbyId: lobby.id, playerId: p.id });
                          toast(`Invited ${firstName(p.name)}`);
                        }}
                      />
                    )
                  }
                />
              );
            })}
          </List>
        </Section>
      ) : null}

      <Sheet open={cancelling} title="Cancel this game?" onClose={() => setCancelling(false)}>
        <View style={{ padding: space.lg, gap: space.md }}>
          <Txt v="dim">
            {lobby.joinedIds.length > 1 ? `${lobby.joinedIds.length - 1} ${lobby.joinedIds.length === 2 ? 'person has' : 'people have'} joined. We’ll tell them it’s off and ` : 'We’ll '}
            give {hourLabel(lobby.hour)} back to {turf.name}.
          </Txt>
          <Button
            kind="danger"
            label="Cancel game"
            onPress={() => {
              cancel(lobby.id);
              setCancelling(false);
              toast(`Cancelled your ${hourLabel(lobby.hour)} game`);
              router.back();
            }}
          />
          <Button kind="secondary" label="Keep it" onPress={() => setCancelling(false)} />
        </View>
      </Sheet>
    </Screen>
  );
}

const styles = themed(() => StyleSheet.create({
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm },
  members: { flexDirection: 'row', flexWrap: 'wrap', gap: space.md },
  member: { alignItems: 'center', gap: 4, width: 64 },
  more: { width: 44, height: 44, borderRadius: 22, backgroundColor: color.surfaceAlt, alignItems: 'center', justifyContent: 'center' },
}));
