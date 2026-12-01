import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { backendEnabled } from '@/backend/client';
import { useKit } from '@/components/actions';
import { Art } from '@/components/art';
import { PlayerCard } from '@/components/card';
import { prizePool } from '@/components/cups';
import { Floodlight } from '@/components/glow';
import { Matchday, RefuelCard } from '@/components/matchday';
import { GameRow } from '@/components/nearby';
import { Tile } from '@/components/tile';
import { Avatar, Button, Card, firstName, FormStrip, greeting, hourLabel, Icon, IconButton, List, Screen, Section, taka, Txt } from '@/components/ui';
import { useAtTurf } from '@/hooks/useAtTurf';
import { checkinWindow, clockMs, mmss, nightKey, periodMs, score, SIDE_NAME } from '@/data/game';
import { lobbyOpen, metres, slotOver } from '@/data/nearby';
import { playerCard, positionName } from '@/data/rating';
import type { Booking, Game } from '@/data/types';
import { useHere } from '@/hooks/useHere';
import { useNow } from '@/hooks/useNow';
import { ME_ID, useLineUp, walletBalance } from '@/store/useLineUp';
import { color, font, radius, space, tier } from '@/theme/tokens';
import { themed } from '@/theme/scheme';

const night = (h: number) => (h < 6 ? h + 24 : h);

/** Three steps from booking to kick-off, so it's obvious what to do next. */
function Steps({ done }: { done: number }) {
  const labels = ['Check in', 'Pick sides', 'Play'];
  return (
    <View style={styles.steps} accessibilityLabel={`Step ${Math.min(done + 1, 3)} of 3: ${labels[Math.min(done, 2)]}`}>
      {labels.map((l, i) => (
        <View key={l} style={{ flex: 1, gap: 6 }}>
          <View style={[styles.stepBar, i < done && { backgroundColor: color.flood }, i === done && { backgroundColor: color.onBoard }]} />
          <Txt v="caption" tint={i <= done ? color.onBoard : color.onBoardDim}>
            {l}
          </Txt>
        </View>
      ))}
    </View>
  );
}

