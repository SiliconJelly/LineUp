import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { PayoutsSection } from '@/components/holds';
import { shareStatement, statementHtml } from '@/components/statement';
import { Avatar, Button, Card, IconButton, List, ListRow, Pill, Screen, Section, Segmented, Sheet, taka, tap, Txt, hourLabel } from '@/components/ui';
import { nightKey } from '@/data/game';
import { dayLabel, monthOf, summarize, weekOf, type TeamLine } from '@/data/statements';
import { useNow } from '@/hooks/useNow';
import { useOwner } from '@/hooks/useOwner';
import { useLineUp } from '@/store/useLineUp';
import { themed } from '@/theme/scheme';
import { color, font, space } from '@/theme/tokens';

/** Who paid what, by week or month, and a statement to download. */
export default function Statements() {
  const { turf, bookings, payments } = useOwner();
  const referees = useLineUp((s) => s.referees);
  const teams = useLineUp((s) => s.teams);
  const markPaid = useLineUp((s) => s.markBookingPaid);
  const toast = useLineUp((s) => s.showToast);
  const now = useNow(60_000);
  const [span, setSpan] = useState<'week' | 'month'>('week');
  const [offset, setOffset] = useState(0);
  const [team, setTeam] = useState<TeamLine | null>(null);
  const [busy, setBusy] = useState(false);
  if (!turf) return null;

  const tonight = nightKey(now);
  const period = span === 'week' ? weekOf(tonight, offset) : monthOf(tonight, offset);
  const s = summarize(bookings, payments, period, referees, tonight);
  const open = team ? s.byTeam.find((t) => t.key === team.key) : undefined;

  const download = async () => {
    setBusy(true);
    try {
      await shareStatement(statementHtml(turf.name, period, s));
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Couldn’t make the statement');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen
      title="Statements"
      footer={<Button icon="file-download-outline" label={busy ? 'Making the PDF…' : `Download ${period.label}`} disabled={busy} style={{ flex: 1 }} onPress={download} />}>
      <View style={{ gap: space.md, marginTop: -space.sm }}>
        <Segmented
          value={span}
          onChange={(v) => {
            setSpan(v);
            setOffset(0);
          }}
          options={[
            { value: 'week', label: 'Week' },
            { value: 'month', label: 'Month' },
          ]}
        />
        <View style={styles.periodRow}>
          <IconButton icon="chevron-left" label={`Previous ${span}`} filled onPress={() => setOffset(offset - 1)} />
          <Txt v="headline" style={{ flex: 1, textAlign: 'center' }} accessibilityLiveRegion="polite">
            {period.label}
          </Txt>
          <IconButton icon="chevron-right" label={`Next ${span}`} filled onPress={() => setOffset(Math.min(0, offset + 1))} />
        </View>
      </View>

      <Card style={{ gap: space.md }}>
        <View>
          <Txt v="label">Net income</Txt>
          <Txt style={styles.net}>{taka(s.net)}</Txt>
        </View>
        <View style={{ gap: space.sm }}>
          {[
            ['Bookings paid', taka(s.bookingIncome)],
            ['Memberships', taka(s.memberIncome)],
            ['Referee fees', `−${taka(s.refFees)}`],
          ].map(([k, v]) => (
            <View key={k} style={styles.line}>
              <Txt v="label">{k}</Txt>
              <Txt v="label" tint={color.ink} style={{ fontFamily: font.bodySemi }}>
                {v}
              </Txt>
            </View>
          ))}
          <View style={[styles.line, styles.rule]}>
            <Txt v="label">Still unpaid</Txt>
            <Txt v="label" tint={s.owed ? color.warn : color.ink} style={{ fontFamily: font.bodySemi }}>
              {taka(s.owed)}
            </Txt>
          </View>
        </View>
      </Card>

      <Section title={`By team, ${s.matches} matches`}>
        {s.byTeam.length ? (
          <List inset={space.lg + 40 + space.md}>
            {s.byTeam.map((t) => (
              <ListRow
                key={t.key}
                left={<Avatar name={t.label} sizePx={40} kit={t.teamId ? teams[t.teamId]?.kit : undefined} />}
                title={t.label}
                subtitle={`${t.matches} ${t.matches === 1 ? 'match' : 'matches'}, ${taka(t.paid)} paid`}
                right={t.owed ? <Pill label={`${taka(t.owed)} owed`} tone="warn" /> : <Pill label="Settled" tone="go" />}
                label={`${t.label}. ${t.matches} matches, ${taka(t.paid)} paid${t.owed ? `, ${taka(t.owed)} owed` : ''}. Opens their bookings`}
                onPress={() => setTeam(t)}
              />
            ))}
          </List>
        ) : (
          <Txt v="dim">No matches in {period.label}.</Txt>
        )}
      </Section>

      <PayoutsSection turfId={turf.id} />

      <Section title="Memberships" action={{ label: 'Members', onPress: () => router.push('/owner/members') }}>
        <List>
          <ListRow
            title={`${s.memberPayments.length} ${s.memberPayments.length === 1 ? 'payment' : 'payments'}`}
            subtitle="Plans and renewals, by bKash, Nagad, card or cash"
            right={
              <Txt v="headline" style={{ fontFamily: font.display, fontSize: 20 }}>
                {taka(s.memberIncome)}
              </Txt>
            }
            chevron={false}
          />
        </List>
      </Section>

      <Sheet open={!!open} title={open?.label ?? ''} onClose={() => setTeam(null)}>
        <View style={{ padding: space.lg, gap: space.md }}>
          <Txt v="dim">
            {open?.matches} matches in {period.label}. {taka(open?.paid ?? 0)} paid{open?.owed ? `, ${taka(open.owed)} still owed` : ''}.
          </Txt>
          <List>
            {(open?.bookings ?? [])
              .sort((a, b) => (a.date < b.date ? 1 : -1))
              .map((b) => (
                <ListRow
                  key={b.id}
                  title={`${dayLabel(b.date)}, ${hourLabel(b.hour)}`}
                  subtitle={b.refereeId ? `Referee ${referees[b.refereeId]?.name.split(' ')[0] ?? ''}` : 'No referee'}
                  right={
                    b.paid ? (
                      <Pill label={taka(b.price)} tone="go" icon="check" />
                    ) : (
                      <Button
                        compact
                        kind="secondary"
                        label={`${taka(b.price)} paid`}
                        onPress={() => {
                          markPaid(b.id, 'Cash');
                          tap('success');
                          toast(`${b.label} paid ${taka(b.price)} in cash`);
                        }}
                      />
                    )
                  }
                  chevron={false}
                />
              ))}
          </List>
        </View>
      </Sheet>
    </Screen>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    periodRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
    net: { fontFamily: font.display, fontSize: 48, lineHeight: 52, color: color.ink, fontVariant: ['tabular-nums'] },
    line: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
    rule: { borderTopWidth: 1, borderTopColor: color.line, paddingTop: space.sm },
  }),
);
