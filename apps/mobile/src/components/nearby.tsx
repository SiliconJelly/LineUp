import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useEffect, useRef, type ComponentRef, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { distanceLabel } from '@/data/game';
import { filled, freeSlots, metres, minutesUntil, spotsLeft, teamSpot, travel, turfState } from '@/data/nearby';
import type { LatLng } from '@/data/dhaka';
import type { Lobby, Player, Position, Team, Turf } from '@/data/types';
import { realtime } from '@/realtime';
import { ME_ID, useLineUp } from '@/store/useLineUp';
import { themed } from '@/theme/scheme';
import { color, font, radius, space, vivid } from '@/theme/tokens';

import { Art } from './art';
import type { MapPin } from './map';
import { positionName } from './profile';
import { Avatar, Button, firstName, hourLabel, Icon, Pill, taka, tap, Txt } from './ui';

/* ---------- Words ---------- */

/** "Now", "In 25 min" or "9pm". */
export function whenLabel(hour: number, now: number) {
  const mins = minutesUntil(hour, now);
  if (mins <= 0) return 'Now';
  if (mins < 60) return `In ${mins} min`;
  return hourLabel(hour);
}

const wantWord: Record<Position, string> = { GK: 'a keeper', DEF: 'a defender', MID: 'a midfielder', FWD: 'a striker' };

/** "Needs a keeper", "Needs a defender or a midfielder". */
export function wantsLabel(wants?: Position[]) {
  if (!wants?.length) return null;
  return `Needs ${wants.map((w) => wantWord[w]).join(' or ')}`;
}

export const spotsWord = (n: number) => `${n} ${n === 1 ? 'spot' : 'spots'}`;

export const placeLine = (area: string, m: number) => `${area}, ${distanceLabel(m)}, ${travel(m)}`;

/* ---------- Pins ---------- */

/**
 * One pin per turf, showing the thing that matters most there tonight: a
 * match being played right now, your game, a game with spots, or the price
 * and the next free hour, like a booking site's map.
 */
export function turfPins(turfs: Record<string, Turf>, lobbies: Lobby[], now: number, dim = false, live: Set<string> = new Set()): MapPin[] {
  return Object.values(turfs).map((t) => {
    const st = turfState(t, lobbies, ME_ID, now);
    const id = `t:${t.id}`;
    if (live.has(t.id) && st.kind !== 'mine') return { id, at: t.coords, tone: 'live', icon: 'whistle', label: 'Live now', a11y: `${t.name}. A match is being played now`, dim };
    if (st.kind === 'mine') return { id, at: t.coords, tone: 'mine', icon: 'check', label: `You, ${hourLabel(st.hour)}`, a11y: `${t.name}. Your game at ${hourLabel(st.hour)}`, dim };
    if (st.kind === 'game') {
      const g = st.games[0];
      const label = st.games.length > 1 ? `${st.games.length} games` : spotsWord(spotsLeft(g));
      return { id, at: t.coords, tone: 'game', icon: 'account-plus', label, a11y: `${t.name}. Game at ${hourLabel(g.hour)} with ${spotsWord(spotsLeft(g))} left`, dim };
    }
    if (st.kind === 'empty') {
      const when = whenLabel(st.free[0], now);
      return { id, at: t.coords, tone: 'empty', label: `${taka(t.pricePerHour)} ${when === 'Now' ? 'now' : when.startsWith('In') ? 'soon' : when}`, a11y: `${t.name}. ${taka(t.pricePerHour)} an hour, free at ${hourLabel(st.free[0])}`, dim };
    }
    return { id, at: t.coords, tone: 'full', label: 'Full tonight', a11y: `${t.name}. Full tonight`, dim };
  });
}

/* ---------- The strip under the map ---------- */

const CARD_W = 232;

/**
 * Turfs near you as cards you swipe through under the map. Tap one and the
 * map picks its pin; pick a pin and the strip slides to its card.
 */