/** Your next game, as a scoreboard. */
function NextUp({ booking, live, now }: { booking?: Booking; live?: Game; now: number }) {
  const turf = useLineUp((s) => (booking ? s.turfs[booking.turfId] : undefined));

  if (!booking || !turf) {
    return (
      <Card style={{ gap: space.md }}>
        <Txt v="headline">No game booked tonight</Txt>
        <Txt v="dim">Join a game that’s short of players, or start one at a free turf and we’ll fill it.</Txt>
        <Button icon="lightning-bolt" label="Find me a game" onPress={() => router.push('/find')} />
      </Card>
    );
  }

  if (live) {
    const s = score(live);
    const ms = clockMs(live, now);
    const base = (live.period - 1) * periodMs(live.mode);
    return (
      <View style={styles.board}>
        <View style={styles.boardTop}>
          <View style={styles.liveRow}>
            <View style={styles.liveDot} />
            <Txt v="label" tint={color.onBoard}>
              Live at {turf.name}
            </Txt>
          </View>
          <Txt v="numeral" tint={color.flood}>
            {mmss(base + ms)}
          </Txt>
        </View>
        <View style={styles.scoreLine}>
          <Txt v="headline" tint={color.onBoardDim} style={{ width: 64 }}>
            {SIDE_NAME.A}
          </Txt>
          <Txt v="score" tint={color.onBoard}>
            {s.A} – {s.B}
          </Txt>
          <Txt v="headline" tint={color.onBoardDim} style={{ width: 64, textAlign: 'right' }}>
            {SIDE_NAME.B}
          </Txt>
        </View>
        <Button kind="light" icon="whistle" label="Open referee mode" onPress={() => router.push({ pathname: '/game/[id]', params: { id: live.id } })} />
      </View>
    );
  }

  const win = checkinWindow(booking, now);
  const here = booking.checkedInIds.includes(ME_ID);
  const played = booking.gameIds.length > 0;
  const step = played ? 3 : here ? 1 : 0;
  const status = played
    ? `${booking.gameIds.length} game${booking.gameIds.length > 1 ? 's' : ''} played. Start another or see results.`
    : here
      ? `${booking.checkedInIds.length} of ${booking.rosterIds.length} here. Pick sides when you’re ready.`
      : win.state === 'early'
        ? `${booking.rosterIds.length} coming. Check-in opens 15 minutes before.`
        : win.state === 'open'
          ? 'Check-in is open. Tap when you reach the turf.'
          : 'This slot has ended.';

  return (
    <View style={styles.board}>
      <View style={styles.boardTop}>
        <Txt v="label" tint={color.onBoardDim}>
          Next up
        </Txt>
        <Txt v="label" tint={color.onBoardDim}>
          {turf.area}
        </Txt>
      </View>
      <View style={{ gap: 2 }}>
        <Txt v="score" tint={color.onBoard} style={{ fontSize: 56, lineHeight: 60 }}>
          {hourLabel(booking.hour)}
        </Txt>
        <Txt v="headline" tint={color.onBoard}>
          {turf.name}
        </Txt>
        <Txt v="label" tint={color.onBoardDim}>
          {status}
        </Txt>
      </View>
      <Steps done={step} />
      {!backendEnabled && win.state === 'early' ? (
        <Pressable
          accessibilityRole="button"
          hitSlop={8}
          onPress={() => useLineUp.setState((st) => ({ bookings: { ...st.bookings, [booking.id]: { ...booking, hour: new Date().getHours() } } }))}>
          <Txt v="caption" tint={color.onBoardDim} style={{ textDecorationLine: 'underline' }}>
            Demo: jump to kick-off
          </Txt>
        </Pressable>
      ) : null}
      <Button
        kind="light"
        icon={here ? 'whistle-outline' : 'map-marker-check-outline'}
        label={played ? 'Open booking' : here ? 'Pick sides' : 'Check in'}
        onPress={() => router.push({ pathname: here && !played ? '/booking/[id]/setup' : '/booking/[id]', params: { id: booking.id } })}
      />
    </View>
  );
}

function InboxButton() {
  const unread = useLineUp((s) => Object.values(s.chats).reduce((n, c) => n + c.unread, 0));
  return (
    <View>
      <IconButton icon="message-text-outline" label={unread ? `Messages, ${unread} unread` : 'Messages'} filled onPress={() => router.push('/messages')} />
      {unread ? (
        <View style={styles.badge} pointerEvents="none">
          <Txt v="caption" tint={color.onBoard} style={{ fontFamily: font.bodySemi, fontSize: 11, lineHeight: 14 }}>
            {unread}
          </Txt>
        </View>
      ) : null}
    </View>
  );
}

