import { router } from 'expo-router';
import { View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';

import { shareJoinLink } from '@/components/share';
import { Button, Card, Chip, Icon, List, ListRow, Pill, Screen, Section, taka, Txt } from '@/components/ui';
import { joinUrl } from '@/data/business';
import { useOwner } from '@/hooks/useOwner';
import { useTurfy } from '@/store/useTurfy';
import { turfQr } from '@/payments/banglaqr';
import { color, radius, space } from '@/theme/tokens';

export default function TurfAccount() {
  const session = useTurfy((s) => s.session);
  const signOut = useTurfy((s) => s.signOut);
  const toast = useTurfy((s) => s.showToast);
  const { turf, plans, turfId } = useOwner();
  if (!turf) return null;

  return (
    <Screen title="Your turf" subtitle={`${turf.address}, ${turf.area}`}>
      <Card style={{ gap: space.md }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <View>
            <Txt v="caption">Slot price</Txt>
            <Txt v="headline">{taka(turf.pricePerHour)} an hour</Txt>
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            <Txt v="caption">Rating</Txt>
            <Txt v="headline">{turf.rating.toFixed(1)} of 5</Txt>
          </View>
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          {[...turf.formats, ...turf.amenities].map((a) => (
            <Chip key={a} label={a} />
          ))}
        </View>
      </Card>

      <Section title="Membership plans">
        <List>
          {plans.map((p) => (
            <ListRow key={p.id} title={p.name} subtitle={p.blurb} right={<Txt v="headline">{taka(p.price)}</Txt>} chevron={false} />
          ))}
        </List>
        <Txt v="caption">These are the plans players see on your sign-up page.</Txt>
      </Section>

      <Section title="Sign-up page">
        <List>
          <ListRow title="Share the link" subtitle={joinUrl(turfId)} onPress={() => shareJoinLink(turfId, turf.name, toast)} />
          <ListRow title="Preview it" subtitle="See what players see" onPress={() => router.push({ pathname: '/join/[turfId]', params: { turfId } })} />
        </List>
      </Section>

      <Section title="Desk Bangla QR">
        <Card style={{ alignItems: 'center', gap: space.md }}>
          <View style={{ padding: space.lg, borderRadius: radius.md, backgroundColor: color.onBoard }} accessible accessibilityRole="image" accessibilityLabel={`Bangla QR code for ${turf.name}`}>
            <QRCode value={turfQr(turf)} size={180} color={color.board} backgroundColor={color.onBoard} />
          </View>
          <Txt v="label" style={{ textAlign: 'center' }}>
            Print this for your desk. Players scan it in Turfy and pay from their balance or through EPS. Once EPS activates your merchant account, bKash, Nagad and bank apps can pay it too.
          </Txt>
        </Card>
        <List>
          <ListRow
            left={<Icon name="shield-lock-outline" tint={color.accent} />}
            title="Payments by EPS"
            subtitle="Bookings, memberships and desk payments settle to your EPS merchant account"
            right={<Pill label="Test mode" tone="warn" />}
            chevron={false}
          />
        </List>
      </Section>

      <Section title="Account">
        <List>
          <ListRow title={session?.name ?? ''} subtitle={session?.phone} chevron={false} />
        </List>
        <Button kind="danger" icon="logout" label="Sign out" onPress={signOut} />
      </Section>
    </Screen>
  );
}
