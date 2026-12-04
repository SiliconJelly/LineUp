import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { PayShareSheet } from '@/components/slotCard';
import { Button, Card, Empty, List, ListRow, Pill, Screen, Section, taka, Txt } from '@/components/ui';
import { autoJoinWords, backTo, holdsSeat, moneyWorry, slotKickoff, slotWords, timeLeft } from '@/data/solo';
import type { Refund, SeatRequest, Share } from '@/data/types';
import { useNow } from '@/hooks/useNow';
import { ME_ID, useLineUp } from '@/store/useLineUp';
import { space } from '@/theme/tokens';

const ENDED: Record<SeatRequest['status'], string> = {
  pending: 'Waiting',
  approved: 'Approved',
  declined: 'Filled up',
  filled: 'Filled up',
  expired: 'Expired',
  withdrawn: 'Withdrawn',
};

/** Your asks, the seats you've been given and have to pay for, and money coming back. */
export default function Requests() {
  const slots = useLineUp((s) => s.slots);
  const shares = useLineUp((s) => s.shares);
  const requests = useLineUp((s) => s.seatRequests);
  const refunds = useLineUp((s) => s.refunds);
  const turfs = useLineUp((s) => s.turfs);
  const withdraw = useLineUp((s) => s.withdrawSeatRequest);
  const autoJoins = useLineUp((s) => s.autoJoins);
  const cancelAutoJoin = useLineUp((s) => s.cancelAutoJoin);
  const toast = useLineUp((s) => s.showToast);
  const now = useNow(1000);
  const [paying, setPaying] = useState<string | null>(null);

  const where = (slotId: string) => {
    const slot = slots[slotId];
    return slot ? slotWords(slot, turfs[slot.turfId]?.name) : 'A shared slot';
  };
  const open = (slotId: string) => slots[slotId] && router.push({ pathname: '/lobby/[id]', params: { id: slotId } });

  const mine = Object.values(shares).filter((s) => s.playerId === ME_ID);
  const toPay = mine.filter((s) => s.status === 'pending' && s.payUntil > now && slots[s.slotId]?.status !== 'released').sort((a, b) => a.payUntil - b.payUntil);
  const waiting = Object.values(requests)
    .filter((r) => r.playerId === ME_ID && r.kind === 'ask' && r.status === 'pending')
    .sort((a, b) => a.expiresAt - b.expiresAt);
  const playing = mine.filter((s) => holdsSeat(s) && !s.guestName && slots[s.slotId] && slots[s.slotId].status !== 'released' && slotKickoff(slots[s.slotId]) + 3600_000 > now);
  const back: { share?: Share; refund?: Refund }[] = [
    ...Object.values(refunds).map((r) => ({ refund: r, share: r.shareId ? shares[r.shareId] : undefined })),
    ...mine.filter((s) => (s.status === 'refunded' || s.status === 'refunding') && !Object.values(refunds).some((r) => r.shareId === s.id)).map((s) => ({ share: s, refund: undefined })),
  ].sort((a, b) => (b.refund?.createdAt ?? 0) - (a.refund?.createdAt ?? 0));
  const ended = Object.values(requests)
    .filter((r) => r.playerId === ME_ID && r.kind === 'ask' && r.status !== 'pending' && r.status !== 'approved' && (r.decidedAt ?? r.expiresAt) > now - 3 * 86400_000)
    .sort((a, b) => (b.decidedAt ?? b.expiresAt) - (a.decidedAt ?? a.expiresAt));

  const looking = Object.values(autoJoins).filter((a) => a.status === 'waiting').sort((a, b) => a.createdAt - b.createdAt);

  const nothing = !looking.length && !toPay.length && !waiting.length && !playing.length && !back.length && !ended.length;

  return (
    <Screen back title="My requests" subtitle="Asks wait up to 2 hours. Once you’re approved, you have 30 minutes to pay.">
      {nothing ? (
        <Empty
          icon="inbox-outline"
          title="Nothing waiting"
          body="Ask to join a game and it shows here, with how long it has left."
          action={<Button label="Play now" onPress={() => router.push('/solo')} />}
        />
      ) : null}

      {toPay.length ? (
        <Section title="Approved: pay to keep your seat">
          {toPay.map((s, i) => {
            const slot = slots[s.slotId];
            return (
              <Card key={s.id} style={{ gap: space.sm }} onPress={() => open(s.slotId)} label={`${where(s.slotId)}. Pay ${taka(s.amount)} in ${timeLeft(s.payUntil - now)}`}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
                  <Txt v="headline" style={{ flex: 1 }}>
                    {s.guestName ? `${s.guestName}’s seat, ` : ''}
                    {where(s.slotId)}
                  </Txt>
                  <Pill label="Approved" tone="go" />
                </View>
                <Txt v="numeral" accessibilityLiveRegion="none">
                  Pay {taka(s.amount)} in {timeLeft(s.payUntil - now)}
                </Txt>
                {slot ? <Txt v="caption">{moneyWorry(slot, s.amount, undefined, now)}</Txt> : null}
                <Button kind={i === 0 ? 'primary' : 'secondary'} icon="lock-outline" label={`Pay ${taka(s.amount)}`} onPress={() => setPaying(s.id)} />
              </Card>
            );
          })}
        </Section>
      ) : null}

      {waiting.length ? (
        <Section title="Waiting for an answer">
          <List>
            {waiting.map((r) => (
              <ListRow
                key={r.id}
                title={where(r.slotId)}
                subtitle={`Waiting · ${timeLeft(r.expiresAt - now)} left`}
                right={
                  <Button
                    compact
                    kind="secondary"
                    label="Withdraw"
                    onPress={() => {
                      withdraw(r.id);
                      toast('Ask withdrawn');
                    }}
                  />
                }
                chevron={false}
              />
            ))}
          </List>
        </Section>
      ) : null}

      {looking.length ? (
        <Section title="Looking for a game">
          <List>
            {looking.map((a) => (
              <ListRow
                key={a.id}
                title={autoJoinWords(a)}
                subtitle="We’ll ask to join as soon as a game has room"
                right={
                  <Button
                    compact
                    kind="secondary"
                    label="Stop"
                    onPress={() => {
                      cancelAutoJoin(a.id);
                      toast('Stopped looking');
                    }}
                  />
                }
                chevron={false}
              />
            ))}
          </List>
        </Section>
      ) : null}

      {playing.length ? (
        <Section title="You’re in">
          <List>
            {playing.map((s) => (
              <ListRow
                key={s.id}
                title={where(s.slotId)}
                subtitle={slots[s.slotId].status === 'confirmed' ? 'Confirmed and paid in full' : 'Paid. Waiting for it to fill'}
                right={<Pill label={slots[s.slotId].status === 'confirmed' ? 'Confirmed' : 'Filling'} tone={slots[s.slotId].status === 'confirmed' ? 'go' : 'accent'} />}
                onPress={() => open(s.slotId)}
              />
            ))}
          </List>
        </Section>
      ) : null}

      {back.length ? (
        <Section title="Money coming back">
          <List>
            {back.map(({ refund, share }) => {
              const amount = refund?.amount ?? share?.amount ?? 0;
              const method = refund?.method ?? share?.method;
              const done = refund ? refund.status === 'done' : share?.status === 'refunded';
              return (
                <ListRow
                  key={refund?.id ?? share!.id}
                  title={done ? `Refunded: ${taka(amount)}` : `Refund on its way: ${taka(amount)} ${backTo(method)}`}
                  subtitle={share ? where(share.slotId) : 'A shared slot'}
                  right={<Pill label={done ? 'Refunded' : refund?.status === 'failed' ? 'LineUp is on it' : 'On its way'} tone={done ? 'go' : 'warn'} />}
                  chevron={false}
                />
              );
            })}
          </List>
        </Section>
      ) : null}

      {ended.length ? (
        <Section title="Earlier">
          <List>
            {ended.map((r) => (
              <ListRow key={r.id} title={where(r.slotId)} subtitle={r.status === 'declined' || r.status === 'filled' ? 'That game filled up. There are more near you' : r.status === 'expired' ? 'No answer in time' : 'You withdrew'} right={<Pill label={ENDED[r.status]} />} chevron={false} />
            ))}
          </List>
          <Button kind="secondary" label="Find more games" onPress={() => router.push('/solo')} />
        </Section>
      ) : null}

      <PayShareSheet shareId={paying} onClose={() => setPaying(null)} />
    </Screen>
  );
}
