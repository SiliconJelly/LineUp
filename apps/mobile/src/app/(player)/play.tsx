import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Platform, Pressable, StyleSheet, TextInput, useWindowDimensions, View } from 'react-native';

import { GoogleMap } from '@/components/googleMap';
import { MapButton, MapKey, type MapPin } from '@/components/map';
import { Art } from '@/components/art';
import { AskTeamButton, ConnectButton, GameRow, PitchCard, PlayerRow, spotsWord, TeamRow, turfPins, TurfStrip } from '@/components/nearby';
import { Tile } from '@/components/tile';
import { positionName } from '@/components/profile';
import { Button, Card, Chip, Empty, hourLabel, Icon, IconButton, List, Screen, Segmented, taka, Txt } from '@/components/ui';
import { distanceLabel } from '@/data/game';
import {
  fit,
  freeSlots,
  freeTonight,
  lobbyOpen,
  matches,
  metres,
  playerSpot,
  positionsIn,
  teamSpot,
  travel,
  turfState,
} from '@/data/nearby';
import { locateMe, useHere, useWatchLocation, type Here } from '@/hooks/useHere';
import { useNow } from '@/hooks/useNow';
import { ME_ID, useLineUp } from '@/store/useLineUp';
import { color, font, radius, size, space } from '@/theme/tokens';
import { themed } from '@/theme/scheme';

type Tab = 'games' | 'pitches' | 'teams' | 'players';
const ZOOMS = [1.5, 3, 6, 12];
const SUGGESTIONS = ['Keeper', 'Banani', '5-a-side', 'Competitive'];

function InboxButton() {
  const unread = useLineUp((s) => Object.values(s.chats).reduce((n, c) => n + c.unread, 0));
  return (
    <View>
      <IconButton icon="message-text-outline" label={unread ? `Messages, ${unread} unread` : 'Messages'} filled onPress={() => router.push('/messages')} />
      {unread ? (
        <View style={styles.badge} pointerEvents="none">
          <Txt v="caption" tint={color.onAccent} style={{ fontFamily: font.bodySemi, fontSize: 11, lineHeight: 14 }}>
            {unread}
          </Txt>
        </View>
      ) : null}
    </View>
  );
}

function FreeToggle() {
  const free = useLineUp((s) => s.freeNow);
  const toggle = useLineUp((s) => s.setFreeNow);
  const toast = useLineUp((s) => s.showToast);
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityState={{ checked: free }}
      accessibilityLabel={free ? 'You’re free tonight. Tap to hide yourself' : 'Show you’re free tonight'}
      onPress={() => {
        toggle(!free);
        toast(free ? 'Hidden from the pool' : 'You’re in the pool! Players near you can see you’re free');
      }}
      style={({ pressed }) => [styles.freeChip, free && styles.freeChipOn, pressed && { opacity: 0.8 }]}>
      <Icon name={free ? 'hand-wave' : 'hand-wave-outline'} size={18} tint={free ? color.onAccent : color.accent} />
      <Txt v="label" tint={free ? color.onAccent : color.accent} style={{ fontFamily: font.bodySemi }}>
        {free ? 'Free' : 'I’m free'}
      </Txt>
    </Pressable>
  );
}

