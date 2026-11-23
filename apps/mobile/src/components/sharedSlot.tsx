import { router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Share as ShareSheet, StyleSheet, View } from 'react-native';

import { distanceM } from '@/data/game';
import { metres, playerSpot } from '@/data/nearby';
import {
  backTo,
  collected,
  dateLabel,
  dayTime,
  expectedBack,
  HOLD_WINDOW_MS,
  holdsSeat,
  hourWord,
  MAX_EXTRA,
  moneyWorry,
  openSeats,
  paidSeats,
  pointsWorth,
  releaseWords,
  slotKickoff,
  slotShares,
  slotStatusWord,
  slotWords,
  timeLeft,
  toGo,
} from '@/data/solo';
import type { SharedSlot } from '@/data/types';
import { useHere } from '@/hooks/useHere';
import { useNow } from '@/hooks/useNow';
import { ME_ID, useLineUp } from '@/store/useLineUp';
import { themed } from '@/theme/scheme';
import { color, space } from '@/theme/tokens';

import { placeLine, PlayerRow, wantsLabel } from './nearby';
import { Countdown, MoneyBar, SeatDots } from './seats';
import { PayShareSheet } from './slotCard';
import { Avatar, Button, Card, Field, firstName, IconButton, List, ListRow, Pill, Screen, Section, Sheet, taka, tap, Txt } from './ui';

type Open = null | 'friend' | 'invite' | 'cancel' | 'leave' | 'giveup';

