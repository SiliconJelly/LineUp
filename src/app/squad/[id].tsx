import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { backendEnabled } from '@/backend/client';
import { addPlayers, cancel, cancelTerms, confirmDemo, demoReservationsOn, ensureInvite, leave, loadBook, payWithCredit, setKit, setSpot, sharePaid, shuffleLineup, takeOn, watchGame } from '@/booking/actions';
import { CANCEL_FEE, CANCEL_HOURS, coreOn, inviteUrl, kitName, mySpot, nightLabel, organises, paidCount, PASS_DAYS, seats, slotStart, SOLO_SPOTS, teamCore, type CancelTerms } from '@/booking/rules';
import { LineupSheet, sideNameFor } from '@/components/lineup';
import { creditFor, useBook } from '@/booking/useBook';
import { FacebookCard, FriendPicker, LinkField, ShareMeter, ShareRow, SideList } from '@/components/booking';
import { InviteGate } from '@/components/verify';
import { PaySheet } from '@/components/pay';
import { Button, Card, Empty, hourLabel, Icon, Pill, Screen, Sheet, taka, tap, Txt } from '@/components/ui';
import type { Side } from '@/data/types';
import { useNow } from '@/hooks/useNow';
import { ME_ID, useLineUp } from '@/store/useLineUp';
import { themed } from '@/theme/scheme';
import { color, font, radius, space } from '@/theme/tokens';

/** "30 min" or "2 h 10 min" when it's soon, otherwise null. */
const soon = (t: number, now: number) => {
  const m = Math.max(0, Math.round((t - now) / 60_000));
  if (m < 60) return `${m} min`;
  return m < 24 * 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : null;
};
const at = (t: number) => new Date(t).toLocaleString('en-GB', { weekday: 'short', hour: 'numeric', minute: '2-digit' });
/** "for 30 min" / "until Wed 18:00". */
const holdFor = (t: number, now: number) => (soon(t, now) ? `for ${soon(t, now)}` : `until ${at(t)}`);
/** "in 2 h 10 min" / "Wed 21:00". */
const kickIn = (t: number, now: number) => (soon(t, now) ? `in ${soon(t, now)}` : at(t));

/**
 * One game in shares. Everyone sees who's in and who's paid; the host (or
 * each Kickoff captain) shares the link and adds friends; you pay your own
 * share. When the last share is in, the pitch is booked.
 */
