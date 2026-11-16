import { useLocalSearchParams } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';

import { MembershipCard, useKit } from '@/components/actions';
import { Floodlight } from '@/components/glow';
import { Avatar, Screen, Txt } from '@/components/ui';
import { positionName } from '@/data/rating';
import { useNow } from '@/hooks/useNow';
import { ME_ID, useLineUp } from '@/store/useLineUp';
import { color, font, radius, space } from '@/theme/tokens';
import { themed } from '@/theme/scheme';

/**
 * Your pass: the turf desk scans it to check you in or find your membership.
 * It identifies you; it can't take money.
 */
export default function Pass() {
  const { member: memberId } = useLocalSearchParams<{ member?: string }>();
  const me = useLineUp((s) => s.players[ME_ID]);
  const session = useLineUp((s) => s.session);
  const member = useLineUp((s) => (memberId ? s.members[memberId] : undefined));
  const turf = useLineUp((s) => (member ? s.turfs[member.turfId] : undefined));
  const plan = useLineUp((s) => (member ? s.plans[member.planId] : undefined));
  const kit = useKit();
  const now = useNow(60_000);
  const payload = member ? `lineup:member:${member.id}` : `lineup:player:${ME_ID}:${(session?.phone ?? '').replace(/\D/g, '').slice(-4)}`;

  return (
    <Screen back title={member && turf ? `${turf.name} pass` : 'My LineUp pass'} subtitle={member ? 'Show this at the desk to use your membership.' : 'Show this at the turf desk to check in.'}>
      {member && turf && plan ? (
        <View style={{ alignItems: 'center' }}>
          <MembershipCard member={member} turf={turf} plan={plan} now={now} width={300} />
        </View>
      ) : null}
      <View style={styles.pass}>
        <Floodlight tint={kit} strength={0.45} cx={0.5} cy={0} rx={0.9} ry={0.5} />
        <View style={styles.who}>
          <Avatar name={me.name} sizePx={48} ring={kit} />
          <View style={{ flex: 1 }}>
            <Txt v="headline">{me.name}</Txt>
            <Txt v="label">
              #{me.number ?? 10}, {positionName[me.position]}
            </Txt>
          </View>
        </View>
        <View style={styles.qr} accessible accessibilityRole="image" accessibilityLabel={`QR code for ${me.name}${member && turf ? `'s ${turf.name} membership` : ''}`}>
          <QRCode value={payload} size={220} color={color.board} backgroundColor={color.onBoard} />
        </View>
        <Txt v="caption" style={{ textAlign: 'center' }}>
          This code only identifies you. It can’t be used to take money.
        </Txt>
      </View>
      <Txt v="label" style={{ textAlign: 'center', fontFamily: font.bodyMedium }}>
        Turn your screen brightness up if the desk can’t read it.
      </Txt>
    </Screen>
  );
}

const styles = themed(() => StyleSheet.create({
  pass: { borderRadius: radius.card, backgroundColor: color.surface, borderWidth: 1, borderColor: color.line, padding: space.lg, gap: space.lg, overflow: 'hidden', alignItems: 'center' },
  who: { flexDirection: 'row', alignItems: 'center', gap: space.md, alignSelf: 'stretch' },
  qr: { padding: space.lg, borderRadius: radius.md, backgroundColor: color.onBoard },
}));