export function TurfStrip({ turfs, from, now, selected, onSelect, live }: { turfs: Turf[]; from: LatLng; now: number; selected: string | null; onSelect: (pinId: string) => void; live: Set<string> }) {
  const lobbies = useLineUp((s) => s.lobbies);
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  const index = selected?.startsWith('t:') ? turfs.findIndex((t) => `t:${t.id}` === selected) : -1;
  useEffect(() => {
    if (index >= 0) scroller.current?.scrollTo({ x: Math.max(0, index * (CARD_W + space.md) - space.lg), animated: true });
  }, [index]);
  return (
    <ScrollView
      ref={scroller}
      horizontal
      showsHorizontalScrollIndicator={false}
      snapToInterval={CARD_W + space.md}
      decelerationRate="fast"
      style={{ marginHorizontal: -space.lg }}
      contentContainerStyle={{ gap: space.md, paddingHorizontal: space.lg }}>
      {turfs.map((t) => {
        const st = turfState(t, lobbies, ME_ID, now);
        const free = freeSlots(t, lobbies, now);
        const on = selected === `t:${t.id}`;
        const isLive = live.has(t.id);
        const tone = isLive ? vivid.coral : st.kind === 'game' ? vivid.turf : free.length ? vivid.carbon : vivid.ocean;
        const status = isLive ? 'Live now' : st.kind === 'mine' ? `Your game, ${hourLabel(st.hour)}` : st.kind === 'game' ? 'Game needs players' : free.length ? `Next free ${hourLabel(free[0])}` : 'Full tonight';
        const m = metres(from, t.coords);
        return (
          <Pressable
            key={t.id}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            accessibilityLabel={`${t.name}, ${t.area}, ${distanceLabel(m)}. ${taka(t.pricePerHour)} an hour. ${status}`}
            accessibilityHint={on ? 'Opens the turf' : 'Shows it on the map. Tap again to open'}
            onPress={() => {
              tap();
              if (on) router.push({ pathname: '/turf/[id]', params: { id: t.id } });
              else onSelect(`t:${t.id}`);
            }}
            style={({ pressed }) => [styles.stripCard, on && { borderColor: color.accent }, pressed && { transform: [{ scale: 0.98 }] }]}>
            <View style={styles.stripTop}>
              <LinearGradient colors={[tone.from, tone.to]} start={{ x: 1, y: 0 }} end={{ x: 0, y: 1 }} style={StyleSheet.absoluteFill} />
              <View style={styles.stripStatus}>
                {isLive ? <View style={styles.liveDot} /> : null}
                <Txt v="caption" tint="#FFFFFF" style={{ fontFamily: font.bodySemi }}>
                  {status}
                </Txt>
              </View>
              <View style={styles.stripArt}>
                <Art kind={t.rooftop ? 'store' : 'pin'} size={56} tone={isLive ? 'coral' : 'teal'} />
              </View>
            </View>
            <View style={{ padding: space.md, gap: 2 }}>
              <Txt v="headline" numberOfLines={1}>
                {t.name}
              </Txt>
              <Txt v="caption" numberOfLines={1}>
                {t.area}, {distanceLabel(m)}
              </Txt>
              <View style={styles.stripFoot}>
                <Txt v="headline" style={{ fontFamily: font.display, fontSize: 20 }}>
                  {taka(t.pricePerHour)}
                </Txt>
                <Txt v="caption">an hour</Txt>
                <View style={{ flex: 1 }} />
                <View style={[styles.stripOpen, !on && { backgroundColor: color.surfaceAlt }]}>
                  <Icon name={on ? 'arrow-right' : 'map-marker-outline'} size={18} tint={on ? color.onAccent : color.accent} />
                </View>
              </View>
            </View>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

/* ---------- Pieces ---------- */

/** One cell per player, filled as people join. */
export function SpotsBar({ lobby, light }: { lobby: Lobby; light?: boolean }) {
  const n = filled(lobby);
  return (
    <View style={styles.bar} accessible accessibilityLabel={`${n} of ${lobby.size} players in`}>
      {Array.from({ length: lobby.size }, (_, i) => (
        <View key={i} style={[styles.cell, { backgroundColor: i < n ? color.go : light ? color.surfaceAlt : color.line }]} />
      ))}
    </View>
  );
}

/** A row whose main area opens something, with its own button on the right. */
function SplitRow({ onPress, label, left, title, subtitle, extra, action }: { onPress?: () => void; label: string; left: ReactNode; title: string; subtitle: string; extra?: ReactNode; action?: ReactNode }) {
  return (
    <View style={styles.splitRow}>
      <Pressable
        accessibilityRole={onPress ? 'button' : undefined}
        accessibilityLabel={label}
        disabled={!onPress}
        onPress={() => {
          tap();
          onPress?.();
        }}
        style={({ pressed }) => [styles.splitMain, pressed && onPress && { opacity: 0.6 }]}>
        {left}
        <View style={{ flex: 1, minWidth: 0 }}>
          <Txt v="headline" numberOfLines={1}>
            {title}
          </Txt>
          <Txt v="label" numberOfLines={1}>
            {subtitle}
          </Txt>
          {extra}
        </View>
      </Pressable>
      {action}
    </View>
  );
}

/* ---------- Games ---------- */

export function GameRow({ lobby, from, now }: { lobby: Lobby; from: LatLng; now: number }) {
  const turf = useLineUp((s) => s.turfs[lobby.turfId]);
  const host = useLineUp((s) => s.players[lobby.hostId]);
  const m = metres(from, turf.coords);
  const left = spotsLeft(lobby);
  const mine = lobby.hostId === ME_ID;
  const joined = lobby.joinedIds.includes(ME_ID);
  const when = whenLabel(lobby.hour, now);
  const need = wantsLabel(lobby.wants);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${hourLabel(lobby.hour)} at ${turf.name}, ${distanceLabel(m)} away. ${left ? `${spotsWord(left)} left` : 'Full'}. ${lobby.level} ${lobby.format}, ${lobby.splitPerHead} taka each.${need ? ` ${need}.` : ''}${joined ? ' You’re in.' : ''}`}
      onPress={() => {
        tap();
        router.push({ pathname: '/lobby/[id]', params: { id: lobby.id } });
      }}
      style={({ pressed }) => [styles.gameRow, pressed && { backgroundColor: color.surfaceAlt }]}>
      <View style={styles.timeBlock}>
        <Txt v="headline" style={{ fontFamily: font.display, fontSize: 22, lineHeight: 26 }}>
          {hourLabel(lobby.hour)}
        </Txt>
        <Txt v="caption" numberOfLines={1}>
          {when === hourLabel(lobby.hour) ? 'Tonight' : when}
        </Txt>
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Txt v="headline" numberOfLines={1}>
          {turf.name}
        </Txt>
        <Txt v="label" numberOfLines={1}>
          {turf.area}, {distanceLabel(m)}
        </Txt>
        <Txt v="caption" numberOfLines={1}>
          {mine ? 'Your game' : firstName(host?.name)}, {lobby.format.replace('-a-side', 'v' + lobby.format[0])}, ৳{lobby.splitPerHead} each
        </Txt>
        {need && !mine ? (
          <Txt v="caption" tint={color.accent} numberOfLines={1}>
            {need}
          </Txt>
        ) : null}
      </View>
      {mine ? (
        <Pill label={`${filled(lobby)} of ${lobby.size}`} tone="board" />
      ) : joined ? (
        <Pill label="You’re in" tone="go" icon="check" />
      ) : (
        <Pill label={left ? spotsWord(left) : 'Full'} tone={left ? 'go' : 'neutral'} />
      )}
    </Pressable>
  );
}

/* ---------- Free turfs ---------- */

/** A free turf: tap a time and you're hosting an open game there. */
export function PitchCard({ turf, from, now }: { turf: Turf; from: LatLng; now: number }) {
  const lobbies = useLineUp((s) => s.lobbies);
  const free = freeSlots(turf, lobbies, now);
  const m = metres(from, turf.coords);
  return (
    <View style={styles.pitch}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${turf.name}, ${turf.area}, ${distanceLabel(m)} away. ${free.length} empty slots tonight. ${turf.pricePerHour} taka an hour. Opens the turf`}
        onPress={() => {
          tap();
          router.push({ pathname: '/turf/[id]', params: { id: turf.id } });
        }}
        style={({ pressed }) => [{ flexDirection: 'row', gap: space.md }, pressed && { opacity: 0.6 }]}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Txt v="headline" numberOfLines={1}>
            {turf.name}
          </Txt>
          <Txt v="label" numberOfLines={1}>
            {placeLine(turf.area, m)}
          </Txt>
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <Txt v="headline">৳{turf.pricePerHour.toLocaleString('en-IN')}</Txt>
          <Txt v="caption">an hour</Txt>
        </View>
      </Pressable>
      <View style={styles.times}>
        {free.slice(0, 4).map((h) => (
          <Pressable
            key={h}
            accessibilityRole="button"
            accessibilityLabel={`Start an open game at ${hourLabel(h)} at ${turf.name}`}
            hitSlop={4}
            onPress={() => {
              tap();
              router.push({ pathname: '/host', params: { turfId: turf.id, hour: String(h) } });
            }}
            style={({ pressed }) => [styles.timeChip, pressed && { backgroundColor: color.accentSoft }]}>
            <Icon name="plus" size={16} tint={color.accent} />
            <Txt v="label" tint={color.accent} style={{ fontFamily: font.bodySemi }}>
              {whenLabel(h, now) === 'Now' ? 'Now' : hourLabel(h)}
            </Txt>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

/* ---------- Teams ---------- */

/** Asks the captain in a message, so the conversation carries on in chat. */
export function AskTeamButton({ team }: { team: Team }) {
  const asked = useLineUp((s) => s.teamRequests.includes(team.id));
  const me = useLineUp((s) => s.players[ME_ID]);
  const captain = useLineUp((s) => s.players[team.captainId]);
  const request = useLineUp((s) => s.requestTeam);
  const openChatWith = useLineUp((s) => s.openChatWith);
  const send = useLineUp((s) => s.sendMessage);
  const toast = useLineUp((s) => s.showToast);
  const chatId = () => openChatWith(team.captainId);

  if (asked) {
    return <Button compact kind="secondary" icon="message-text-outline" label="Asked" accessibilityHint={`Opens your chat with ${captain?.name}`} onPress={() => router.push({ pathname: '/chat/[id]', params: { id: chatId() } })} />;
  }
  return (
    <Button
      compact
      label="Ask to join"
      accessibilityHint={`Messages ${captain?.name}, the captain`}
      onPress={() => {
        const id = chatId();
        const text = `Hi ${firstName(captain?.name)}, saw ${team.name} has ${spotsWord(team.openSpots)}. I play ${positionName[me.position].toLowerCase()} and I’m free ${me.availability.join(', ')}. Could I join?`;
        send(id, text);
        realtime.publish({ kind: 'chat.message', chatId: id, fromId: ME_ID, text });
        request(team.id);
        tap('success');
        toast(`Asked ${firstName(captain?.name)} about ${team.name}`);
      }}
    />
  );
}

export function TeamRow({ team, from }: { team: Team; from: LatLng }) {
  const m = metres(from, teamSpot(team));
  const need = wantsLabel(team.wants);
  return (
    <SplitRow
      label={`${team.name}, ${team.area}, ${distanceLabel(m)} away. ${team.level}. ${spotsWord(team.openSpots)} open.${need ? ` ${need}.` : ''}`}
      left={<Avatar name={team.name} sizePx={44} kit={team.kit} />}
      title={team.name}
      subtitle={`${team.area}, ${distanceLabel(m)}, ${team.level}`}
      extra={
        <Txt v="caption" tint={color.accent} numberOfLines={2}>
          {spotsWord(team.openSpots)} open{need ? `. ${need}` : ''}
        </Txt>
      }
      action={<AskTeamButton team={team} />}
    />
  );
}

/* ---------- Players ---------- */

export function ConnectButton({ player }: { player: Player }) {
  const state = useLineUp((s) => s.connections[player.id]);
  const connect = useLineUp((s) => s.connect);
  const openChatWith = useLineUp((s) => s.openChatWith);
  const toast = useLineUp((s) => s.showToast);
  if (state === 'connected') {
    return <Button compact kind="secondary" icon="message-text-outline" label="Message" onPress={() => router.push({ pathname: '/chat/[id]', params: { id: openChatWith(player.id) } })} />;
  }
  if (state === 'pending') return <Pill label="Requested" />;
  return (
    <Button
      compact
      kind="secondary"
      icon="account-plus-outline"
      label="Connect"
      accessibilityHint={`Sends ${firstName(player.name)} a request`}
      onPress={() => {
        connect(player.id);
        realtime.requestConnection?.(player.id);
        tap('success');
        toast(`Request sent to ${firstName(player.name)}`);
      }}
    />
  );
}

export function PlayerRow({ player, m, reason, action }: { player: Player; m: number; reason?: string; action?: ReactNode }) {
  return (
    <SplitRow
      onPress={() => router.push({ pathname: '/player/[id]', params: { id: player.id } })}
      label={`${player.name}, ${positionName[player.position]}, ${distanceLabel(m)} away.${reason ? ` ${reason}.` : ''} Opens their profile`}
      left={<Avatar name={player.name} sizePx={44} />}
      title={player.name}
      subtitle={`${positionName[player.position]}, ${distanceLabel(m)}`}
      extra={
        reason ? (
          <Txt v="caption" numberOfLines={1}>
            {reason}
          </Txt>
        ) : null
      }
      action={action ?? <ConnectButton player={player} />}
    />
  );
}

const styles = themed(() => StyleSheet.create({
  bar: { flexDirection: 'row', gap: 3 },
  cell: { flex: 1, height: 8, borderRadius: 4 },
  splitRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.md, minHeight: 68 },
  splitMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.md, minWidth: 0 },
  gameRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.md, minHeight: 76 },
  timeBlock: { width: 64, minHeight: 52, borderRadius: radius.md, backgroundColor: color.surfaceAlt, alignItems: 'center', justifyContent: 'center', paddingVertical: 4 },
  pitch: { backgroundColor: color.surface, borderRadius: radius.card, borderWidth: 1, borderColor: color.line, padding: space.lg, gap: space.md },
  times: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  tile: { width: 228, padding: space.lg, gap: space.md, borderRadius: radius.card, backgroundColor: color.surface, borderWidth: 1, borderColor: color.line },
  timeChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: 40,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    borderWidth: 1.5,
    borderColor: color.accent,
    backgroundColor: color.surface,
  },
  stripCard: { width: CARD_W, borderRadius: radius.card, overflow: 'hidden', backgroundColor: color.glass, borderWidth: 2, borderColor: color.glassLine },
  stripTop: { height: 84, padding: space.md, justifyContent: 'space-between', overflow: 'hidden' },
  stripStatus: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 3, borderRadius: radius.pill, backgroundColor: 'rgba(0,0,0,0.22)' },
  stripArt: { position: 'absolute', right: 8, bottom: -6 },
  liveDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#FFFFFF' },
  stripFoot: { flexDirection: 'row', alignItems: 'baseline', gap: 4, marginTop: space.xs },
  stripOpen: { width: 32, height: 32, borderRadius: 16, backgroundColor: color.accent, alignItems: 'center', justifyContent: 'center', alignSelf: 'center' },
}));

/** A game in a sideways row, the way food apps show what's near you. */
export function GameTile({ lobby, from, now }: { lobby: Lobby; from: LatLng; now: number }) {
  const turf = useLineUp((s) => s.turfs[lobby.turfId]);
  const m = metres(from, turf.coords);
  const left = spotsLeft(lobby);
  const when = whenLabel(lobby.hour, now);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${hourLabel(lobby.hour)} at ${turf.name}, ${distanceLabel(m)} away. ${spotsWord(left)} left, ${lobby.splitPerHead} taka each.`}
      onPress={() => {
        tap();
        router.push({ pathname: '/lobby/[id]', params: { id: lobby.id } });
      }}
      style={({ pressed }) => [styles.tile, pressed && { transform: [{ scale: 0.97 }] }]}>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' }}>
        <Txt v="headline" style={{ fontFamily: font.display, fontSize: 30, lineHeight: 32 }}>
          {hourLabel(lobby.hour)}
        </Txt>
        <Txt v="caption">{when === hourLabel(lobby.hour) ? 'Tonight' : when}</Txt>
      </View>
      <View style={{ gap: 2 }}>
        <Txt v="headline" numberOfLines={1}>
          {turf.name}
        </Txt>
        <Txt v="label" numberOfLines={1}>
          {turf.area}, {distanceLabel(m)}
        </Txt>
      </View>
      <SpotsBar lobby={lobby} light />
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Txt v="label" tint={color.go}>
          {spotsWord(left)} left
        </Txt>
        <Txt v="label">৳{lobby.splitPerHead} each</Txt>
      </View>
    </Pressable>
  );
}
