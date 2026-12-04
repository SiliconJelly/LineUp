import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { positionName } from '@/components/profile';
import { Countdown } from '@/components/seats';
import { SwipeDeck } from '@/components/swipeDeck';
import { Avatar, Button, Card, Chip, Empty, firstName, Screen, Txt } from '@/components/ui';
import { UndoToast } from '@/components/undoToast';
import { distanceLabel, distanceM } from '@/data/game';
import { playerSpot } from '@/data/nearby';
import { openSeats, slotWords, timeLeft } from '@/data/solo';
import type { Player, SeatRequest, SharedSlot } from '@/data/types';
import { useNow } from '@/hooks/useNow';
import { ME_ID, useLineUp } from '@/store/useLineUp';
import { themed } from '@/theme/scheme';
import { color, radius, space } from '@/theme/tokens';

type Decision = { key: string; text: string; requestId: string; approve: boolean };

/** Best first: the position you need, people who turn up, people you know, then who's closest. */
function rank(rs: SeatRequest[], slot: SharedSlot, players: Record<string, Player>, connections: Record<string, string>, turf: { lat: number; lng: number }) {
  const score = (r: SeatRequest) => {
    const p = players[r.playerId];
    if (!p) return 99;
    return (slot.wants.includes(p.position) ? -2 : 0) - p.stats.reliability / 100 - Math.min(p.stats.matches, 30) / 30 - (connections[p.id] === 'connected' ? 1 : 0) + distanceM(playerSpot(p), turf) / 10_000;
  };
  return [...rs].sort((a, b) => score(a) - score(b));
}

function PersonCard({ r, slot }: { r: SeatRequest; slot: SharedSlot }) {
  const p = useLineUp((s) => s.players[r.playerId]);
  const turf = useLineUp((s) => s.turfs[slot.turfId]);
  const connected = useLineUp((s) => s.connections[r.playerId] === 'connected');
  const now = useNow(30_000);
  if (!p) return null;
  const m = turf ? distanceM(playerSpot(p), turf.coords) : 0;
  return (
    <Card style={styles.card}>
      <View style={styles.head}>
        <Avatar name={p.name} sizePx={64} kit={p.kit} />
        <View style={{ flex: 1 }}>
          <Txt v="title" numberOfLines={1}>
            {p.name}
          </Txt>
          <Txt v="label">
            {positionName[p.position]}, {p.area}, {distanceLabel(m)} from the turf
          </Txt>
        </View>
      </View>
      <Txt v="headline">
        Played {p.stats.matches} · turns up {p.stats.reliability}% of the time
      </Txt>
      <View style={styles.chips}>
        {slot.wants.includes(p.position) ? <Chip label={`The ${p.position} you need`} icon="account-search-outline" /> : null}
        {connected ? <Chip label="You’re connected" icon="account-check-outline" /> : null}
        <Chip label={`Rated ${p.stats.rating.toFixed(1)}`} />
        {r.party?.length ? <Chip label={`Brings ${r.party.length} ${r.party.length === 1 ? 'friend' : 'friends'}: a yes seats all ${r.party.length + 1}`} icon="account-group-outline" /> : null}
      </View>
      {r.note ? <Txt v="dim">“{r.note}”</Txt> : null}
      <Txt v="caption">Asked {timeLeft(now - r.createdAt)} ago. Ends by itself in {timeLeft(r.expiresAt - now)}.</Txt>
    </Card>
  );
}

