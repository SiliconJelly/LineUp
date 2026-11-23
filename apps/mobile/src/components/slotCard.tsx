import { StyleSheet, View } from 'react-native';

import { serverIdSoon } from '@/backend/sync';
import { wantsLabel } from '@/components/nearby';
import { distanceLabel } from '@/data/game';
import { travel } from '@/data/nearby';
import { dayTime, kickoffLine, moneyWorry, paidSeats, slotKickoff, slotWords } from '@/data/solo';
import type { SharedSlot } from '@/data/types';
import { useNow } from '@/hooks/useNow';
import { useLineUp } from '@/store/useLineUp';
import { themed } from '@/theme/scheme';
import { color, font, radius, space } from '@/theme/tokens';

import { PaySheet } from './pay';
import { SeatDots } from './seats';
import { Avatar, Card, Chip, firstName, Pill, taka, Txt } from './ui';

/** A shared slot as a card: everything you need for one yes or no. */
export function SlotCard({ slot, m, reasons }: { slot: SharedSlot; m?: number; reasons?: string[] }) {
  const turf = useLineUp((s) => s.turfs[slot.turfId]);
  const booker = useLineUp((s) => s.players[slot.bookerId]);
  const shares = useLineUp((s) => s.shares);
  const now = useNow(30_000);
  const paid = paidSeats(slot, shares);
  const need = wantsLabel(slot.wants);
  const kick = slotKickoff(slot);
  return (
    <Card style={styles.card}>
      <View style={styles.head}>
        <View style={{ flex: 1, gap: 2 }}>
          <Txt v="title" numberOfLines={1}>
            {turf?.name ?? 'A turf'}
          </Txt>
          <Txt v="label" numberOfLines={1}>
            {turf?.area}
            {m != null ? `, ${distanceLabel(m)}, ${travel(m)}` : ''}
          </Txt>
        </View>
        <Pill label={slot.status === 'confirmed' ? 'Confirmed' : 'Filling'} tone={slot.status === 'confirmed' ? 'go' : 'accent'} />
      </View>

      <View style={{ gap: 2 }}>
        <Txt v="headline">{dayTime(kick, now).replace(/^./, (c) => c.toUpperCase())}</Txt>
        <Txt v="label">{kickoffLine(slot, now)}</Txt>
      </View>

      <View style={{ gap: space.xs }}>
        <SeatDots paid={paid} min={slot.minPlayers} max={slot.maxPlayers} />
        <Txt v="label">
          {paid} of {slot.minPlayers} paid{paid < slot.minPlayers ? `, ${slot.minPlayers - paid} to go` : slot.maxPlayers > paid ? `, ${slot.maxPlayers - paid} sub ${slot.maxPlayers - paid === 1 ? 'seat' : 'seats'}` : ''}
        </Txt>
      </View>

      <View>
        <Txt style={styles.price}>{taka(slot.share)} to play</Txt>
        <Txt v="caption">less if more join, paid back as points</Txt>
      </View>

      <View style={styles.chips}>
        <Chip label={slot.level} />
        <Chip label={slot.format} />
        {need ? <Chip label={need} icon="account-search-outline" /> : null}
      </View>

      <View style={styles.booker}>
        <Avatar name={booker?.name ?? 'Booker'} sizePx={32} />
        <Txt v="label" style={{ flex: 1 }} numberOfLines={2}>
          {firstName(booker?.name) || 'The booker'} booked it{slot.note ? `: “${slot.note}”` : ''}
        </Txt>
      </View>

      {reasons?.length ? (
        <View style={styles.why} accessible accessibilityLabel={`Suggested because: ${reasons.join(', ')}`}>
          <Txt v="caption" tint={color.accent}>
            Why this one: {reasons.join(' · ')}
          </Txt>
        </View>
      ) : null}
    </Card>
  );
}

/** Pays one share: points, bKash or SSLCommerz, at the server's price. */
export function PayShareSheet({ shareId, onClose }: { shareId: string | null; onClose: () => void }) {
  const share = useLineUp((s) => (shareId ? s.shares[shareId] : undefined));
  const slot = useLineUp((s) => (share ? s.slots[share.slotId] : undefined));
  const turf = useLineUp((s) => (slot ? s.turfs[slot.turfId] : undefined));
  const pay = useLineUp((s) => s.payShare);
  if (!share || !slot || !shareId) return null;
  return (
    <PaySheet
      open
      onClose={onClose}
      amount={share.amount}
      title={`${share.guestName ? `${share.guestName}’s seat` : 'Your share'}: ${slotWords(slot, turf?.name)}`}
      kind="share"
      orderId={shareId}
      order={async () => ({ purpose: 'share', ref: await serverIdSoon(shareId) })}
      note={moneyWorry(slot, share.amount)}
      onPaid={({ method }) => pay(shareId, method)}
    />
  );
}

const styles = themed(() =>
  StyleSheet.create({
    card: { gap: space.md, borderRadius: radius.card },
    head: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm },
    price: { fontFamily: font.display, fontSize: 34, lineHeight: 38, color: color.ink },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
    booker: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
    why: { paddingTop: space.sm, borderTopWidth: 1, borderTopColor: color.line },
  }),
);
