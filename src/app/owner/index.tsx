import { features } from '@/config/features';
import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { KycBanner, Metric, MoneyCard } from '@/components/earnings';
import { Tile } from '@/components/tile';
import { Button, Icon, IconButton, List, ListRow, LiveTag, Pill, Screen, Section, taka, tap, Txt, hourLabel } from '@/components/ui';
import { nightKey, shiftNight } from '@/data/game';
import type { ShopOrder } from '@/data/types';
import { dayLabel, summarize, weekOf } from '@/data/statements';
import { useNow } from '@/hooks/useNow';
import { useOwner } from '@/hooks/useOwner';
import { useLineUp } from '@/store/useLineUp';
import { themed } from '@/theme/scheme';
import { color, font, radius, space } from '@/theme/tokens';

const night = (h: number) => (h < 6 ? h + 24 : h);

/**
 * The owner's whole week on one screen: what came in, how many matches ran,
 * what's still owed, and tonight. Everything else lives in Statements.
 */
/** Orders that brought money in: not waiting, cancelled, failed or refunded. */
const SOLD: ShopOrder['status'][] = ['paid', 'dispensing', 'dispensed', 'collected', 'returned'];

export default function ThisWeek() {
  const { turf, bookings, payments } = useOwner();
  const referees = useLineUp((s) => s.referees);
  const games = useLineUp((s) => s.games);
  const lobbies = useLineUp((s) => s.lobbies);
  const players = useLineUp((s) => s.players);
  const markPaid = useLineUp((s) => s.markBookingPaid);
  const kyc = useLineUp((s) => (turf ? s.kyc[turf.id] : undefined));
  const orders = useLineUp((s) => s.orders);
  const toast = useLineUp((s) => s.showToast);
  const now = useNow(60_000);
  const [offset, setOffset] = useState(0);
  if (!turf) return null;

  const tonight = nightKey(now);
  const week = weekOf(tonight, offset);
  const s = summarize(bookings, payments, week, referees, tonight);
  const isNow = offset === 0;
  // A week still in progress is compared with the same nights of the week before.
  const prev = summarize(bookings, payments, weekOf(tonight, offset - 1), referees, isNow ? shiftNight(tonight, -7) : tonight);
  const change = prev.income ? Math.round(((s.income - prev.income) / prev.income) * 100) : 0;
  const shop = Object.values(orders)
    .filter((o) => o.turfId === turf.id && SOLD.includes(o.status) && nightKey(o.at) >= week.from && nightKey(o.at) <= week.to)
    .reduce((n, o) => n + o.total, 0);
  const payout = kyc?.payout;
  const schedule = [...turf.slots].sort((a, b) => night(a.hour) - night(b.hour));

  return (
    <Screen>
      <View style={{ marginTop: space.sm }}>
        <Txt v="label">{turf.name}</Txt>
        <View style={styles.weekRow}>
          <Txt v="largeTitle" accessibilityRole="header" style={{ flex: 1 }}>
            {isNow ? 'This week' : week.label}
          </Txt>
          <IconButton icon="chevron-left" label="Previous week" filled onPress={() => setOffset(offset - 1)} />
          <IconButton icon="chevron-right" label="Next week" filled onPress={() => setOffset(Math.min(0, offset + 1))} />
        </View>
        <Txt v="label">{isNow ? `${week.label}, Saturday to Friday` : 'Saturday to Friday'}</Txt>
      </View>

      {kyc ? <KycBanner kyc={kyc} /> : null}

      {/* The number an owner opens the app for */}
      <MoneyCard
        label={isNow ? 'Earned this week' : `Earned, ${week.label}`}
        amount={s.income + shop}
        change={prev.income ? change : null}
        compare={isNow ? 'than this point last week' : 'than the week before'}
        bars={s.days.map((d) => ({ key: d.date, label: d.date === tonight ? 'Today' : dayLabel(d.date).slice(0, 3), value: d.income, now: d.date === tonight, future: d.date > tonight }))}
        footer={
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
            <Icon name="bank-transfer-in" size={18} tint="#FFFFFF" />
            <Txt v="label" tint="#FFFFFF" style={{ flex: 1 }}>
              {payout ? `Paid out on Fridays to ${payout.method} ${payout.account.replace(/\D/g, '').slice(-4).padStart(6, '•')}` : 'Add where to be paid in Turf settings'}
            </Txt>
          </View>
        }
      />

      <View style={{ flexDirection: 'row', gap: space.sm }}>
        <Metric icon="soccer" value={s.matches} label="Matches" tint={color.accent} />
        <Metric icon="clock-alert-outline" value={taka(s.owed)} label="Unpaid" tint={s.owed ? color.live : color.accent} />
        <Metric icon="shopping-outline" value={taka(shop)} label="Rentals, drinks" tint={color.ink} />
      </View>

      <View style={{ flexDirection: 'row', gap: space.md }}>
        <Tile tone="ocean" art="card" size="sm" title="Statements" caption="Every taka, by night" onPress={() => router.push('/owner/statements')} style={{ flex: 1 }} />
        {features.referees ? (
          <Tile tone="teal" art="whistle" size="sm" title="Referees" caption={`${taka(s.refFees)} in fees`} onPress={() => router.push('/owner/account')} style={{ flex: 1 }} />
        ) : (
          <Tile tone="teal" art="store" size="sm" title="Your turf" caption="Prices, slots, machines" onPress={() => router.push('/owner/account')} style={{ flex: 1 }} />
        )}
      </View>

      {s.unpaid.length ? (
        <Section title="Still unpaid">
          <List>
            {s.unpaid.slice(0, 5).map((b) => (
              <ListRow
                key={b.id}
                title={b.label}
                subtitle={`${b.date === tonight ? 'Tonight' : dayLabel(b.date)}, ${hourLabel(b.hour)}`}
                right={
                  <Button
                    compact
                    kind="secondary"
                    label={`${taka(b.price)} paid`}
                    accessibilityHint="Marks the slot paid in cash"
                    onPress={() => {
                      markPaid(b.id, 'Cash');
                      tap('success');
                      toast(`${b.label} paid ${taka(b.price)} in cash`);
                    }}
                  />
                }
                chevron={false}
              />
            ))}
          </List>
          {s.unpaid.length > 5 ? <Txt v="caption">{s.unpaid.length - 5} more in Statements.</Txt> : null}
        </Section>
      ) : null}

      {isNow ? (
        <Section title="Tonight">
          <List>
            {schedule.map((sl) => {
              const b = bookings.find((x) => x.date === tonight && x.hour === sl.hour);
              const filling = !b ? lobbies.find((l) => l.turfId === turf.id && l.hour === sl.hour && l.status !== 'booked') : undefined;
              if (!b) {
                return (
                  <ListRow
                    key={sl.hour}
                    left={<Txt v="headline" style={styles.time} tint={color.inkFaint}>{hourLabel(sl.hour)}</Txt>}
                    title={<Txt v="headline" tint={filling ? color.ink : color.inkFaint}>{filling ? `${players[filling.hostId]?.name.split(' ')[0]}’s open game` : 'Open'}</Txt>}
                    subtitle={filling ? 'Filling in the app, books itself when full' : 'Not booked yet'}
                    right={filling ? <Pill label="Filling" tone="accent" /> : undefined}
                    chevron={false}
                  />
                );
              }
              const live = b.gameIds.map((id) => games[id]).find((g) => g && g.status !== 'finished');
              const ref = b.refereeId ? referees[b.refereeId] : undefined;
              return (
                <ListRow
                  key={sl.hour}
                  left={<Txt v="headline" style={styles.time}>{hourLabel(sl.hour)}</Txt>}
                  title={b.label}
                  subtitle={features.referees ? (ref ? `Referee ${ref.name.split(' ')[0]}` : 'No referee yet') : undefined}
                  right={live ? <LiveTag /> : <Pill label={b.paid ? 'Paid' : 'Unpaid'} tone={b.paid ? 'go' : 'warn'} />}
                  label={`${hourLabel(sl.hour)}, ${b.label}. ${b.paid ? 'Paid' : 'Unpaid'}. ${features.referees ? (ref ? `Referee ${ref.name}. ` : 'No referee. ') : ''}Opens the booking`}
                  onPress={() => router.push({ pathname: '/booking/[id]', params: { id: b.id } })}
                />
              );
            })}
          </List>
          <Txt v="caption">{features.referees ? 'Tap a booking to take payment, assign a referee or check players in.' : 'Tap a booking to take payment or check players in.'}</Txt>
        </Section>
      ) : null}
    </Screen>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    weekRow: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
    hero: { gap: 2 },
    income: { fontFamily: font.display, fontSize: 64, lineHeight: 68, color: color.ink, fontVariant: ['tabular-nums'] },
    day: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 28 },
    track: { flex: 1, height: 10, borderRadius: 5, backgroundColor: color.surfaceAlt, overflow: 'hidden' },
    bar: { height: 10, borderRadius: 5, backgroundColor: color.go },
    time: { width: 52, fontFamily: font.display, fontSize: 20 },
    card: { borderRadius: radius.card },
  }),
);
