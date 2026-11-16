import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Linking, Platform, StyleSheet, View } from 'react-native';

import { methodIcon } from '@/components/money';
import { Avatar, Button, Card, firstName, List, ListRow, Pill, Screen, Section, Sheet, Stat, taka, tap, Txt } from '@/components/ui';
import { daysLabel, memberStatus, shortDate, statusCopy } from '@/data/business';
import { useNow } from '@/hooks/useNow';
import { useLineUp } from '@/store/useLineUp';
import { color, space } from '@/theme/tokens';
import { themed } from '@/theme/scheme';

export default function MemberDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const m = useLineUp((s) => s.members[id]);
  const plan = useLineUp((s) => (m ? s.plans[m.planId] : undefined));
  const turf = useLineUp((s) => (m ? s.turfs[m.turfId] : undefined));
  const allPayments = useLineUp((s) => s.payments);
  const record = useLineUp((s) => s.recordPayment);
  const toast = useLineUp((s) => s.showToast);
  const now = useNow(60_000);
  const [paying, setPaying] = useState(false);

  if (!m || !plan || !turf) {
    return (
      <Screen back title="Member not found">
        <Txt v="dim">They may have been removed.</Txt>
      </Screen>
    );
  }

  const st = memberStatus(m, now);
  const history = Object.values(allPayments)
    .filter((p) => p.memberId === m.id)
    .sort((a, b) => b.at - a.at);

  const remind = async () => {
    const body = `Hi ${firstName(m.name)}, your ${plan.name} at ${turf.name} ${st === 'overdue' ? 'ran out' : 'runs out'} ${daysLabel(m.paidUntil, now)}. Renew for ${taka(plan.price)} by bKash or at the desk. Thanks!`;
    const to = m.phone.replace(/[^\d+]/g, '');
    try {
      await Linking.openURL(`sms:${to}${Platform.OS === 'ios' ? '&' : '?'}body=${encodeURIComponent(body)}`);
    } catch {
      toast('Couldn’t open Messages on this device');
    }
  };

  return (
    <Screen
      back
      footer={
        <>
          <Button kind="secondary" icon="message-text-outline" label="Remind" style={{ flex: 1 }} onPress={remind} />
          <Button icon="cash-plus" label="Renew" style={{ flex: 1.4 }} onPress={() => setPaying(true)} />
        </>
      }>
      <View style={styles.head}>
        <Avatar name={m.name} sizePx={64} />
        <View style={{ flex: 1, gap: 2 }}>
          <Txt v="title" accessibilityRole="header">
            {m.name}
          </Txt>
          <Txt v="label">{m.phone}</Txt>
        </View>
      </View>

      <Card style={{ gap: space.md }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Txt v="headline">{plan.name}</Txt>
          <Pill label={statusCopy[st].label} tone={statusCopy[st].tone} />
        </View>
        <Txt v="dim">
          {st === 'overdue'
            ? `Ran out ${daysLabel(m.paidUntil, now)}, on ${shortDate(m.paidUntil)}. ${taka(plan.price)} to renew.`
            : `Paid until ${shortDate(m.paidUntil)}, ${daysLabel(m.paidUntil, now)}.`}
        </Txt>
        <View style={{ flexDirection: 'row', borderTopWidth: 1, borderColor: color.line, paddingTop: space.md }}>
          <Stat value={m.gamesThisMonth} label="Games this month" />
          <Stat value={shortDate(m.joinedAt)} label="Member since" />
          <Stat value={taka(history.reduce((t, p) => t + p.amount, 0))} label="Paid in total" />
        </View>
      </Card>

      {m.playerId ? (
        <List>
          <ListRow title="Player profile" subtitle="Stats, form and the games they’ve played" onPress={() => router.push({ pathname: '/player/[id]', params: { id: m.playerId! } })} />
        </List>
      ) : null}

      <Section title="Payments">
        {history.length ? (
          <List>
            {history.map((p) => (
              <ListRow key={p.id} title={taka(p.amount)} subtitle={`${p.purpose}, ${p.method}`} right={<Txt v="label">{shortDate(p.at)}</Txt>} chevron={false} />
            ))}
          </List>
        ) : (
          <Txt v="dim">No payments yet.</Txt>
        )}
      </Section>

      <Sheet open={paying} title={`Renew for ${taka(plan.price)}`} onClose={() => setPaying(false)}>
        <View style={{ padding: space.lg, gap: space.sm }}>
          <Txt v="dim">Adds 30 days from {st === 'overdue' ? 'today' : shortDate(m.paidUntil)}.</Txt>
          {(['Cash', 'bKash', 'Nagad', 'Card'] as const).map((method) => (
            <Button
              key={method}
              kind="secondary"
              icon={methodIcon[method]}
              label={method}
              onPress={() => {
                record(m.id, method);
                tap('success');
                toast(`${firstName(m.name)} paid ${taka(plan.price)}, ${method}`);
                setPaying(false);
              }}
            />
          ))}
        </View>
      </Sheet>
    </Screen>
  );
}

const styles = themed(() => StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: space.lg },
}));