/** Where distances come from, and a way to switch to GPS. */
function LocationChip({ here }: { here: Here }) {
  const toast = useLineUp((s) => s.showToast);
  const [busy, setBusy] = useState(false);
  if (here.source === 'gps') {
    return (
      <View style={styles.locChip} accessible accessibilityLabel="Showing what's near your current location">
        <Icon name="crosshairs-gps" size={16} tint={color.accent} />
        <Txt v="label" tint={color.ink}>
          Near you
        </Txt>
      </View>
    );
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Showing ${here.area}. Use my location instead`}
      disabled={busy}
      onPress={async () => {
        setBusy(true);
        const r = await locateMe();
        setBusy(false);
        if (r === 'denied') toast('Location is off. Showing your area instead');
        else if (r === 'away') toast(`You’re outside Dhaka, so we’re showing ${here.area}`);
        else if (r === 'error') toast('Couldn’t find you. Showing your area');
      }}
      style={({ pressed }) => [styles.locChip, pressed && { backgroundColor: color.surfaceAlt }]}>
      <Icon name={busy ? 'crosshairs' : 'crosshairs-gps'} size={16} tint={color.accent} />
      <Txt v="label" tint={color.ink}>
        {busy ? 'Finding you…' : `${here.area}. Use my location`}
      </Txt>
    </Pressable>
  );
}

function SearchBox({ value, focused, onChange, onFocus, onBlur }: { value: string; focused: boolean; onChange: (v: string) => void; onFocus: () => void; onBlur: () => void }) {
  return (
    <View style={[styles.search, focused && styles.searchFocused]}>
      <Icon name="magnify" size={20} tint={color.inkFaint} />
      <TextInput
        value={value}
        onChangeText={onChange}
        onFocus={onFocus}
        onBlur={onBlur}
        placeholder="Search games, teams, players or turfs"
        placeholderTextColor={color.inkFaint}
        accessibilityLabel="Search games, teams, players or turfs"
        returnKeyType="search"
        autoCorrect={false}
        style={styles.searchInput}
      />
      {value ? <IconButton icon="close-circle" label="Clear search" tint={color.inkFaint} onPress={() => onChange('')} /> : null}
    </View>
  );
}

/** The card laid over the bottom of the map for the selected pin. */
function PinCard({ id, here, now, onClose }: { id: string; here: Here; now: number; onClose: () => void }) {
  const turfs = useLineUp((s) => s.turfs);
  const lobbies = useLineUp((s) => s.lobbies);
  const teams = useLineUp((s) => s.teams);
  const players = useLineUp((s) => s.players);
  const bookings = useLineUp((s) => s.bookings);
  const [kind, ref] = id.split(':') as ['t' | 'team' | 'p', string];

  if (kind === 't' && turfs[ref]) {
    const t = turfs[ref];
    const m = metres(here.coords, t.coords);
    const st = turfState(t, lobbies, ME_ID, now);
    const free = freeSlots(t, lobbies, now);
    const goTurf = () => router.push({ pathname: '/turf/[id]', params: { id: t.id } });

    let statusLine = '';
    let contextAction: ReactNode = null;
    if (st.kind === 'game') {
      const g = st.games[0];
      statusLine = st.games.length > 1 ? `${st.games.length} games with space tonight` : `${hourLabel(g.hour)} game, ${spotsWord(g.needed - (g.joinedIds.length - 1))} left`;
      contextAction = <Button compact label="See game" onPress={() => router.push({ pathname: '/lobby/[id]', params: { id: g.id } })} />;
    } else if (st.kind === 'empty') {
      statusLine = `Free at ${st.free.slice(0, 3).map(hourLabel).join(', ')}`;
      contextAction = <Button compact label={`Start ${hourLabel(st.free[0])}`} accessibilityHint="Opens a game here and fills it with players nearby" onPress={() => router.push({ pathname: '/host', params: { turfId: t.id, hour: String(st.free[0]) } })} />;
    } else if (st.kind === 'mine') {
      statusLine = `You're playing at ${hourLabel(st.hour)}`;
      const hosted = lobbies.find((l) => l.turfId === t.id && l.hostId === ME_ID && l.hour === st.hour);
      const booking = bookings[`b-${t.id}-${st.hour}`];
      contextAction = <Button compact kind="secondary" label="Open" onPress={() => (hosted ? router.push({ pathname: '/lobby/[id]', params: { id: hosted.id } }) : booking && router.push({ pathname: '/booking/[id]', params: { id: booking.id } }))} />;
    } else {
      statusLine = 'Full tonight';
    }

    return (
      <View style={styles.pinCard}>
        <Pressable accessibilityRole="button" accessibilityLabel={`${t.name}. ${taka(t.pricePerHour)} an hour. ${distanceLabel(m)}`} accessibilityHint="Opens turf details" onPress={goTurf} style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: space.sm }, pressed && { opacity: 0.6 }]}>
          {t.photo ? <Image source={{ uri: t.photo }} style={{ width: 44, height: 44, borderRadius: radius.md }} /> : <Art kind={t.rooftop ? 'store' : 'pin'} size={44} tone="teal" />}
          <View style={{ flex: 1, minWidth: 0 }}>
            <Txt v="headline" numberOfLines={1}>{t.name}</Txt>
            <Txt v="label" numberOfLines={1}>{taka(t.pricePerHour)}/hr · {t.formats.join(', ')} · {distanceLabel(m)}</Txt>
          </View>
          <Icon name="chevron-right" size={20} tint={color.inkFaint} />
        </Pressable>
        <View style={{ position: 'absolute', top: 0, right: 0 }}>
          <IconButton icon="close" label="Close" onPress={onClose} />
        </View>
        {statusLine ? <Txt v="caption" tint={color.accent} numberOfLines={1}>{statusLine}</Txt> : null}
        {free.length > 0 ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {free.slice(0, 4).map((h) => (
              <Pressable key={h} accessibilityRole="button" accessibilityLabel={`Start a game at ${hourLabel(h)}`} onPress={() => router.push({ pathname: '/host', params: { turfId: t.id, hour: String(h) } })} style={({ pressed }) => [styles.miniTime, pressed && { backgroundColor: color.accentSoft }]}>
                <Txt v="caption" tint={color.accent} style={{ fontFamily: font.bodySemi }}>{hourLabel(h)}</Txt>
              </Pressable>
            ))}
          </View>
        ) : null}
        <View style={{ flexDirection: 'row', gap: space.sm }}>
          <Button compact label="View turf" onPress={goTurf} />
          {contextAction}
        </View>
      </View>
    );
  }

  // Teams and players: compact card
  let title = '';
  let line = '';
  let status = '';
  let open: (() => void) | undefined;
  let action: ReactNode = null;

  if (kind === 'team' && teams[ref]) {
    const team = teams[ref];
    title = team.name;
    line = `${team.area}, ${distanceLabel(metres(here.coords, teamSpot(team)))}`;
    status = `${spotsWord(team.openSpots)} open, ${team.level}`;
    action = <AskTeamButton team={team} />;
  } else if (kind === 'p' && players[ref]) {
    const p = players[ref];
    title = p.name;
    line = `${positionName[p.position]}, ${distanceLabel(metres(here.coords, playerSpot(p)))}`;
    status = freeTonight(p, now) ? 'Free tonight' : `Usually free ${p.availability.join(', ')}`;
    open = () => router.push({ pathname: '/player/[id]', params: { id: p.id } });
    action = <ConnectButton player={p} />;
  } else return null;

  return (
    <View style={styles.pinCard}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
        <Pressable accessibilityRole={open ? 'button' : undefined} accessibilityLabel={`${title}. ${line}. ${status}`} accessibilityHint={open ? 'Opens details' : undefined} disabled={!open} onPress={open} style={({ pressed }) => [{ flex: 1, minWidth: 0 }, pressed && open && { opacity: 0.6 }]}>
          <Txt v="headline" numberOfLines={1}>{title}</Txt>
          <Txt v="label" numberOfLines={1}>{line}</Txt>
          <Txt v="caption" tint={color.accent} numberOfLines={1}>{status}</Txt>
        </Pressable>
        <IconButton icon="close" label="Close" onPress={onClose} />
      </View>
      <View style={{ flexDirection: 'row', gap: space.sm }}>
        {action}
      </View>
    </View>
  );
}