/** The booker's deck: one person per card. Right to approve, left to decline. */
export default function SlotRequests() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const slot = useLineUp((s) => s.slots[id] ?? Object.values(s.slots).find((x) => x.lobbyId === id));
  const turf = useLineUp((s) => (slot ? s.turfs[slot.turfId] : undefined));
  const requests = useLineUp((s) => s.seatRequests);
  const shares = useLineUp((s) => s.shares);
  const players = useLineUp((s) => s.players);
  const connections = useLineUp((s) => s.connections);
  const answer = useLineUp((s) => s.answerSeatRequest);
  const toast = useLineUp((s) => s.showToast);
  const [held, setHeld] = useState<Decision | null>(null);

  // An answer is sent once its five seconds of Undo are up, or when you leave the screen.
  const pending = useRef<Decision | null>(null);
  const commit = () => {
    const d = pending.current;
    pending.current = null;
    if (d) answer(d.requestId, d.approve);
  };
  const commitRef = useRef(commit);
  useEffect(() => {
    commitRef.current = commit;
  });
  useEffect(() => () => commitRef.current(), []);

  if (!slot || !turf || slot.bookerId !== ME_ID) {
    return (
      <Screen back title="Requests">
        <Txt v="dim">Only the person who booked the slot sees its requests.</Txt>
      </Screen>
    );
  }

  const waiting = rank(
    Object.values(requests).filter((r) => r.slotId === slot.id && r.kind === 'ask' && r.status === 'pending' && r.id !== held?.requestId),
    slot,
    players,
    connections,
    turf.coords,
  );
  const seats = openSeats(slot, shares);
  const unpaid = Object.values(shares).filter((x) => x.slotId === slot.id && x.status === 'pending' && x.playerId !== ME_ID).length;

  const decide = (r: SeatRequest, approve: boolean) => {
    commit();
    const name = firstName(players[r.playerId]?.name) || 'them';
    const d = { key: `${r.id}-${approve}`, requestId: r.id, approve, text: approve ? `Approved ${name}. They have 30 minutes to pay` : `Declined ${name}. They won’t see your name` };
    pending.current = d;
    setHeld(d);
  };

  const best = Math.min(seats, waiting.length);

  return (
    <Screen
      back
      title={waiting.length ? `Requests (${waiting.length})` : 'Requests'}
      subtitle={`${slotWords(slot, turf.name)}. ${seats} ${seats === 1 ? 'seat' : 'seats'} open${unpaid ? `, ${unpaid} approved and paying` : ''}.`}>
      {slot.status === 'held' && slot.payBy ? <Countdown until={slot.payBy} suffix="left to fill it" /> : null}
      {waiting.length > 1 && best > 0 ? (
        <Button
          kind="secondary"
          icon="account-multiple-check-outline"
          label={`Approve the best ${best}`}
          accessibilityHint="Approves the top people for the seats left. The first to pay get them"
          onPress={() => {
            commit();
            setHeld(null);
            waiting.slice(0, best).forEach((r) => answer(r.id, true));
            toast(`Approved ${best}. The first to pay get the seats`);
          }}
        />
      ) : null}
      {waiting.length ? (
        <SwipeDeck
          items={waiting}
          keyOf={(r) => r.id}
          render={(r) => <PersonCard r={r} slot={slot} />}
          onSwipe={(r, dir) => decide(r, dir === 'right')}
          yes="Approve"
          no="Decline"
          yesHint="They get 30 minutes to pay their share"
          noHint="They’re told the game filled up. Your name isn’t shown"
        />
      ) : (
        <Empty
          icon="account-clock-outline"
          title="Nobody waiting"
          body={seats ? 'Share the link or invite players nearby. Asks show up here as cards.' : 'The game is full. Raise the maximum to take more.'}
          action={<Button kind="secondary" label="Back to the slot" onPress={() => router.back()} />}
        />
      )}
      {waiting.length ? <Txt v="caption">You can approve more people than there are seats: the first to pay get them, and the rest are told it filled up.</Txt> : null}
      <UndoToast
        item={held}
        onUndo={() => {
          pending.current = null;
          setHeld(null);
        }}
        onDone={() => {
          commit();
          setHeld(null);
        }}
      />
    </Screen>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    card: { gap: space.md, borderRadius: radius.card, borderWidth: 1, borderColor: color.line },
    head: { flexDirection: 'row', alignItems: 'center', gap: space.md },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  }),
);
