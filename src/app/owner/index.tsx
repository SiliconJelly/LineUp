import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { shareJoinLink } from '@/components/share';
import { Button, Card, firstName, greeting, hourLabel, Icon, List, ListRow, LiveTag, Pill, Screen, Section, StatTile, taka, Txt } from '@/components/ui';
import { collectedThisMonth, joinUrl, memberStatus, owed } from '@/data/business';
import { score, SIDE_NAME } from '@/data/game';
import { filled, slotOver, spotsLeft } from '@/data/nearby';
import { useNow } from '@/hooks/useNow';
import { useOwner } from '@/hooks/useOwner';
import { useTurfy } from '@/store/useTurfy';
import { color, radius, space } from '@/theme/tokens';

const night = (h: number) => (h < 6 ? h + 24 : h);

export default function Today() {
  const session = useTurfy((s) => s.session);
  const games = useTurfy((s) => s.games);
  const lobbies = useTurfy((s) => s.lobbies);
  const players = useTurfy((s) => s.players);
  const toast = useTurfy((s) => s.showToast);
  const { turf, members, payments, bookings, planById, turfId } = useOwner();
  const now = useNow(60_000);
  if (!turf) return null;

  const booked = turf.slots.filter((s) => s.status !== 'open').length;
  const active = members.filter((m) => memberStatus(m, now) !== 'overdue').length;
  const due = members.filter((m) => memberStatus(m, now) === 'due').length;
  const overdue = members.filter((m) => memberStatus(m, now) === 'overdue');
  const owedTotal = members.reduce((t, m) => t + owed(m, planById[m.planId], now), 0);
  const slots = [...turf.slots].sort((a, b) => night(a.hour) - night(b.hour));

  return (
    <Screen>
      <View>
        <Txt v="label">
          {greeting(new Date(now))}, {firstName(session?.name)}
        </Txt>
        <Txt v="largeTitle" accessibilityRole="header">
          {turf.name}
        </Txt>
      </View>

      {/* The four numbers an owner checks first */}
      <View style={{ gap: space.md }}>
        <View style={styles.row}>
          <StatTile icon="calendar-check-outline" value={`${booked}/${turf.slots.length}`} label="Booked tonight" hint={`${Math.round((booked / turf.slots.length) * 100)}% full`} />
          <StatTile icon="cash-plus" value={taka(collectedThisMonth(payments, now))} label="This month" hint={`${payments.length} payments`} tone="accent" />
        </View>
        <View style={styles.row}>
          <StatTile icon="account-group-outline" value={`${active}/${members.length}`} label="Members paid up" hint={`${due} due this week`} />
          <StatTile icon="alert-circle-outline" value={taka(owedTotal)} label="Owed" hint={`${overdue.length} overdue`} tone={owedTotal ? 'warn' : undefined} />
        </View>
      </View>

      <Section title="Tonight">
        <List>
          {slots.map((sl) => {
            const b = bookings.find((x) => x.hour === sl.hour);
            const live = b?.gameIds.map((g) => games[g]).find((g) => g && g.status !== 'finished');
            // Players filling an open game in the app. It becomes a booking when it's full.
            const filling = !b ? lobbies.find((l) => l.turfId === turf.id && l.hour === sl.hour && l.status !== 'booked' && !slotOver(l.hour, now)) : undefined;
            if (filling) {
              return (
                <ListRow
                  key={sl.hour}
                  left={<Txt v="headline" style={styles.time}>{hourLabel(sl.hour)}</Txt>}
                  title={`${firstName(players[filling.hostId]?.name)}’s open game`}
                  subtitle={spotsLeft(filling) ? `${filled(filling)} of ${filling.size} players so far. Books itself when full` : `All ${filling.size} players in. Booking it now`}
                  right={<Pill label={spotsLeft(filling) ? 'Filling' : 'Full'} tone={spotsLeft(filling) ? 'accent' : 'go'} />}
                  chevron={false}
                  label={`${hourLabel(sl.hour)}, open game filling in the app, ${filled(filling)} of ${filling.size} players`}
                />
              );
            }
            if (!b) {
              return (
                <ListRow
                  key={sl.hour}
                  left={<Txt v="headline" tint={color.inkFaint} style={styles.time}>{hourLabel(sl.hour)}</Txt>}
                  title={<Txt v="headline" tint={color.inkFaint}>Open</Txt>}
                  subtitle="Not booked yet"
                  chevron={false}
                />
              );
            }
            const sc = live ? score(live) : undefined;
            return (
              <ListRow
                key={sl.hour}
                left={<Txt v="headline" style={styles.time}>{hourLabel(sl.hour)}</Txt>}
                title={b.label}
                subtitle={live && sc ? `${SIDE_NAME.A} ${sc.A}–${sc.B} ${SIDE_NAME.B}` : `${b.rosterIds.length} players, ${b.checkedInIds.length} here`}
                right={live ? <LiveTag /> : <Pill label={b.paid ? 'Paid' : 'Unpaid'} tone={b.paid ? 'accent' : 'warn'} />}
                label={`${hourLabel(sl.hour)}, ${b.label}. ${b.paid ? 'Paid' : 'Unpaid'}. Open to check players in or referee.`}
                onPress={() => router.push(live ? { pathname: '/game/[id]', params: { id: live.id } } : { pathname: '/booking/[id]', params: { id: b.id } })}
              />
            );
          })}
        </List>
        <Txt v="caption">Tap a booking to check players in, take payment or referee the game.</Txt>
      </Section>

      <Card style={{ gap: space.md }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
          <View style={styles.linkIcon}>
            <Icon name="link-variant" tint={color.accent} />
          </View>
          <View style={{ flex: 1 }}>
            <Txt v="headline">Your sign-up page</Txt>
            <Txt v="label" numberOfLines={1}>
              {joinUrl(turfId)}
            </Txt>
          </View>
        </View>
        <Txt v="dim">Players pick a plan and pay by bKash, Nagad or card. New members show up here straight away.</Txt>
        <View style={styles.row}>
          <Button compact kind="secondary" icon="share-variant-outline" label="Share" style={{ flex: 1 }} onPress={() => shareJoinLink(turfId, turf.name, toast)} />
          <Button compact kind="secondary" icon="open-in-new" label="Preview" style={{ flex: 1 }} onPress={() => router.push({ pathname: '/join/[turfId]', params: { turfId } })} />
        </View>
      </Card>

      <Section title="Latest payments" action={{ label: 'See all', onPress: () => router.push('/owner/payments') }}>
        <List>
          {payments.slice(0, 3).map((p) => (
            <ListRow
              key={p.id}
              title={p.payer}
              subtitle={`${p.purpose}, ${p.method}`}
              right={<Txt v="headline">{taka(p.amount)}</Txt>}
              chevron={false}
            />
          ))}
        </List>
      </Section>
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: space.md },
  time: { width: 48 },
  linkIcon: { width: 44, height: 44, borderRadius: radius.md, backgroundColor: color.accentSoft, alignItems: 'center', justifyContent: 'center' },
});
