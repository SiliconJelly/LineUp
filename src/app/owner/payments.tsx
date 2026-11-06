import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { methodIcon } from '@/components/money';
import { Button, Card, hourLabel, Icon, List, ListRow, Screen, Section, Segmented, Sheet, Stat, taka, tap, Txt } from '@/components/ui';
import { collectedThisMonth, shortDate, startOfMonth } from '@/data/business';
import { useNow } from '@/hooks/useNow';
import { useOwner } from '@/hooks/useOwner';
import { useTurfy } from '@/store/useTurfy';
import { color, radius, space } from '@/theme/tokens';

const timeLabel = (t: number, now: number) =>
  now - t < 20 * 60 * 60 * 1000 && new Date(t).getDate() === new Date(now).getDate()
    ? new Date(t).toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true }).replace(' ', '').toLowerCase()
    : shortDate(t);

export default function Payments() {
  const { payments, bookings, turf } = useOwner();
  const markPaid = useTurfy((s) => s.markBookingPaid);
  const toast = useTurfy((s) => s.showToast);
  const now = useNow(60_000);
  const [kind, setKind] = useState<'all' | 'members' | 'bookings'>('all');
  const [paying, setPaying] = useState<string | null>(null);
  if (!turf) return null;

  const month = payments.filter((p) => p.at >= startOfMonth(now));
  const fromMembers = month.filter((p) => p.memberId).reduce((t, p) => t + p.amount, 0);
  const unpaid = bookings.filter((b) => !b.paid);
  const list = payments.filter((p) => kind === 'all' || (kind === 'members' ? !!p.memberId : !p.memberId));
  const monthName = new Date(now).toLocaleDateString('en-GB', { month: 'long' });

  return (
    <Screen title="Payments" subtitle="Everything paid to your turf, newest first">
      <Card style={{ gap: space.lg }}>
        <View>
          <Txt v="label">Collected in {monthName}</Txt>
          <Txt v="score" style={{ fontSize: 48, lineHeight: 52 }}>
            {taka(collectedThisMonth(payments, now))}
          </Txt>
        </View>
        <View style={{ flexDirection: 'row', borderTopWidth: 1, borderColor: color.line, paddingTop: space.md }}>
          <Stat value={taka(fromMembers)} label="Memberships" />
          <Stat value={taka(collectedThisMonth(payments, now) - fromMembers)} label="Bookings" />
          <Stat value={month.length} label="Payments" />
        </View>
      </Card>

      {unpaid.length ? (
        <Section title="Unpaid tonight">
          <List>
            {unpaid.map((b) => (
              <ListRow
                key={b.id}
                left={<Txt v="headline" style={{ width: 48 }}>{hourLabel(b.hour)}</Txt>}
                title={b.label}
                subtitle={`${taka(turf.pricePerHour)} slot fee`}
                chevron={false}
                right={<Button compact kind="secondary" label="Mark paid" onPress={() => setPaying(b.id)} />}
              />
            ))}
          </List>
        </Section>
      ) : null}

      <Section title="History">
        <Segmented
          value={kind}
          onChange={setKind}
          options={[
            { value: 'all', label: 'All' },
            { value: 'members', label: 'Members' },
            { value: 'bookings', label: 'Bookings' },
          ]}
        />
        <List inset={space.lg + 40 + space.md}>
          {list.slice(0, 40).map((p) => (
            <ListRow
              key={p.id}
              left={
                <View style={styles.method}>
                  <Icon name={methodIcon[p.method]} size={20} tint={color.inkDim} />
                </View>
              }
              title={p.payer}
              subtitle={`${p.purpose}, ${p.method}, ${timeLabel(p.at, now)}`}
              right={<Txt v="headline">{taka(p.amount)}</Txt>}
              chevron={false}
            />
          ))}
        </List>
      </Section>

      <Sheet open={paying != null} title="How did they pay?" onClose={() => setPaying(null)}>
        <View style={{ padding: space.lg, gap: space.sm }}>
          {(['Cash', 'bKash', 'Nagad', 'Card'] as const).map((m) => (
            <Button
              key={m}
              kind="secondary"
              icon={methodIcon[m]}
              label={m}
              onPress={() => {
                if (!paying) return;
                markPaid(paying, m);
                tap('success');
                toast(`${bookings.find((b) => b.id === paying)?.label} marked paid, ${m}`);
                setPaying(null);
              }}
            />
          ))}
        </View>
      </Sheet>
    </Screen>
  );
}

const styles = StyleSheet.create({
  method: { width: 40, height: 40, borderRadius: radius.md, backgroundColor: color.surfaceAlt, alignItems: 'center', justifyContent: 'center' },
});