export default function Play() {
  // Seats you were approved for and haven't paid yet: the 30 minutes are running.
  const toPay = useLineUp((s) => Object.values(s.shares).filter((x) => x.playerId === ME_ID && x.status === 'pending' && x.payUntil > Date.now()).length);
  const params = useLocalSearchParams<{ tab?: Tab }>();
  useWatchLocation();
  const here = useHere();
  const now = useNow(30_000);
  const turfs = useLineUp((s) => s.turfs);
  const lobbies = useLineUp((s) => s.lobbies);
  const teams = useLineUp((s) => s.teams);
  const players = useLineUp((s) => s.players);
  const liveGames = useLineUp((s) => s.games);
  const cupMatches = useLineUp((s) => s.matches);
  const me = players[ME_ID];
  // Turfs with a match being played right now, from refereed games and live cup fixtures.
  const live = new Set([
    ...Object.values(liveGames)
      .filter((g) => g.status !== 'finished')
      .map((g) => g.turfId),
    ...Object.values(cupMatches)
      .filter((m) => m.status === 'live')
      .map((m) => m.turfId),
  ]);
  const [picked, setTab] = useState<Tab | null>(null);
  const tab = picked ?? params.tab ?? 'games';
  const [zoom, setZoom] = useState(1);
  const [query, setQuery] = useState('');
  const [focused, setFocused] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const { height: windowH } = useWindowDimensions();
  const mapHeight = expanded ? Math.min(Math.round(windowH * 0.65), 600) : 320;
  const radiusKm = ZOOMS[zoom];
  const away = (at: { lat: number; lng: number }) => metres(here.coords, at);
  const within = (m: number) => m / 1000 <= radiusKm;
  const byDistance = <T extends { m: number }>(a: T, b: T) => a.m - b.m;

  const games = lobbies
    .filter((l) => lobbyOpen(l, now) && turfs[l.turfId])
    .map((l) => ({ l, m: away(turfs[l.turfId].coords) }))
    .sort(byDistance);
  const pitches = Object.values(turfs)
    .map((t) => ({ t, m: away(t.coords), free: freeSlots(t, lobbies, now) }))
    .filter((x) => x.free.length)
    .sort((a, b) => Number(!!a.t.demoted) - Number(!!b.t.demoted) || byDistance(a, b));
  const teamList = Object.values(teams)
    .filter((t) => t.openSpots > 0 && !me.teamIds.includes(t.id))
    .map((t) => ({ t, m: away(teamSpot(t)) }))
    .sort(byDistance);
  const people = Object.values(players)
    .filter((p) => p.id !== ME_ID)
    .map((p) => ({ p, m: away(playerSpot(p)), reason: fit(me, p).reasons[0] }))
    .sort(byDistance);

  const pins: MapPin[] = [
    ...turfPins(turfs, lobbies, now, tab === 'teams' || tab === 'players', live),
    ...(tab === 'teams'
      ? teamList.map(({ t }) => ({ id: `team:${t.id}`, at: teamSpot(t), tone: 'team' as const, kit: t.kit, label: `${t.short}, ${spotsWord(t.openSpots)}`, a11y: `${t.name}, ${spotsWord(t.openSpots)} open` }))
      : []),
    ...(tab === 'players' ? people.map(({ p }) => ({ id: `p:${p.id}`, at: playerSpot(p), tone: 'player' as const, name: p.name, a11y: `${p.name}, ${positionName[p.position]}` })) : []),
  ];

  /* ---------- Search ---------- */
  const q = query.trim();
  const pos = positionsIn(q);
  const results = q
    ? {
        games: games.filter(({ l }) => {
          const t = turfs[l.turfId];
          return matches(q, t.name, t.area, players[l.hostId]?.name, l.format, l.level, l.note) || (pos.length > 0 && !!l.wants?.some((w) => pos.includes(w)));
        }),
        teams: teamList.filter(({ t }) => matches(q, t.name, t.short, t.area, t.level) || (pos.length > 0 && !!t.wants?.some((w) => pos.includes(w)))),
        players: people.filter(({ p }) => matches(q, p.name, p.area, p.handle, positionName[p.position]) || pos.includes(p.position)),
        pitches: pitches.filter(({ t }) => matches(q, t.name, t.area, t.address, ...t.formats)),
      }
    : null;
  const total = results ? results.games.length + results.teams.length + results.players.length + results.pitches.length : 0;

  const near = {
    games: games.filter((g) => within(g.m)),
    pitches: pitches.filter((x) => within(x.m)),
    teams: teamList.filter((x) => within(x.m)),
    players: people.filter((x) => within(x.m)),
  };
  const zoomOut = zoom < ZOOMS.length - 1 ? <Button kind="secondary" label={`Look within ${ZOOMS[zoom + 1]} km`} onPress={() => setZoom(zoom + 1)} /> : undefined;

  return (
    <Screen>
      <View style={styles.header}>
        <View style={{ flex: 1 }}>
          <Txt v="largeTitle" accessibilityRole="header">
            Play
          </Txt>
          <Txt v="label">Games, turfs, teams and players near you</Txt>
        </View>
        <FreeToggle />
        <InboxButton />
      </View>
      <View style={{ gap: space.sm, marginTop: -space.sm }}>
        <SearchBox value={query} focused={focused} onChange={setQuery} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} />
        {focused && !q ? (
          <View style={styles.wrap}>
            {SUGGESTIONS.map((s) => (
              <Chip key={s} label={s} onPress={() => setQuery(s)} />
            ))}
          </View>
        ) : null}
      </View>

      {results ? (
        <View style={{ gap: space.xl }}>
          <Txt v="label" accessibilityLiveRegion="polite">
            {total ? `${total} ${total === 1 ? 'match' : 'matches'} for “${q}”, nearest first` : ''}
          </Txt>
          {total === 0 ? (
            <Empty
              icon="magnify-close"
              title={`Nothing matches “${q}”`}
              body="Try an area like Banani, a position like keeper, or a format like 5-a-side."
              action={
                <View style={styles.wrap}>
                  {SUGGESTIONS.map((s) => (
                    <Chip key={s} label={s} onPress={() => setQuery(s)} />
                  ))}
                </View>
              }
            />
          ) : null}
          {results.games.length ? (
            <ResultGroup title="Games with space">
              <List inset={space.lg + 64 + space.md}>
                {results.games.map(({ l }) => (
                  <GameRow key={l.id} lobby={l} from={here.coords} now={now} />
                ))}
              </List>
            </ResultGroup>
          ) : null}
          {results.teams.length ? (
            <ResultGroup title="Teams with space">
              <List inset={space.lg + 44 + space.md}>
                {results.teams.map(({ t }) => (
                  <TeamRow key={t.id} team={t} from={here.coords} />
                ))}
              </List>
            </ResultGroup>
          ) : null}
          {results.players.length ? (
            <ResultGroup title="Players">
              <List inset={space.lg + 44 + space.md}>
                {results.players.slice(0, 8).map(({ p, m, reason }) => (
                  <PlayerRow key={p.id} player={p} m={m} reason={reason} />
                ))}
              </List>
            </ResultGroup>
          ) : null}
          {results.pitches.length ? (
            <ResultGroup title="Free turfs">
              {results.pitches.map(({ t }) => (
                <PitchCard key={t.id} turf={t} from={here.coords} now={now} />
              ))}
            </ResultGroup>
          ) : null}
        </View>
      ) : (
        <>
          <View style={{ gap: space.sm }}>
            <GoogleMap
              me={here.coords}
              meAccuracy={here.accuracy}
              radiusKm={radiusKm}
              height={mapHeight}
              pins={pins}
              selectedId={selected}
              onSelect={setSelected}
              route={selected?.startsWith('t:') ? turfs[selected.slice(2)]?.coords : null}>
              {selected ? (
                <PinCard id={selected} here={here} now={now} onClose={() => setSelected(null)} />
              ) : (
                <View style={styles.mapBottom} pointerEvents="box-none">
                  <LocationChip here={here} />
                  <View style={{ flexDirection: 'row', gap: space.sm }}>
                    <MapButton icon={expanded ? 'arrow-collapse' : 'arrow-expand'} label={expanded ? 'Shrink map' : 'Expand map'} onPress={() => setExpanded(!expanded)} />
                    <MapButton icon="minus" label="Zoom out" disabled={zoom === ZOOMS.length - 1} onPress={() => setZoom(zoom + 1)} />
                    <MapButton icon="plus" label="Zoom in" disabled={zoom === 0} onPress={() => setZoom(zoom - 1)} />
                  </View>
                </View>
              )}
            </GoogleMap>
            <View style={styles.keyRow}>
              <MapKey
                items={[
                  { tone: 'live', label: 'Playing now' },
                  { tone: 'game', label: 'Needs players' },
                  { tone: 'empty', label: 'Free, with price' },
                  { tone: 'full', label: 'Full' },
                ]}
              />
            </View>
            {tab === 'games' || tab === 'pitches' ? (
              <TurfStrip
                turfs={Object.values(turfs)
                  .map((t) => ({ t, m: away(t.coords) }))
                  .filter((x) => within(x.m))
                  .sort(byDistance)
                  .map((x) => x.t)}
                from={here.coords}
                now={now}
                selected={selected}
                onSelect={setSelected}
                live={live}
              />
            ) : null}
          </View>

          <Tile
            tone="volt"
            art="ball"
            size="sm"
            title="Play now"
            caption="Playing solo? Swipe through games near you that need players"
            hint="Opens games that need players, already set to tonight within 10 km"
            badge={toPay ? `${toPay} to pay` : undefined}
            onPress={() => router.push('/solo')}
          />

          <PoolCard nearPlayers={near.players.length} nearGames={near.games.length} />

          <Segmented
            value={tab}
            onChange={(t) => {
              setTab(t);
              setSelected(null);
            }}
            options={[
              { value: 'games', label: 'Games' },
              { value: 'pitches', label: 'Turfs' },
              { value: 'teams', label: 'Teams' },
              { value: 'players', label: 'Players' },
            ]}
          />

          {tab === 'games' ? (
            <ListBlock title="Games with space" radiusKm={radiusKm} count={near.games.length}>
              {near.games.length ? (
                <List inset={space.lg + 64 + space.md}>
                  {near.games.map(({ l }) => (
                    <GameRow key={l.id} lobby={l} from={here.coords} now={now} />
                  ))}
                </List>
              ) : (
                <Empty icon="soccer" title={`No games with space within ${radiusKm} km`} body="Look further, or start one at a free turf and we’ll fill it." action={zoomOut ?? <Button kind="secondary" label="See free turfs" onPress={() => setTab('pitches')} />} />
              )}
            </ListBlock>
          ) : null}

          {tab === 'pitches' ? (
            <ListBlock title="Free turfs" radiusKm={radiusKm} count={near.pitches.length} hint="Tap a time to start an open game. We’ll ask players nearby and book it when it fills.">
              {near.pitches.length ? (
                near.pitches.map(({ t }) => <PitchCard key={t.id} turf={t} from={here.coords} now={now} />)
              ) : (
                <Empty icon="soccer-field" title={`Every turf within ${radiusKm} km is taken`} body="Slots free up when bookings fall through. Look a little further for now." action={zoomOut} />
              )}
            </ListBlock>
          ) : null}

          {tab === 'teams' ? (
            <ListBlock title="Teams with space" radiusKm={radiusKm} count={near.teams.length} hint="Regular sides looking for players. Asking sends the captain a message.">
              {near.teams.length ? (
                <List inset={space.lg + 44 + space.md}>
                  {near.teams.map(({ t }) => (
                    <TeamRow key={t.id} team={t} from={here.coords} />
                  ))}
                </List>
              ) : (
                <Empty icon="shield-account-outline" title={`No teams with space within ${radiusKm} km`} body="Teams post open spots when someone leaves. Look further or check back tomorrow." action={zoomOut} />
              )}
            </ListBlock>
          ) : null}

          {tab === 'players' ? (
            <ListBlock title="Players near you" radiusKm={radiusKm} count={near.players.length}>
              <Card onPress={() => router.push('/meet')} label="Meet players one by one. Swipe through people who fit your game" style={styles.meet}>
                <View style={[styles.findIcon, { backgroundColor: color.accentSoft }]}>
                  <Icon name="cards-outline" size={22} tint={color.accent} />
                </View>
                <View style={{ flex: 1 }}>
                  <Txt v="headline">Meet players one by one</Txt>
                  <Txt v="label">Swipe through people who fit your game</Txt>
                </View>
                <Icon name="chevron-right" tint={color.inkFaint} />
              </Card>
              {near.players.length ? (
                <List inset={space.lg + 44 + space.md}>
                  {near.players.map(({ p, m, reason }) => (
                    <PlayerRow key={p.id} player={p} m={m} reason={freeTonight(p, now) ? `Free tonight${reason ? `. ${reason}` : ''}` : reason} />
                  ))}
                </List>
              ) : (
                <Empty icon="account-search-outline" title={`Nobody within ${radiusKm} km yet`} body="Look further, or open a game so people nearby can find you." action={zoomOut} />
              )}
            </ListBlock>
          ) : null}
        </>
      )}
    </Screen>
  );
}

