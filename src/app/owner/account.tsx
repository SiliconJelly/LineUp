import { router } from 'expo-router';
import { useState } from 'react';
import { Share, StyleSheet, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';

import { Art } from '@/components/art';
import { KycBanner } from '@/components/earnings';
import { LegalLinks } from '@/components/legal';
import { AppearancePicker } from '@/components/settings';
import { shareJoinLink } from '@/components/share';
import { Avatar, Button, Card, Chip, Field, Icon, IconButton, List, ListRow, Pill, Screen, Section, Sheet, taka, tap, Txt } from '@/components/ui';
import { joinUrl, memberStatus } from '@/data/business';
import type { Referee, ShopOrder } from '@/data/types';
import { useNow } from '@/hooks/useNow';
import { useOwner } from '@/hooks/useOwner';
import { turfQr } from '@/payments/banglaqr';
import { useTurfy } from '@/store/useTurfy';
import { themed } from '@/theme/scheme';
import { color, font, radius, space } from '@/theme/tokens';

/** − ৳3,200 + in steps of ৳100. */
function Price({ value, label, onChange }: { value: number; label: string; onChange: (v: number) => void }) {
  return (
    <View style={styles.stepper}>
      <IconButton icon="minus" label={`Lower ${label}`} filled onPress={() => onChange(Math.max(100, value - 100))} />
      <Txt accessibilityLiveRegion="polite" style={styles.price}>
        {taka(value)}
      </Txt>
      <IconButton icon="plus" label={`Raise ${label}`} filled onPress={() => onChange(value + 100)} />
    </View>
  );
}

export default function TurfSettings() {
  const session = useTurfy((s) => s.session);
  const signOut = useTurfy((s) => s.signOut);
  const deleteAccount = useTurfy((s) => s.deleteAccount);
  const toast = useTurfy((s) => s.showToast);
  const referees = useTurfy((s) => s.referees);
  const setTurfPrice = useTurfy((s) => s.setTurfPrice);
  const setPlanPrice = useTurfy((s) => s.setPlanPrice);
  const addReferee = useTurfy((s) => s.addReferee);
  const removeReferee = useTurfy((s) => s.removeReferee);
  const kyc = useTurfy((s) => s.kyc[s.session?.turfId ?? '']);
  const shopItems = useTurfy((s) => s.shopItems);
  const orders = useTurfy((s) => s.orders);
  const setItemStock = useTurfy((s) => s.setItemStock);
  const markOrder = useTurfy((s) => s.markOrder);
  const [picked, setPicked] = useState<Referee | null>(null);
  const { turf, plans, turfId, members } = useOwner();
  const now = useNow(60_000);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [fee, setFee] = useState(400);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  if (!turf) return null;

  const staff = Object.values(referees).filter((r) => r.turfIds.includes(turfId));
  const overdue = members.filter((m) => memberStatus(m, now) === 'overdue').length;

  const items = Object.values(shopItems).filter((i) => i.turfId === turfId);
  const open = Object.values(orders)
    .filter((o) => o.turfId === turfId && (o.status === 'paid' || o.status === 'collected'))
    .sort((a, b) => b.at - a.at);

  const invite = (r: Pick<Referee, 'name' | 'phone'>) =>
    Share.share({
      message: `${r.name.split(' ')[0]}, you're a referee at ${turf?.name} on Turfy. Get the app and sign in with ${r.phone}: your matches will be waiting. https://turfy.app`,
    }).catch(() => {});

  const saveReferee = () => {
    const digits = phone.replace(/\D/g, '');
    if (!name.trim()) return setError('Add their name.');
    if (!/^(?:880|0)?1[3-9]\d{8}$/.test(digits)) return setError('Enter a Bangladeshi mobile number, like 01712 345678.');
    const r = { name: name.trim(), phone: `+880 ${digits.slice(-10, -6)} ${digits.slice(-6)}` };
    addReferee({ ...r, fee }, turfId);
    tap('success');
    toast(`${r.name.split(' ')[0]} can sign in with ${r.phone} now`);
    setAdding(false);
    setName('');
    setPhone('');
    setError(null);
    void invite(r);
  };

  const orderLine = (o: ShopOrder) => o.lines.map((l) => `${l.qty > 1 ? `${l.qty} × ` : ''}${shopItems[l.itemId]?.name ?? 'Item'}${l.size ? ` (${l.size})` : ''}`).join(', ');

  return (
    <Screen title="Turf" subtitle={`${turf.name}, ${turf.area}`}>
      {kyc ? <KycBanner kyc={kyc} /> : null}
      {kyc?.status === 'verified' ? (
        <List>
          <ListRow
            left={<Icon name="shield-check" tint={color.go} />}
            title="Verified"
            subtitle={`Payouts to ${kyc.payout.method} ending ${kyc.payout.account.replace(/\D/g, '').slice(-4)}, every Friday`}
            right={<Pill label="Live" tone="go" />}
            chevron={false}
          />
        </List>
      ) : null}

      <Section title="Prices">
        <Card style={{ gap: space.md }}>
          <View style={styles.row}>
            <View style={{ flex: 1 }}>
              <Txt v="headline">Slot, an hour</Txt>
              <Txt v="caption">New bookings use this price</Txt>
            </View>
            <Price value={turf.pricePerHour} label="slot price" onChange={(v) => setTurfPrice(turf.id, v)} />
          </View>
          {plans.map((p) => (
            <View key={p.id} style={[styles.row, styles.rule]}>
              <View style={{ flex: 1 }}>
                <Txt v="headline">{p.name}</Txt>
                <Txt v="caption" numberOfLines={2}>
                  {p.blurb}
                </Txt>
              </View>
              <Price value={p.price} label={`${p.name} price`} onChange={(v) => setPlanPrice(p.id, v)} />
            </View>
          ))}
        </Card>
      </Section>

      <Section title="Referee phones" action={{ label: 'Add', onPress: () => setAdding(true) }}>
        <Txt v="label">A number you add here opens the referee view when that person signs in. Nothing else for them to set up.</Txt>
        {staff.length ? (
          <List inset={space.lg + 40 + space.md}>
            {staff.map((r) => (
              <ListRow
                key={r.id}
                left={<Avatar name={r.name} sizePx={40} />}
                title={r.name}
                subtitle={`${r.phone}, ${taka(r.fee)} a match`}
                right={<Pill label={r.linked === false ? 'Not signed in' : 'Active'} tone={r.linked === false ? 'warn' : 'go'} icon={r.linked === false ? 'cellphone-off' : 'cellphone-check'} />}
                label={`${r.name}, ${r.linked === false ? 'not signed in yet' : 'active on their phone'}. Opens options`}
                onPress={() => setPicked(r)}
              />
            ))}
          </List>
        ) : (
          <Card style={{ alignItems: 'center', gap: space.sm }}>
            <Art kind="whistle" size={64} tone="coral" />
            <Txt v="headline">No referees yet</Txt>
            <Txt v="dim" style={{ textAlign: 'center' }}>
              Add your referee’s mobile number. They sign in with it and see the matches you give them.
            </Txt>
            <Button compact icon="account-plus-outline" label="Add a referee" onPress={() => setAdding(true)} />
          </Card>
        )}
      </Section>

      <Section title="Rentals and drinks">
        <Txt v="label">Players pay with points from the app. Change stock as things come back or run out.</Txt>
        {open.length ? (
          <List>
            {open.slice(0, 6).map((o) => {
              const drinks = o.lines.every((l) => shopItems[l.itemId]?.kind === 'drink');
              const next: ShopOrder['status'] = drinks ? 'dispensed' : o.status === 'paid' ? 'collected' : 'returned';
              return (
                <ListRow
                  key={o.id}
                  left={<Icon name={drinks ? 'bottle-soda-outline' : 'tshirt-crew-outline'} tint={color.accent} />}
                  title={orderLine(o)}
                  subtitle={`Code ${o.code}, ${o.total} points${o.status === 'collected' ? ', out with the player' : ''}`}
                  right={
                    <Button
                      compact
                      kind="secondary"
                      label={next === 'collected' ? 'Handed over' : next === 'returned' ? 'Returned' : 'Dispensed'}
                      onPress={() => {
                        markOrder(o.id, next);
                        tap('success');
                      }}
                    />
                  }
                  chevron={false}
                />
              );
            })}
          </List>
        ) : null}
        <List>
          {items.map((it) => (
            <ListRow
              key={it.id}
              left={<Art kind={it.art} size={40} tone={it.tone} />}
              title={it.name}
              subtitle={`${it.price} points${it.kind === 'drink' ? `, ${it.machine} slot ${it.slot}` : ''}`}
              right={
                <View style={styles.stepper}>
                  <IconButton icon="minus" label={`One less ${it.name}`} filled onPress={() => setItemStock(it.id, it.stock - 1)} />
                  <Txt style={[styles.price, { minWidth: 32 }, !it.stock && { color: color.live }]} accessibilityLiveRegion="polite">
                    {it.stock}
                  </Txt>
                  <IconButton icon="plus" label={`One more ${it.name}`} filled onPress={() => setItemStock(it.id, it.stock + 1)} />
                </View>
              }
              chevron={false}
            />
          ))}
        </List>
      </Section>

      <Section title="Members">
        <List>
          <ListRow
            left={<Icon name="card-account-details-outline" />}
            title={`${members.length} members`}
            subtitle={overdue ? `${overdue} overdue` : 'Everyone is paid up'}
            right={overdue ? <Pill label={`${overdue} overdue`} tone="live" /> : undefined}
            onPress={() => router.push('/owner/members')}
          />
          <ListRow left={<Icon name="share-variant" />} title="Share your sign-up page" subtitle={joinUrl(turfId)} onPress={() => shareJoinLink(turfId, turf.name, toast)} />
          <ListRow left={<Icon name="eye-outline" />} title="Preview it" subtitle="What players see when they join" onPress={() => router.push({ pathname: '/join/[turfId]', params: { turfId } })} />
        </List>
      </Section>

      <Section title="Desk Bangla QR">
        <Card style={{ alignItems: 'center', gap: space.md }}>
          <View style={styles.qr} accessible accessibilityRole="image" accessibilityLabel={`Bangla QR code for ${turf.name}`}>
            <QRCode value={turfQr(turf)} size={168} color={color.board} backgroundColor={color.onBoard} />
          </View>
          <Txt v="label" style={{ textAlign: 'center' }}>
            Print this for your desk. Players scan it in Turfy and pay from their balance or through EPS.
          </Txt>
        </Card>
        <List>
          <ListRow
            left={<Icon name="shield-lock-outline" />}
            title="Payments by EPS"
            subtitle="Bookings, memberships and desk payments settle to your EPS merchant account"
            right={<Pill label="Test mode" tone="warn" />}
            chevron={false}
          />
        </List>
      </Section>

      <AppearancePicker />

      <Section title="Account">
        <List>
          <ListRow title={session?.name ?? ''} subtitle={session?.phone} chevron={false} />
        </List>
        <LegalLinks />
        <Button kind="secondary" icon="logout" label="Sign out" onPress={signOut} />
        {confirm ? (
          <View style={styles.danger}>
            <Txt v="headline">Delete your account?</Txt>
            <Txt v="label">You’re signed out and this phone forgets your turf. Bookings, members and payments stay with the turf for its records.</Txt>
            <View style={{ flexDirection: 'row', gap: space.sm }}>
              <Button kind="secondary" label="Keep it" style={{ flex: 1 }} onPress={() => setConfirm(false)} />
              <Button kind="danger" label="Delete" style={{ flex: 1 }} onPress={deleteAccount} />
            </View>
          </View>
        ) : (
          <Button kind="ghost" label="Delete account" onPress={() => setConfirm(true)} />
        )}
      </Section>

      <Sheet open={!!picked} title={picked?.name ?? ''} onClose={() => setPicked(null)}>
        <View style={{ padding: space.lg, gap: space.md }}>
          <Txt v="dim">
            {picked?.linked === false
              ? `${picked.name.split(' ')[0]} hasn’t signed in yet. Send the invite so they know which number to use.`
              : `${picked?.name.split(' ')[0]} is signed in on their phone and sees the matches you assign.`}
          </Txt>
          <Button kind="secondary" icon="share-variant" label="Send the invite again" onPress={() => picked && invite(picked)} />
          <Button
            kind="danger"
            icon="account-remove-outline"
            label={`Remove from ${turf.name}`}
            onPress={() => {
              if (!picked) return;
              removeReferee(picked.id, turfId);
              toast(`${picked.name.split(' ')[0]} no longer referees here`);
              setPicked(null);
            }}
          />
        </View>
      </Sheet>

      <Sheet open={adding} title="Add a referee" onClose={() => setAdding(false)}>
        <View style={{ padding: space.lg, gap: space.lg }}>
          <Field label="Name" value={name} onChangeText={(t) => { setName(t); setError(null); }} placeholder="e.g. Kamrul Islam" autoCapitalize="words" />
          <Field
            label="Mobile number"
            value={phone}
            onChangeText={(t) => { setPhone(t); setError(null); }}
            placeholder="1712 345678"
            keyboardType="phone-pad"
            inputMode="tel"
            helper="They sign in with this number and get the referee view straight away."
          />
          <View style={{ gap: space.sm }}>
            <Txt v="label" tint={color.ink}>
              Fee per match
            </Txt>
            <View style={{ flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' }}>
              {[300, 400, 500, 600].map((f) => (
                <Chip key={f} label={taka(f)} active={fee === f} onPress={() => setFee(f)} />
              ))}
            </View>
          </View>
          {error ? (
            <Txt v="label" tint={color.live} accessibilityRole="alert">
              {error}
            </Txt>
          ) : null}
          <Button icon="account-plus-outline" label="Add and send invite" onPress={saveReferee} />
        </View>
      </Sheet>
    </Screen>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    row: { flexDirection: 'row', alignItems: 'center', gap: space.md },
    rule: { borderTopWidth: 1, borderTopColor: color.line, paddingTop: space.md },
    stepper: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
    price: { minWidth: 76, textAlign: 'center', fontFamily: font.display, fontSize: 20, color: color.ink },
    qr: { padding: space.lg, borderRadius: radius.md, backgroundColor: color.onBoard },
    danger: { gap: space.md, padding: space.lg, borderRadius: radius.md, backgroundColor: color.liveSoft },
  }),
);