/** A shared slot: the money bar, the 48-hour clock, and what you can do next. */
export function SharedSlotScreen({ slot }: { slot: SharedSlot }) {
  const turf = useLineUp((s) => s.turfs[slot.turfId]);
  const players = useLineUp((s) => s.players);
  const shares = useLineUp((s) => s.shares);
  const requests = useLineUp((s) => s.seatRequests);
  const refunds = useLineUp((s) => s.refunds);
  const toast = useLineUp((s) => s.showToast);
  const requestSeat = useLineUp((s) => s.requestSeat);
  const withdraw = useLineUp((s) => s.withdrawSeatRequest);
  const setMax = useLineUp((s) => s.setMaxPlayers);
  const payForFriend = useLineUp((s) => s.payForFriend);
  const invite = useLineUp((s) => s.inviteToSlot);
  const cancel = useLineUp((s) => s.cancelSlot);
  const leave = useLineUp((s) => s.leaveSlot);
  const giveUp = useLineUp((s) => s.giveUpSeat);
  const here = useHere();
  const now = useNow(15_000);
  const [paying, setPaying] = useState<string | null>(null);
  const [open, setOpen] = useState<Open>(null);
  const [guest, setGuest] = useState('');

  const mine = slot.bookerId === ME_ID;
  const all = slotShares(slot, shares);
  const myShares = all.filter((x) => x.playerId === ME_ID);
  const mySeat = myShares.find((x) => !x.guestName && (holdsSeat(x) || x.status === 'pending' || x.status === 'refunding' || x.status === 'refunded'));
  const myGuests = myShares.filter((x) => x.guestName && holdsSeat(x));
  const inIt = !!mySeat && holdsSeat(mySeat);
  const myAsk = Object.values(requests).find((r) => r.slotId === slot.id && r.playerId === ME_ID && (r.status === 'pending' || r.status === 'approved'));
  const waiting = Object.values(requests).filter((r) => r.slotId === slot.id && r.status === 'pending' && r.kind === 'ask');
  const paid = paidSeats(slot, shares);
  const seats = openSeats(slot, shares);
  const money = collected(slot, shares);
  const left = toGo(slot, shares);
  const kick = slotKickoff(slot);
  const live = slot.status === 'held' || slot.status === 'confirmed';
  const started = now >= kick;
  const m = turf ? metres(here.coords, turf.coords) : 0;
  const payable = mySeat?.status === 'pending' ? mySeat : undefined;
  const myRefund = mySeat ? Object.values(refunds).find((r) => r.shareId === mySeat.id) : undefined;

  if (!turf) {
    return (
      <Screen back title="Slot not found">
        <Txt v="dim">This turf may have been removed.</Txt>
      </Screen>
    );
  }

  const share = async () => {
    try {
      await ShareSheet.share({
        message: `Join my ${slot.format} at ${turf.name}, ${slotWords(slot)}. ${seats} ${seats === 1 ? 'seat' : 'seats'} left, ${taka(slot.share)} each through LineUp. lineup.app/slot/${slot.id}`,
      });
    } catch {
      toast('Couldn’t open sharing on this device');
    }
  };

  /* ---------- What's happening, in one line ---------- */

  let line: string;
  if (slot.status === 'pending') line = mine ? `Pay your ${taka(slot.share)} and ${turf.name} is held for you. You then have 48 hours to fill it.` : 'The booker hasn’t paid their share yet.';
  else if (slot.status === 'held') line = `${paid} of ${slot.minPlayers} paid, ${left} to go. Fill it by ${slot.payBy ? dayTime(slot.payBy, now) : 'the deadline'} or it goes back on sale and everyone gets their money back.`;
  else if (slot.status === 'confirmed')
    line = slot.settledAt
      ? `${paid} played. Points back have been paid.`
      : paid > slot.minPlayers
        ? `Confirmed and paid in full. ${paid} playing: everyone gets about ${pointsWorth(expectedBack(slot, paid))} back after kick-off.`
        : `Confirmed and paid in full. If more join, everyone gets points back after kick-off.`;
  else line = `${releaseWords[slot.releaseReason ?? 'deadline']}. It’s back on sale at ${turf.name}.${slot.releaseNote ? ` “${slot.releaseNote}”` : ''}`;

  /* ---------- Your seat ---------- */

  let seat: ReactNode = null;
  if (mySeat) {
    const how = mySeat.method === 'Wallet' ? 'from your LineUp balance' : mySeat.method ? `by ${mySeat.method}` : '';
    const word =
      mySeat.status === 'paid'
        ? `You’re in. Paid ${taka(mySeat.amount)} ${how}.`
        : mySeat.status === 'given_up'
          ? `Your seat is up for someone else. Your ${taka(mySeat.amount)} comes back ${backTo(mySeat.method)} when they pay.`
          : mySeat.status === 'pending'
            ? `${mine ? 'Your share' : 'You’re approved'}: pay ${taka(mySeat.amount)} in ${timeLeft(mySeat.payUntil - now)} to ${mine ? 'hold it' : 'keep your seat'}.`
            : mySeat.status === 'refunding' || (myRefund && myRefund.status !== 'done')
              ? `Refund on its way: ${taka(mySeat.amount)} ${backTo(mySeat.method)}.`
              : mySeat.status === 'refunded'
                ? `Refunded: ${taka(mySeat.amount)} ${backTo(mySeat.method)}.`
                : '';
    const tone = mySeat.status === 'paid' ? 'go' : mySeat.status === 'pending' ? 'warn' : 'neutral';
    const label = { paid: 'In', given_up: 'Seat offered', pending: 'Not paid yet', refunding: 'Refund on its way', refunded: 'Refunded', lapsed: 'Lapsed' }[mySeat.status];
    seat = word ? (
      <Card style={{ gap: space.sm }}>
        <View style={styles.between}>
          <Txt v="headline">Your seat</Txt>
          <Pill label={label} tone={tone} />
        </View>
        <Txt v="dim">{word}</Txt>
        {mySeat.rebate ? <Txt v="label" tint={color.go}>{pointsWorth(mySeat.rebate)} came back to you after kick-off.</Txt> : null}
        {myGuests.length ? <Txt v="label">You also paid for {myGuests.map((g) => g.guestName).join(', ')}.</Txt> : null}
      </Card>
    ) : null;
  }

  /* ---------- The one volt action ---------- */

  let footer: ReactNode = null;
  const worry = (
    <Txt v="caption" style={{ flex: 1 }}>
      {moneyWorry(slot, payable?.amount ?? slot.share, payable?.method, now)}
    </Txt>
  );
  if (payable && live && !started) {
    footer = (
      <>
        {worry}
        <Button icon="lock-outline" label={`Pay ${taka(payable.amount)}`} onPress={() => setPaying(payable.id)} />
      </>
    );
  } else if (payable && slot.status === 'pending' && mine) {
    footer = (
      <>
        {worry}
        <Button icon="lock-outline" label={`Pay ${taka(payable.amount)} to hold it`} onPress={() => setPaying(payable.id)} />
      </>
    );
  } else if (mine || inIt) {
    footer = live && !started && seats > 0 ? <Button icon="share-variant" label="Share link" style={{ flex: 1 }} onPress={share} /> : null;
  } else if (myAsk?.status === 'pending') {
    footer = (
      <>
        <View style={{ flex: 1 }}>
          <Txt v="headline">Waiting for {firstName(players[slot.bookerId]?.name) || 'the booker'}</Txt>
          <Txt v="caption">{timeLeft(myAsk.expiresAt - now)} left, then it ends by itself</Txt>
        </View>
        <Button
          kind="secondary"
          label="Withdraw"
          onPress={() => {
            withdraw(myAsk.id);
            toast('Ask withdrawn');
          }}
        />
      </>
    );
  } else if (live && !started && seats > 0) {
    footer = (
      <>
        {worry}
        <Button
          label="Ask to join"
          onPress={() => {
            const r = requestSeat(slot.id);
            if (!r.ok) return toast(r.error);
            tap('success');
            toast(`Asked ${firstName(players[slot.bookerId]?.name) || 'the booker'}. You’ll hear back soon`);
          }}
        />
      </>
    );
  }

  /* ---------- Who's in ---------- */

  const seated = all.filter(holdsSeat).sort((a, b) => (a.paidAt ?? 0) - (b.paidAt ?? 0));
  const invitable = Object.values(players)
    .filter((p) => p.id !== ME_ID && !all.some((x) => x.playerId === p.id && (holdsSeat(x) || x.status === 'pending')))
    .map((p) => ({ p, m: distanceM(playerSpot(p), turf.coords) }))
    .sort((a, b) => (slot.wants.includes(b.p.position) ? 1 : 0) - (slot.wants.includes(a.p.position) ? 1 : 0) || a.m - b.m)
    .slice(0, 6);
  const invited = new Set(Object.values(requests).filter((r) => r.slotId === slot.id && r.kind === 'invite' && r.status === 'approved').map((r) => r.playerId));

  return (
    <Screen back title={`${hourWord(slot.hour)} at ${turf.name}`} subtitle={`${dateLabel(kick)}. ${placeLine(turf.area, m)}`} footer={footer}>
      <Card style={{ gap: space.md }}>
        <View style={styles.between}>
          <Txt v="headline">{slot.status === 'confirmed' ? 'Paid in full' : `${taka(slot.share)} each`}</Txt>
          <Pill label={slotStatusWord[slot.status]} tone={slot.status === 'confirmed' ? 'go' : slot.status === 'released' ? 'neutral' : 'accent'} icon={slot.status === 'confirmed' ? 'check' : undefined} />
        </View>
        <SeatDots paid={paid} min={slot.minPlayers} max={slot.maxPlayers} />
        <MoneyBar collected={money} price={slot.price} />
        {slot.status === 'held' && slot.payBy ? <Countdown until={slot.payBy} suffix="left to fill it" /> : null}
        {slot.status === 'pending' && mine ? <Countdown until={slot.createdAt + HOLD_WINDOW_MS} suffix="to pay your share and hold it" tone="warn" /> : null}
        <Txt v="dim">{line}</Txt>
      </Card>

      {seat}

      {mine && live && !started ? (
        <List>
          <ListRow
            title={waiting.length ? `Requests (${waiting.length})` : 'Requests'}
            subtitle={waiting.length ? 'One card each. Approve or decline in a swipe' : 'Nobody waiting right now'}
            right={waiting.length ? <Pill label={`${waiting.length} waiting`} tone="accent" /> : undefined}
            onPress={() => router.push({ pathname: '/lobby/[id]/requests', params: { id: slot.id } })}
          />
          <ListRow
            title="Max players"
            subtitle={`${slot.minPlayers} to play, up to ${slot.minPlayers + MAX_EXTRA} with subs. Extra players mean points back for everyone`}
            right={
              <View style={styles.stepper}>
                <IconButton icon="minus" label="Fewer players" filled onPress={() => setMax(slot.id, slot.maxPlayers - 1)} />
                <Txt v="numeral" style={{ minWidth: 28, textAlign: 'center' }} accessibilityLiveRegion="polite" accessibilityLabel={`Up to ${slot.maxPlayers} players`}>
                  {slot.maxPlayers}
                </Txt>
                <IconButton icon="plus" label="More players" filled onPress={() => setMax(slot.id, slot.maxPlayers + 1)} />
              </View>
            }
            chevron={false}
          />
          <ListRow title="Invite players nearby" subtitle="An invite is already approved: they just pay" onPress={() => setOpen('invite')} />
          <ListRow title="Pay for a friend" subtitle="A seat in your name for someone not on LineUp" onPress={() => setOpen('friend')} />
        </List>
      ) : null}

      {!mine && inIt && live && !started ? (
        <List>
          {seats > 0 ? <ListRow title="Pay for a friend" subtitle="A seat in your name for someone not on LineUp" onPress={() => setOpen('friend')} /> : null}
          {slot.status === 'held' ? (
            <ListRow title="Leave" subtitle={`Before it’s confirmed you get your ${taka(slot.share)} back ${backTo(mySeat?.method)}`} onPress={() => setOpen('leave')} />
          ) : mySeat?.status === 'paid' ? (
            <ListRow title="Give up my seat" subtitle="It’s confirmed, so your share comes back only if someone takes your seat" onPress={() => setOpen('giveup')} />
          ) : null}
        </List>
      ) : null}

      <Section title={`Who’s in (${paid})`}>
        {slot.known ? (
          <View style={styles.people}>
            {seated.map((x) => {
              const p = players[x.playerId];
              const name = x.guestName ? `${x.guestName} (guest)` : x.playerId === ME_ID ? 'You' : firstName(p?.name) || 'Player';
              return (
                <View key={x.id} style={styles.person} accessible accessibilityLabel={`${name}${x.playerId === slot.bookerId && !x.guestName ? ', booked it' : ''}${x.status === 'given_up' ? ', seat offered to someone else' : ''}`}>
                  <Avatar name={x.guestName ?? p?.name ?? 'Player'} sizePx={44} ring={x.playerId === slot.bookerId && !x.guestName ? color.accent : undefined} />
                  <Txt v="caption" numberOfLines={1} style={{ maxWidth: 64, textAlign: 'center' }}>
                    {name}
                  </Txt>
                </View>
              );
            })}
          </View>
        ) : (
          <Txt v="dim">
            {paid} paid so far. You’ll see who once you’re in.
          </Txt>
        )}
      </Section>

      <List>
        <ListRow title="Format" right={<Txt v="label">{slot.format}</Txt>} chevron={false} />
        <ListRow title="Level" right={<Txt v="label">{slot.level}</Txt>} chevron={false} />
        {wantsLabel(slot.wants) ? <ListRow title="Looking for" right={<Txt v="label">{wantsLabel(slot.wants)!.replace('Needs ', '')}</Txt>} chevron={false} /> : null}
        <ListRow title="Slot price" subtitle="LineUp holds the money and pays the turf once it’s full" right={<Txt v="label">{taka(slot.price)}</Txt>} chevron={false} />
        <ListRow
          title={`Booked by ${mine ? 'you' : (players[slot.bookerId]?.name ?? 'a player')}`}
          subtitle={slot.note || undefined}
          onPress={mine ? undefined : () => router.push({ pathname: '/player/[id]', params: { id: slot.bookerId } })}
        />
      </List>

      {mine && (slot.status === 'pending' || slot.status === 'held') ? <Button kind="ghost" label="Cancel this slot" onPress={() => setOpen('cancel')} /> : null}

      <PayShareSheet shareId={paying} onClose={() => setPaying(null)} />

      <Sheet open={open === 'friend'} title="Pay for a friend" onClose={() => setOpen(null)}>
        <View style={styles.sheet}>
          <Txt v="dim">
            An extra seat in your name for a friend who isn’t on LineUp. It’s {taka(slot.share)}, the same as everyone, and it helps close the last gap.
          </Txt>
          <Field label="Their name" value={guest} onChangeText={setGuest} placeholder="So the booker knows who’s coming" maxLength={40} autoCapitalize="words" />
          <Button
            label={`Pay ${taka(slot.share)} for them`}
            disabled={!guest.trim()}
            onPress={() => {
              const r = payForFriend(slot.id, guest);
              if (!r.ok) return toast(r.error);
              setOpen(null);
              setGuest('');
              setPaying(r.shareId);
            }}
          />
        </View>
      </Sheet>

      <Sheet open={open === 'invite'} title="Invite players nearby" onClose={() => setOpen(null)}>
        <View style={styles.sheet}>
          <Txt v="label">{slot.wants.length ? `The position you need comes first, then whoever is closest to ${turf.name}.` : `Closest to ${turf.name} first.`} They get 30 minutes to pay.</Txt>
          <List inset={space.lg + 44 + space.md}>
            {invitable.map(({ p, m: pm }) => (
              <PlayerRow
                key={p.id}
                player={p}
                m={pm}
                reason={slot.wants.includes(p.position) ? 'The position you need' : undefined}
                action={
                  invited.has(p.id) ? (
                    <Pill label="Invited" />
                  ) : (
                    <Button
                      compact
                      kind="secondary"
                      label="Invite"
                      accessibilityHint={`Lets ${firstName(p.name)} pay ${taka(slot.share)} to join`}
                      onPress={() => {
                        const r = invite(slot.id, p.id);
                        toast(r.ok ? `Invited ${firstName(p.name)}. They have 30 minutes to pay` : r.error);
                      }}
                    />
                  )
                }
              />
            ))}
          </List>
        </View>
      </Sheet>

      <Sheet open={open === 'cancel'} title="Cancel this slot?" onClose={() => setOpen(null)}>
        <View style={styles.sheet}>
          <Txt v="dim">
            {paid > 1 ? `${paid} people have paid. ` : ''}Everyone gets their share back the way they paid, and {hourWord(slot.hour)} goes back on sale at {turf.name}.
          </Txt>
          <Button
            kind="danger"
            label="Cancel and refund everyone"
            onPress={() => {
              cancel(slot.id);
              setOpen(null);
              toast('Cancelled. Everyone’s money is on its way back');
            }}
          />
          <Button kind="secondary" label="Keep it" onPress={() => setOpen(null)} />
        </View>
      </Sheet>

      <Sheet open={open === 'leave'} title="Leave this game?" onClose={() => setOpen(null)}>
        <View style={styles.sheet}>
          <Txt v="dim">It isn’t confirmed yet, so you get {taka(myShares.filter(holdsSeat).reduce((n, x) => n + x.amount, 0))} back {backTo(mySeat?.method)}.</Txt>
          <Button
            kind="danger"
            label="Leave and get my money back"
            onPress={() => {
              leave(slot.id);
              setOpen(null);
              toast('You left. Your money is on its way back');
            }}
          />
          <Button kind="secondary" label="Stay in" onPress={() => setOpen(null)} />
        </View>
      </Sheet>

      <Sheet open={open === 'giveup'} title="Give up your seat?" onClose={() => setOpen(null)}>
        <View style={styles.sheet}>
          <Txt v="dim">
            It’s confirmed and paid, so there’s no refund on its own. Your seat goes to the next person {firstName(players[slot.bookerId]?.name) || 'the booker'} approves, and your {taka(slot.share)} comes back {backTo(mySeat?.method)} when they pay.
          </Txt>
          <Button
            kind="danger"
            label="Offer my seat"
            onPress={() => {
              giveUp(slot.id);
              setOpen(null);
              toast('Your seat is up for someone else');
            }}
          />
          <Button kind="secondary" label="Keep my seat" onPress={() => setOpen(null)} />
        </View>
      </Sheet>
    </Screen>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm },
    stepper: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
    people: { flexDirection: 'row', flexWrap: 'wrap', gap: space.md },
    person: { alignItems: 'center', gap: 4, width: 64 },
    sheet: { padding: space.lg, gap: space.md },
  }),
);