export default function Home() {
  const me = useLineUp((s) => s.players[ME_ID]);
  const bookings = useLineUp((s) => s.bookings);
  const games = useLineUp((s) => s.games);
  const lobbies = useLineUp((s) => s.lobbies);
  const turfs = useLineUp((s) => s.turfs);
  const tournaments = useLineUp((s) => s.tournaments);
  const balance = useLineUp(walletBalance);
  const kit = useKit();
  const live = Object.values(games).find((g) => g.status !== 'finished' && g.refereeId === ME_ID);
  const now = useNow(live ? 1000 : 30_000);
  const here = useHere();
  const at = useAtTurf(now);
  const atTurf = at ? turfs[at.turfId] : undefined;
  const machines = useLineUp((s) => s.machines);

  const tonight = nightKey(now);
  const mine = Object.values(bookings)
    .filter((b) => b.bookedById === ME_ID && b.date === tonight)
    .sort((a, b) => night(a.hour) - night(b.hour));
  const next = live ? bookings[live.bookingId] : (mine.find((b) => checkinWindow(b, now).state !== 'over') ?? mine[0]);
  // It's time: your slot's check-in is open, or your game is on.
  const matchday = next && (checkinWindow(next, now).state === 'open' || Object.values(games).some((g) => g.bookingId === next.id && g.status !== 'finished')) ? next : undefined;
  const turfNow = matchday?.turfId ?? at?.turfId;
  const machineHere = turfNow ? Object.values(machines).find((m) => m.turfId === turfNow) : undefined;
  const card = playerCard(me, games);
  const yours = lobbies.filter((l) => l.joinedIds.includes(ME_ID) && !slotOver(l.hour, now) && !(l.hostId === ME_ID && l.status === 'booked'));
  const near = lobbies
    .filter((l) => lobbyOpen(l, now) && !l.joinedIds.includes(ME_ID) && turfs[l.turfId])
    .sort((a, b) => metres(here.coords, turfs[a.turfId].coords) - metres(here.coords, turfs[b.turfId].coords))
    .slice(0, 6);
  const cup = Object.values(tournaments)
    .filter((t) => t.status === 'registering')
    .sort((a, b) => prizePool(b) - prizePool(a))[0];

  return (
    <Screen>
      <View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="Your profile" onPress={() => router.push('/me')} hitSlop={8}>
          <Avatar name={me.name} sizePx={44} ring={kit} />
        </Pressable>
        <View style={{ flex: 1 }}>
          <Txt v="label">{greeting(new Date(now))}</Txt>
          <Txt v="headline" accessibilityRole="header" style={{ fontSize: 20 }}>
            {firstName(me.name)}
          </Txt>
        </View>
        <IconButton icon="qrcode-scan" label="Scan to pay" filled onPress={() => router.push('/scan')} />
        <InboxButton />
      </View>

      {/* It's time: your slot, the clock, your numbers and a cold drink come first. */}
      {matchday ? (
        <>
          <Matchday booking={matchday} />
          <RefuelCard turfId={matchday.turfId} />
          <Tile tone="carbon" art="boot" size="sm" title="Rent gear" caption="Boots, kits, balls from the desk" onPress={() => router.push({ pathname: '/shop/[turfId]', params: { turfId: matchday.turfId } })} />
        </>
      ) : null}

      {/* You, lit up: your card, your form, your money */}
      <View style={styles.hero}>
        <Floodlight tint={kit} strength={0.5} cx={0.28} cy={0.5} rx={0.6} ry={0.5} />
        <PlayerCard player={me} games={games} width={132} compact onPress={() => router.push('/me')} />
        <View style={{ flex: 1, gap: space.sm }}>
          <View>
            <Txt style={styles.ovr}>{card.ovr}</Txt>
            <Txt v="label" tint={color.ink}>
              {tier[card.tier].name}
              {card.inForm ? ', in form' : ''}. {positionName[me.position]}
            </Txt>
          </View>
          <FormStrip form={card.form} />
          <Pressable accessibilityRole="button" accessibilityLabel={`${balance} points. Opens your points`} onPress={() => router.push('/wallet')} style={styles.balance}>
            <Art kind="coin" size={26} />
            <Txt v="headline" style={{ fontFamily: font.display, fontSize: 22, lineHeight: 26, letterSpacing: 0.5 }}>
              {balance.toLocaleString('en-IN')}
            </Txt>
            <Txt v="caption">points</Txt>
            <Icon name="chevron-right" size={18} tint={color.inkFaint} />
          </Pressable>
        </View>
      </View>

      {!matchday && atTurf ? (
        <View style={styles.atTurf}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
            <View style={styles.hereDot} />
            <Txt v="label" tint={color.ink} style={{ flex: 1 }}>
              You’re at {atTurf.name}
            </Txt>
          </View>
          <RefuelCard turfId={atTurf.id} />
          <Tile tone="carbon" art="boot" size="sm" title="Rent gear" caption="Boots, kits, balls from the desk" onPress={() => router.push({ pathname: '/shop/[turfId]', params: { turfId: atTurf.id } })} />
        </View>
      ) : null}

      <View style={{ gap: space.md }}>
        <Tile
          tone="volt"
          art="ballOrbit"
          size="lg"
          title="Find me a game"
          caption={near.length ? `${near.length} near you need players tonight` : 'We’ll match you to the closest game'}
          badge={near.length ? `${near.length} open now` : undefined}
          hint="Matches you to the closest game that needs a player"
          onPress={() => router.push('/find')}
        />
        <View style={{ flexDirection: 'row', gap: space.md }}>
          <Tile tone="carbon" art="pin" size="sm" title="Book a turf" caption="Find a slot at your local area" onPress={() => router.push({ pathname: '/play', params: { tab: 'pitches' } })} style={{ flex: 1 }} />
          <Tile
            tone="ocean"
            art="redbull"
            size="sm"
            title="Scan to buy"
            caption={machineHere ? 'Make hydration break count' : 'Machine, desk or pass'}
            hint={machineHere ? 'Opens the drinks machine at this turf' : 'Opens the scanner'}
            onPress={() => (machineHere ? router.push({ pathname: '/vend/[machineId]', params: { machineId: machineHere.id } }) : router.push('/scan'))}
            style={{ flex: 1 }}
          />
        </View>
      </View>

      {matchday ? null : <NextUp booking={next} live={live} now={now} />}

      {yours.length ? (
        <Section title="Your open games">
          <List inset={space.lg + 64 + space.md}>
            {yours.map((l) => (
              <GameRow key={l.id} lobby={l} from={here.coords} now={now} />
            ))}
          </List>
        </Section>
      ) : null}

      {cup ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${cup.name}. ${taka(prizePool(cup))} prize money. Opens the cup`}
          onPress={() => router.push({ pathname: '/tournament/[id]', params: { id: cup.id } })}
          style={({ pressed }) => [styles.cup, pressed && { transform: [{ scale: 0.98 }] }]}>
          <LinearGradient colors={[tier.gold.from, tier.gold.to]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
          <Icon name="trophy" size={40} tint={tier.gold.ink} />
          <View style={{ flex: 1 }}>
            <Txt v="label" tint={tier.gold.ink}>
              {cup.name}
            </Txt>
            <Txt tint={tier.gold.ink} style={{ fontFamily: font.display, fontSize: 30, lineHeight: 34 }}>
              {taka(prizePool(cup))} to win
            </Txt>
          </View>
          <Icon name="chevron-right" tint={tier.gold.ink} />
        </Pressable>
      ) : null}

    </Screen>
  );
}

const styles = themed(() => StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: space.md, marginTop: space.sm },
  hero: { flexDirection: 'row', alignItems: 'center', gap: space.xl, paddingVertical: space.lg, marginHorizontal: -space.lg, paddingHorizontal: space.lg },
  ovr: { fontFamily: font.display, fontSize: 64, lineHeight: 64, color: color.ink },
  balance: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    alignSelf: 'flex-start',
    minHeight: 44,
    paddingHorizontal: space.md,
    borderRadius: radius.pill,
    backgroundColor: color.glass,
    borderWidth: 1,
    borderColor: color.glassLine,
  },
  atTurf: { gap: space.md, padding: space.md, borderRadius: radius.tile, backgroundColor: color.glass, borderWidth: 1.5, borderColor: color.go },
  hereDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: color.go },
  board: { backgroundColor: color.board, borderRadius: radius.card, padding: space.lg, gap: space.lg, borderWidth: 1, borderColor: color.boardLine },
  boardTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  liveRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  liveDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: color.live },
  scoreLine: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  steps: { flexDirection: 'row', gap: space.sm },
  stepBar: { height: 4, borderRadius: 2, backgroundColor: color.boardLine },
  cup: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.lg, borderRadius: radius.card, overflow: 'hidden' },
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
}));
