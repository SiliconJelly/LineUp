import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { collected, dayKeyLabel, dayTime, paidSeats, releaseWords, slotKickoff, slotStatusWord, slotWords } from '@/data/solo';
import type { Payout, SharedSlot } from '@/data/types';
import { useNow } from '@/hooks/useNow';
import { useLineUp } from '@/store/useLineUp';
import { themed } from '@/theme/scheme';
import { color, font, space } from '@/theme/tokens';

import { MoneyBar, SeatDots } from './seats';
import { Button, Chip, List, ListRow, Pill, Section, Sheet, taka, tap, Txt } from './ui';

const REASONS = ['The turf is closed that night', 'Maintenance on the turf', 'Something else'];

/**
 * Slots players are splitting through LineUp at this turf. Holds are
 * automatic: the turf only has to watch them fill. Declining is an
 * exception, tucked inside each hold.
 */
export function HoldsSection({ turfId }: { turfId: string }) {
  const slots = useLineUp((s) => s.slots);
  const shares = useLineUp((s) => s.shares);
  const decline = useLineUp((s) => s.declineHold);
  const toast = useLineUp((s) => s.showToast);
  const now = useNow(30_000);
  const [open, setOpen] = useState<string | null>(null);
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState(REASONS[0]);

  const holds = Object.values(slots)
    .filter((x) => x.turfId === turfId && (x.status === 'held' || x.status === 'confirmed' || (x.status === 'released' && (x.releasedAt ?? 0) > now - 2 * 86400_000)) && slotKickoff(x) + 3600_000 > now)
    .sort((a, b) => slotKickoff(a) - slotKickoff(b));
  const sel = open ? slots[open] : undefined;
  if (!holds.length) return null;

  const line = (x: SharedSlot) => {
    const paid = paidSeats(x, shares);
    if (x.status === 'confirmed') return `Paid in full via LineUp. ${taka(x.price)} to you ${x.settledAt ? 'is on its way' : 'the next working day'}`;
    if (x.status === 'released') return `Released: back on sale. ${releaseWords[x.releaseReason ?? 'deadline']}`;
    return `${paid} of ${x.minPlayers} paid · ${taka(Math.min(collected(x, shares), x.price))} of ${taka(x.price)}${x.payBy ? ` · confirm by ${dayTime(x.payBy, now)}` : ''}`;
  };

  return (
    <Section title="Held via LineUp">
      <List>
        {holds.map((x) => (
          <ListRow
            key={x.id}
            title={slotWords(x)}
            subtitle={line(x)}
            right={<Pill label={x.status === 'held' ? 'Held' : x.status === 'confirmed' ? 'Confirmed' : 'Released'} tone={x.status === 'confirmed' ? 'go' : x.status === 'held' ? 'accent' : 'neutral'} />}
            label={`${slotWords(x)}. ${slotStatusWord[x.status]}. ${line(x)}. Opens the hold`}
            onPress={() => setOpen(x.id)}
          />
        ))}
      </List>
      <Txt v="caption">Players split these through LineUp. You don’t need to accept them, and you never handle their money: LineUp pays you the full price once a slot is confirmed.</Txt>

      <Sheet
        open={!!sel}
        title={sel ? slotWords(sel) : ''}
        onClose={() => {
          setOpen(null);
          setDeclining(false);
        }}>
        {sel ? (
          <View style={styles.sheet}>
            <Pill label={slotStatusWord[sel.status]} tone={sel.status === 'confirmed' ? 'go' : 'accent'} />
            <SeatDots paid={paidSeats(sel, shares)} min={sel.minPlayers} max={sel.maxPlayers} small />
            <MoneyBar collected={collected(sel, shares)} price={sel.price} />
            <Txt v="dim">{line(sel)}.</Txt>
            {sel.status !== 'released' && slotKickoff(sel) > now ? (
              declining ? (
                <View style={{ gap: space.sm }}>
                  <Txt v="headline">Why can’t you host it?</Txt>
                  <View style={styles.wrap} accessibilityRole="radiogroup">
                    {REASONS.map((r) => (
                      <Chip key={r} label={r} active={reason === r} onPress={() => setReason(r)} />
                    ))}
                  </View>
                  <Txt v="label">Everyone who paid gets their money back the way they paid.{sel.status === 'confirmed' ? ' If LineUp already paid you for it, it comes off your next payout.' : ''}</Txt>
                  <Button
                    kind="danger"
                    label="Decline and refund everyone"
                    onPress={() => {
                      decline(sel.id, reason);
                      tap('success');
                      toast('Declined. Everyone’s money is on its way back');
                      setOpen(null);
                      setDeclining(false);
                    }}
                  />
                  <Button kind="secondary" label="Keep it" onPress={() => setDeclining(false)} />
                </View>
              ) : (
                <Button kind="ghost" label="Can’t host it? Decline this hold" onPress={() => setDeclining(true)} />
              )
            ) : null}
          </View>
        ) : null}
      </Sheet>
    </Section>
  );
}

const PAYOUT_WORDS: Record<Payout['status'], { label: string; tone: 'go' | 'accent' | 'warn' | 'neutral' }> = {
  due: { label: 'Due', tone: 'accent' },
  held: { label: 'Held: finish verification', tone: 'warn' },
  sent: { label: 'Sent', tone: 'go' },
  cancelled: { label: 'Cancelled', tone: 'neutral' },
  clawed_back: { label: 'Taken off the next payout', tone: 'warn' },
};

/** What LineUp owes this turf for slots players split, and what it has sent. */
export function PayoutsSection({ turfId }: { turfId: string }) {
  const payouts = useLineUp((s) => s.payouts);
  const slots = useLineUp((s) => s.slots);
  const list = Object.values(payouts)
    .filter((p) => p.turfId === turfId)
    .sort((a, b) => (a.dueOn < b.dueOn ? 1 : -1))
    .slice(0, 12);
  const due = list.filter((p) => p.status === 'due' || p.status === 'held').reduce((n, p) => n + p.amount, 0);
  return (
    <Section title="LineUp payouts">
      {list.length ? (
        <>
          {due ? (
            <Txt v="label">
              {taka(due)} on its way for slots players split through LineUp. Paid the next working day after each one is confirmed.
            </Txt>
          ) : null}
          <List>
            {list.map((p) => {
              const slot = slots[p.slotId];
              const w = PAYOUT_WORDS[p.status];
              return (
                <ListRow
                  key={p.id}
                  title={slot ? slotWords(slot) : 'A split slot'}
                  subtitle={p.status === 'sent' ? `Sent ${p.sentAt ? dayTime(p.sentAt) : dayKeyLabel(p.dueOn)}${p.method ? ` by ${p.method}` : ''}${p.reference ? `, ref ${p.reference}` : ''}` : p.status === 'due' || p.status === 'held' ? `Due ${dayKeyLabel(p.dueOn)}` : `Was due ${dayKeyLabel(p.dueOn)}`}
                  right={
                    <View style={{ alignItems: 'flex-end', gap: 4 }}>
                      <Txt v="headline" style={{ fontFamily: font.display, fontSize: 20 }} tint={p.status === 'cancelled' ? color.inkFaint : color.ink}>
                        {p.status === 'clawed_back' ? '−' : ''}
                        {taka(p.amount)}
                      </Txt>
                      <Pill label={w.label} tone={w.tone} />
                    </View>
                  }
                  chevron={false}
                />
              );
            })}
          </List>
        </>
      ) : (
        <Txt v="dim">When players split a slot here through LineUp, what LineUp owes you shows up here.</Txt>
      )}
    </Section>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    sheet: { padding: space.lg, gap: space.md },
    wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  }),
);