function PoolCard({ nearPlayers, nearGames }: { nearPlayers: number; nearGames: number }) {
  const free = useLineUp((s) => s.freeNow);
  if (!free && nearPlayers < 3) return null;
  const freeCount = Math.max(1, Math.floor(nearPlayers * 0.4));
  return (
    <Card style={styles.pool} label={`${freeCount} players free nearby tonight`}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        <View style={[styles.findIcon, { backgroundColor: color.liveSoft ?? color.accentSoft }]}>
          <Icon name="account-group" size={22} tint={color.live ?? color.accent} />
        </View>
        <View style={{ flex: 1 }}>
          <Txt v="headline">{freeCount} {freeCount === 1 ? 'player' : 'players'} free nearby</Txt>
          <Txt v="label">{nearGames ? `${nearGames} games need players tonight` : 'Open a game and they can find you'}</Txt>
        </View>
      </View>
    </Card>
  );
}

function ResultGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={{ gap: space.md }}>
      <Txt v="headline" accessibilityRole="header">
        {title}
      </Txt>
      {children}
    </View>
  );
}

function ListBlock({ title, radiusKm, count, hint, children }: { title: string; radiusKm: number; count: number; hint?: string; children: ReactNode }) {
  return (
    <View style={{ gap: space.md }}>
      <View style={{ gap: 2 }}>
        <View style={styles.blockHead}>
          <Txt v="headline" accessibilityRole="header">
            {title}
          </Txt>
          <Txt v="label" accessibilityLiveRegion="polite">
            {count} within {radiusKm} km
          </Txt>
        </View>
        {hint ? <Txt v="label">{hint}</Txt> : null}
      </View>
      {children}
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  badge: {
    position: 'absolute',
    top: 2,
    right: 2,
    minWidth: 18,
    height: 18,
    paddingHorizontal: 4,
    borderRadius: 9,
    backgroundColor: color.live,
    alignItems: 'center',
    justifyContent: 'center',
  },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    minHeight: 52,
    paddingLeft: space.lg,
    paddingRight: space.xs,
    borderRadius: radius.md,
    backgroundColor: color.surface,
    borderWidth: 1,
    borderColor: color.line,
  },
  // The whole box shows focus, so the browser's own outline on the field is turned off.
  searchInput: { flex: 1, minHeight: 50, fontFamily: font.body, fontSize: size.body, color: color.ink, ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : null) },
  searchFocused: { borderColor: color.accent, borderWidth: 2, paddingLeft: space.lg - 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: space.md, marginTop: space.sm },
  freeChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 40,
    paddingHorizontal: space.md,
    borderRadius: radius.pill,
    backgroundColor: color.surface,
    borderWidth: 1.5,
    borderColor: color.accent,
  },
  freeChipOn: {
    backgroundColor: color.accent,
    borderColor: color.accent,
  },
  mapBottom: { position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', padding: space.md },
  locChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 40,
    paddingHorizontal: space.md,
    borderRadius: radius.pill,
    backgroundColor: color.surface,
    borderWidth: 1,
    borderColor: color.line,
    flexShrink: 1,
    marginRight: space.sm,
  },
  pinCard: {
    position: 'absolute',
    left: space.md,
    right: space.md,
    bottom: space.md,
    gap: space.sm,
    padding: space.md,
    borderRadius: radius.card,
    backgroundColor: color.surface,
    borderWidth: 1,
    borderColor: color.line,
  },
  miniTime: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.pill,
    borderWidth: 1.5,
    borderColor: color.accent,
  },
  keyRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm },
  find: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    padding: space.lg,
    borderRadius: radius.card,
    backgroundColor: color.accent,
  },
  findIcon: { width: 44, height: 44, borderRadius: 22, backgroundColor: color.surface, alignItems: 'center', justifyContent: 'center' },
  meet: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  pool: { gap: space.sm },
  blockHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: space.sm },
}));