export default function SquadGame() {
  const { id, fresh } = useLocalSearchParams<{ id: string; fresh?: string }>();
  const game = useBook((s) => s.games[id]);
  const friends = useBook((s) => s.friends);
  const credit = useBook((s) => creditFor(s, s.games[id]?.turfId));
  const demoJoin = useBook((s) => s.demoFriendsJoin);
  const turf = useLineUp((s) => (game ? s.turfs[game.turfId] : undefined));
  const teams = useLineUp((s) => s.teams);
  const toast = useLineUp((s) => s.showToast);
  const now = useNow(15_000);
  const [paying, setPaying] = useState(false);
  const [picking, setPicking] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [terms, setTerms] = useState<CancelTerms | null | 'loading'>('loading');
  const [lineup, setLineup] = useState(false);
  const [busy, setBusy] = useState(false);
  // Staging only: the host can confirm a game with no payment. It never counts as revenue.
  const [demoOn, setDemoOn] = useState(false);

  useEffect(() => {
    if (backendEnabled) {
      void loadBook();
      void demoReservationsOn().then(setDemoOn);
    }
    useBook.getState().expire();
    // Changes anyone makes to the lineup, payments or players show up here live.
    return watchGame(id);
  }, [id]);

  // The server keeps only a digest of each invite link, so a phone without one asks for a fresh link.
  const hostSide = game ? mySpot(game, ME_ID) : undefined;
  const linkSide = game?.kind === 'kickoff' ? hostSide?.side : undefined;
  const hasLink = !!game?.invites.some((i) => (game.kind === 'kickoff' ? i.side === linkSide : true));
  const wantsLink = backendEnabled && game?.status === 'forming' && hostSide?.via === 'host' && !hasLink;
  useEffect(() => {
    if (wantsLink) void ensureInvite(id, linkSide);
  }, [wantsLink, id, linkSide]);

  if (!game || !turf) {
    return (
      <Screen back title="Game">
        <Empty icon="calendar-remove-outline" title="This game isn’t here" body="It may have been cancelled, or the link is old." action={<Button label="Book a pitch" onPress={() => router.replace('/book')} />} />
      </Screen>
    );
  }

  const me = mySpot(game, ME_ID);
  const leadsSide = (s: Side) => organises(game, ME_ID, s, (t) => (t ? teams[t]?.captainId : undefined));
  const forming = game.status === 'forming';
  const paid = paidCount(game);
  const all = seats(game);
  const off = me && !me.paidAt ? Math.min(credit, game.share) : 0;
  const due = game.share - off;
  // Which side you run: the host's side, or side B for the team that took on a Kickoff.
  const mySide: Side | null = !me ? null : game.kind === 'kickoff' ? (me.via === 'host' ? me.side : null) : me.via === 'host' ? 'A' : null;
  const leading = mySide != null;
  const team = mySide ? teams[mySide === 'A' ? (game.teamId ?? '') : (game.teamB ?? '')] : undefined;
  const coreNow = mySide ? coreOn(game, mySide) : 0;
  const core = teamCore(game.perSide);
  const room = game.kind === 'kickoff' ? Math.max(0, core - coreNow) : all - game.spots.length;
  const invite = game.invites.find((i) => (game.kind === 'kickoff' ? i.side === mySide : true));
  const pool =
    game.kind === 'kickoff'
      ? (team?.memberIds ?? []).filter((p) => !game.spots.some((s) => s.playerId === p))
      : [...new Set([...friends, ...(game.teamId ? (teams[game.teamId]?.memberIds ?? []) : [])])].filter((p) => p !== ME_ID && !game.spots.some((s) => s.playerId === p));
  const myCaptainTeams = Object.values(teams).filter((t) => t.captainId === ME_ID && t.id !== game.teamId);
  const start = slotStart(game.date, game.hour);
  const when = `${nightLabel(game.date)}, ${hourLabel(game.hour)}`;
  // The host while it fills; once booked, the host or the captain who took on a Kickoff, until kick-off.
  const canCancel = start > now && (forming ? game.hostId === ME_ID : game.status === 'confirmed' && me?.via === 'host');
  const message = game.kind === 'kickoff' ? `Kickoff ${when} at ${turf.name}. Join ${team?.name ?? 'us'}:` : `Football ${when} at ${turf.name}, ${taka(game.share)} each. Join here:`;

  const add = async (ids: string[]) => {
    const r = await addPlayers(game.id, ids);
    if ('error' in r) toast(r.error);
    else {
      tap('success');
      toast(`Added ${r.ok}. They pay their own share`);
    }
  };

  const bookWithoutPaying = async () => {
    setBusy(true);
    const r = await confirmDemo(game.id);
    setBusy(false);
    if ('error' in r) toast(r.error);
    else {
      tap('success');
      toast('Booked for testing. No payment taken');
    }
  };

  const payCredit = async () => {
    setBusy(true);
    const r = await payWithCredit(game.id);
    setBusy(false);
    if ('error' in r) toast(r.error);
    else {
      tap('success');
      toast('Paid with your credit');
    }
  };

  return (
    <Screen back title={turf.name} subtitle={`${when}, ${game.perSide}-a-side, ${game.minutes === 90 ? '1½ hours' : '1 hour'}`}>
      {/* The scoreboard: kind, time, and how close it is to being booked */}
      <View style={styles.board} accessibilityRole="summary">
        <View style={styles.boardTop}>
          <Pill label={game.kind === 'kickoff' ? 'Kickoff' : 'Squad'} tone="board" icon={game.kind === 'kickoff' ? 'whistle' : 'account-group-outline'} />
          <Txt v="label" tint={game.status === 'confirmed' ? color.flood : color.onBoardDim} style={{ fontFamily: font.bodySemi }}>
            {game.status === 'confirmed' ? 'Booked' : game.status === 'cancelled' ? 'Cancelled' : 'Filling'}
          </Txt>
        </View>
        <View>
          <Txt v="score" tint={color.onBoard} style={{ fontSize: 56, lineHeight: 60 }}>
            {hourLabel(game.hour)}
          </Txt>
          <Txt v="headline" tint={color.onBoard}>
            {nightLabel(game.date)} at {turf.name}
          </Txt>
          <Txt v="label" tint={color.onBoardDim}>
            {forming
              ? game.holdUntil
                ? `Held ${holdFor(game.holdUntil, now)}. ${paid === 0 ? 'Pay your share to keep it longer.' : 'Booked when every share is in.'}`
                : 'Booked when every share is in.'
              : game.status === 'confirmed'
                ? start > now
                  ? game.demo
                    ? `Kick-off ${kickIn(start, now)}. Booked for testing, no payment.`
                    : `Kick-off ${kickIn(start, now)}. Everyone paid ${taka(game.share)}.`
                  : 'On now.'
                : 'Paid shares go back through the payment app they came from.'}
          </Txt>
        </View>
        {game.status !== 'cancelled' ? <ShareMeter game={game} dark /> : null}
      </View>

      {/* Your share */}
      {me && forming && !me.paidAt ? (
        <Card style={{ gap: space.md }}>
          <View style={styles.row}>
            <View style={styles.dueIcon}>
              <Icon name="cash-clock" tint={color.onAccent} />
            </View>
            <View style={{ flex: 1 }}>
              <Txt v="headline">Your share: {taka(game.share)}</Txt>
              <Txt v="label">
                {me.payBy
                  ? `LineUp put you in a side. Pay within ${soon(me.payBy, now) ?? '30 min'} or the spot goes to the next player.`
                  : off
                    ? `${taka(off)} off with your credit. You pay ${taka(due)}.`
                    : 'Everyone pays the same. Nobody pays for the whole pitch.'}
              </Txt>
            </View>
          </View>
          {due === 0 ? (
            <Button icon="tag-outline" label={busy ? 'Paying…' : `Use ${taka(off)} credit`} disabled={busy} onPress={payCredit} />
          ) : (
            <Button icon="lock-outline" label={`Pay ${taka(due)}`} onPress={() => setPaying(true)} />
          )}
          {demoOn && me.via === 'host' && paid === 0 ? (
            <Button kind="secondary" icon="flask-outline" label={busy ? 'Booking…' : 'Book without paying (staging)'} disabled={busy} onPress={bookWithoutPaying} />
          ) : null}
        </Card>
      ) : me?.paidAt ? (
        <View style={styles.paidLine} accessible accessibilityLabel={`You paid your share${me.credit ? `, ${taka(me.credit)} of it with credit` : ''}`}>
          <Icon name="check-circle" tint={color.go} />
          <Txt v="label" tint={color.ink} style={{ flex: 1 }}>
            You’ve paid your share{me.credit ? `, ${taka(me.credit)} of it with credit` : ''}.
          </Txt>
        </View>
      ) : null}

      {/* Bringing people: link, apps, Facebook friends */}
      {forming && leading && invite && room > 0 ? (
        <Card style={{ gap: space.md }}>
          <View>
            <Txt v="headline">{game.kind === 'kickoff' ? `Bring ${room} more from ${team?.name ?? 'your team'}` : `Invite ${room} more`}</Txt>
            <Txt v="label">
              {game.kind === 'kickoff'
                ? `Your side brings ${core}. Once they’re in, LineUp adds ${SOLO_SPOTS} solo players.`
                : fresh
                  ? 'Your slot is held. Send the link: each friend pays their own share.'
                  : 'Each friend pays their own share from their phone.'}
            </Txt>
          </View>
          <InviteGate compact>
            <LinkField url={inviteUrl(invite.code)} />
            <ShareRow url={inviteUrl(invite.code)} text={message} onShared={() => !backendEnabled && game.kind === 'squad' && demoJoin(game.id)} />
            <Button kind="secondary" icon="account-multiple-plus" label={game.kind === 'kickoff' ? 'Add teammates' : 'Add friends on LineUp'} onPress={() => setPicking(true)} />
            {game.kind === 'squad' ? <FacebookCard compact /> : null}
          </InviteGate>
        </Card>
      ) : null}

      {/* Take on an open Kickoff */}
      {forming && game.kind === 'kickoff' && !game.teamB && !me ? (
        <Card style={{ gap: space.md }}>
          <Txt v="headline">Take this on with your team</Txt>
          <Txt v="label">
            Bring {core} of {game.perSide}, LineUp adds {SOLO_SPOTS}. {taka(game.share)} each.
          </Txt>
          {myCaptainTeams.length ? (
            myCaptainTeams.map((t) => (
              <Button
                key={t.id}
                icon="swap-horizontal"
                label={`Take it on with ${t.name}`}
                onPress={async () => {
                  const r = await takeOn(game.id, t.id);
                  if ('error' in r) toast(r.error);
                  else {
                    tap('success');
                    toast(`${t.name} is in. Add your teammates`);
                  }
                }}
              />
            ))
          ) : (
            <Txt v="dim">You need a team you captain. Or play solo from the Kickoff tab and LineUp may put you here.</Txt>
          )}
        </Card>
      ) : null}

      {game.spots.length && game.status !== 'cancelled' ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Manage your team: sides, kits, positions and numbers"
          onPress={() => {
            tap();
            setLineup(true);
          }}
          style={({ pressed }) => [styles.manage, pressed && { transform: [{ scale: 0.985 }] }]}>
          <View style={styles.kitPair}>
            <View style={[styles.kitBig, { backgroundColor: game.kits?.A ?? color.accent }]} />
            <View style={[styles.kitBig, styles.kitBack, { backgroundColor: game.kits?.B ?? color.ink }]} />
          </View>
          <View style={{ flex: 1 }}>
            <Txt v="headline">Manage your team</Txt>
            <Txt v="label" numberOfLines={2}>
              {(['A', 'B'] as Side[]).some(leadsSide)
                ? `${kitName(game.kits?.A)} v ${kitName(game.kits?.B)}. Move players, kits, positions and numbers.`
                : 'See the lineup and set your own position and number.'}
            </Txt>
          </View>
          <Icon name="chevron-right" tint={color.inkFaint} />
        </Pressable>
      ) : null}

      <View style={styles.sides}>
        {(['A', 'B'] as Side[]).map((s) => (
          <SideList key={s} game={game} side={s} />
        ))}
      </View>
      {game.playerCount != null && !game.spots.length ? (
        <Txt v="caption" style={{ textAlign: 'center' }}>
          {game.playerCount} players in so far. Names show once you’re in.
        </Txt>
      ) : null}

      {/* Leaving and cancelling */}
      {forming && me && !me.paidAt && me.via !== 'host' ? (
        <Button
          kind="ghost"
          label="Leave this game"
          onPress={async () => {
            await leave(game.id);
            router.back();
          }}
        />
      ) : null}
      {canCancel ? (
        <Button
          kind="danger"
          icon="close-circle"
          label="Cancel the game"
          onPress={() => {
            setTerms('loading');
            setConfirmCancel(true);
            cancelTerms(game.id)
              .then(setTerms)
              .catch(() => setTerms(null));
          }}
        />
      ) : null}

      <PaySheet
        open={paying}
        onClose={() => setPaying(false)}
        amount={due}
        discount={off}
        title={`${turf.name}, ${when} share`}
        kind="share"
        orderId={`share-${game.id}`}
        order={{ purpose: 'share', ref: game.id }}
        onPaid={({ method }) => {
          sharePaid(game.id, method);
          toast(paid + 1 >= all ? 'Booked: everyone’s in' : 'Paid. Your spot is locked');
        }}
      />
      <LineupSheet
        open={lineup}
        onClose={() => setLineup(false)}
        game={game}
        me={ME_ID}
        sideName={sideNameFor(game, (t) => (t ? teams[t]?.name : undefined))}
        canLead={leadsSide}
        onSpot={async (who, patch) => {
          const r = await setSpot(game.id, who, patch);
          return 'error' in r ? r.error : null;
        }}
        onKit={async (s, hex) => {
          const r = await setKit(game.id, s, hex);
          return 'error' in r ? r.error : null;
        }}
        onShuffle={async () => {
          const r = await shuffleLineup(game.id);
          return 'error' in r ? r.error : null;
        }}
      />
      <FriendPicker open={picking} onClose={() => setPicking(false)} pool={pool} max={room} title={game.kind === 'kickoff' ? 'Add teammates' : 'Add friends'} onAdd={add} />
      <Sheet open={confirmCancel} title="Cancel the game?" onClose={() => setConfirmCancel(false)}>
        <View style={{ padding: space.lg, gap: space.md }}>
          {terms === 'loading' ? (
            <Txt v="dim">Checking what cancelling means now…</Txt>
          ) : forming || !terms || terms.outcome === 'full' ? (
            <Txt v="dim">
              The slot goes back on sale. {paid ? `${paid} ${paid === 1 ? 'player has' : 'players have'} paid: their money goes back through the app they paid with, in 3 to 5 days, and any credit used comes back straight away.` : 'Nobody has paid yet.'}
            </Txt>
          ) : terms.outcome === 'refund' ? (
            <>
              <Txt v="dim">
                It’s {CANCEL_HOURS} hours or more before kick-off, so everyone on your team who paid gets their share back less ৳{CANCEL_FEE}, through the app they paid with, in 3 to 5 days.
                {game.kind === 'kickoff' ? ' The other team and the solo players get all of theirs back.' : ''}
              </Txt>
              <Txt v="label" tint={color.ink}>
                You get {taka(terms.cashBack)} back{terms.creditBack ? ` and ${taka(terms.creditBack)} credit` : ''}. Your team can then book at {turf.name} a day before anyone else for {PASS_DAYS} days.
              </Txt>
            </>
          ) : (
            <>
              <Txt v="dim">
                It’s less than {CANCEL_HOURS} hours before kick-off, so no money goes back. What each player on your team paid becomes credit at {turf.name} for {PASS_DAYS} days, and your team can book there a day before anyone else.
                {game.kind === 'kickoff' ? ' The other team and the solo players get all of theirs back.' : ''}
              </Txt>
              <Txt v="label" tint={color.ink}>
                Yours: {taka(terms.turfCredit)} to spend at {turf.name}.
              </Txt>
            </>
          )}
          <Button
            kind="danger"
            label="Cancel the game"
            disabled={terms === 'loading'}
            onPress={async () => {
              setConfirmCancel(false);
              const r = await cancel(game.id);
              if ('error' in r) toast(r.error);
              else if (r.ok === 'refund') toast('Game cancelled. Refunds are on their way');
              else if (r.ok === 'credit') toast(`Game cancelled. Your credit is waiting at ${turf.name}`);
              else toast('Game cancelled');
            }}
          />
          <Button kind="ghost" label="Keep it" onPress={() => setConfirmCancel(false)} />
        </View>
      </Sheet>
    </Screen>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    board: { backgroundColor: color.board, borderRadius: radius.card, padding: space.lg, gap: space.lg, borderWidth: 1, borderColor: color.boardLine },
    boardTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    row: { flexDirection: 'row', alignItems: 'center', gap: space.md },
    dueIcon: { width: 44, height: 44, borderRadius: 22, backgroundColor: color.accent, alignItems: 'center', justifyContent: 'center' },
    paidLine: { flexDirection: 'row', alignItems: 'center', gap: space.sm, padding: space.md, borderRadius: radius.md, backgroundColor: color.goSoft },
    sides: { flexDirection: 'row', flexWrap: 'wrap', gap: space.md },
    manage: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.lg, borderRadius: radius.card, backgroundColor: color.glass, borderWidth: 1, borderColor: color.glassLine },
    kitPair: { width: 52, height: 40 },
    kitBig: { position: 'absolute', left: 0, top: 0, width: 36, height: 36, borderRadius: 18, borderWidth: 2, borderColor: color.bg },
    kitBack: { left: 18, top: 4 },
  }),
);
