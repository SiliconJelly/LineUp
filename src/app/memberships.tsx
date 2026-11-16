import { backendEnabled, rpc } from '@/backend/client';
import { serverId } from '@/backend/sync';
import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { MembershipCard } from '@/components/actions';
import { asPayMethod } from '@/components/money';
import { placeLine } from '@/components/nearby';
import { PaySheet } from '@/components/pay';
import { Button, Card, Icon, Screen, Section, taka, Txt } from '@/components/ui';
import { shortDate } from '@/data/business';
import { metres } from '@/data/nearby';
import type { Plan } from '@/data/types';
import { useHere } from '@/hooks/useHere';
import { useNow } from '@/hooks/useNow';
import { ME_ID, useLineUp } from '@/store/useLineUp';
import { color, radius, space } from '@/theme/tokens';
import { themed } from '@/theme/scheme';

/** Turf memberships near you: join or renew in two taps. */
export default function Memberships() {
  const here = useHere();
  const now = useNow(60_000);
  const turfs = useLineUp((s) => s.turfs);
  const plans = useLineUp((s) => s.plans);
  const members = useLineUp((s) => s.members);
  const me = useLineUp((s) => s.players[ME_ID]);
  const session = useLineUp((s) => s.session);
  const register = useLineUp((s) => s.registerMember);
  const renew = useLineUp((s) => s.recordPayment);
  const toast = useLineUp((s) => s.showToast);
  const [buying, setBuying] = useState<Plan | null>(null);

  const mine = Object.values(members).filter((m) => m.playerId === ME_ID);
  const list = Object.values(turfs)
    .map((t) => ({ t, m: metres(here.coords, t.coords), plans: Object.values(plans).filter((p) => p.turfId === t.id) }))
    .sort((a, b) => a.m - b.m);
  const existing = buying ? mine.find((m) => m.turfId === buying.turfId) : undefined;

  return (
    <Screen back title="Memberships" subtitle="Members get 10% off bookings and first pick of weekend slots.">
      {mine.length ? (
        <Section title="Yours">
          <View style={{ gap: space.md, alignItems: 'center' }}>
            {mine.map((m) => (
              <MembershipCard key={m.id} member={m} turf={turfs[m.turfId]} plan={plans[m.planId]} now={now} width={320} onPress={() => router.push({ pathname: '/pass', params: { member: m.id } })} />
            ))}
          </View>
        </Section>
      ) : null}

      <Section title="Turfs near you">
        {list.map(({ t, m, plans: ps }) => {
          const member = mine.find((x) => x.turfId === t.id);
          return (
            <Card key={t.id} style={{ gap: space.md }}>
              <View>
                <Txt v="headline">{t.name}</Txt>
                <Txt v="label">{placeLine(t.area, m)}</Txt>
                {member ? (
                  <Txt v="label" tint={color.go}>
                    You’re a member until {shortDate(member.paidUntil)}
                  </Txt>
                ) : null}
              </View>
              {ps.map((p) => (
                <View key={p.id} style={styles.plan}>
                  <View style={styles.planIcon}>
                    <Icon name={p.kind === 'monthly' ? 'calendar-sync-outline' : 'ticket-confirmation-outline'} tint={color.accent} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Txt v="headline">{p.name}</Txt>
                    <Txt v="caption">{p.blurb}</Txt>
                  </View>
                  <Button compact kind={member?.planId === p.id ? 'secondary' : 'primary'} label={`${member?.planId === p.id ? 'Renew' : 'Join'} ${taka(p.price)}`} onPress={() => setBuying(p)} />
                </View>
              ))}
            </Card>
          );
        })}
      </Section>

      {buying ? (
        <PaySheet
          open
          onClose={() => setBuying(null)}
          amount={buying.price}
          title={`${turfs[buying.turfId].name}, ${buying.name.toLowerCase()}`}
          kind="membership"
          orderId={`member-${buying.id}`}
          order={async () => ({
            purpose: 'membership',
            // Renewing pays for your membership; joining (or switching plan) makes it first.
            ref: existing && existing.planId === buying.id ? serverId(existing.id) : await rpc<string>('join_turf', { plan: buying.id, name: me.name }),
          })}
          onPaid={({ method }) => {
            if (!backendEnabled) {
              if (existing && existing.planId === buying.id) renew(existing.id, asPayMethod(method));
              else register({ turfId: buying.turfId, planId: buying.id, name: me.name, phone: session?.phone ?? '', method: asPayMethod(method), playerId: ME_ID });
            }
            toast(`You’re a member at ${turfs[buying.turfId].name}`);
          }}
        />
      ) : null}
    </Screen>
  );
}

const styles = themed(() => StyleSheet.create({
  plan: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingTop: space.md, borderTopWidth: 1, borderColor: color.line },
  planIcon: { width: 40, height: 40, borderRadius: radius.md, backgroundColor: color.accentSoft, alignItems: 'center', justifyContent: 'center' },
}));
