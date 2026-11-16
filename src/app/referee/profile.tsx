import { useState } from 'react';
import { View } from 'react-native';

import { LegalLinks } from '@/components/legal';
import { AppearancePicker } from '@/components/settings';
import { Avatar, Button, Card, Chip, List, ListRow, Screen, Section, Stat, taka, Txt } from '@/components/ui';
import { useNow } from '@/hooks/useNow';
import { useReferee } from '@/hooks/useReferee';
import { useLineUp } from '@/store/useLineUp';
import { color, radius, space } from '@/theme/tokens';

export default function RefereeProfile() {
  const now = useNow(60_000);
  const r = useReferee(now);
  const turfs = useLineUp((s) => s.turfs);
  const session = useLineUp((s) => s.session);
  const signOut = useLineUp((s) => s.signOut);
  const deleteAccount = useLineUp((s) => s.deleteAccount);
  const [confirm, setConfirm] = useState(false);

  return (
    <Screen>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.lg, marginTop: space.sm }}>
        <Avatar name={session?.name ?? 'Referee'} sizePx={64} ring={color.flood} />
        <View style={{ flex: 1 }}>
          <Txt v="title" accessibilityRole="header">
            {session?.name}
          </Txt>
          <Txt v="label">Referee, {taka(r.me?.fee ?? 0)} a match</Txt>
        </View>
      </View>

      <Card style={{ flexDirection: 'row' }}>
        <Stat value={r.career} label="Refereed" />
        <Stat value={r.me?.ratings ? r.me.rating.toFixed(1) : 'New'} label="Player rating" />
        <Stat value={taka(r.earned)} label="This month" />
      </Card>

      <Section title="Turfs you work at">
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          {(r.me?.turfIds ?? []).map((id) => (
            <Chip key={id} label={turfs[id]?.name ?? id} />
          ))}
        </View>
        <Txt v="caption">Owners pay your fee from the turf after each match you submit.</Txt>
      </Section>

      <AppearancePicker />

      <Section title="Account">
        <List>
          <ListRow title="Phone" right={<Txt v="label">{session?.phone}</Txt>} chevron={false} />
        </List>
        <LegalLinks />
        <Button kind="secondary" icon="logout" label="Sign out" onPress={signOut} />
        {confirm ? (
          <View style={{ gap: space.md, padding: space.lg, borderRadius: radius.md, backgroundColor: color.liveSoft }}>
            <Txt v="headline">Delete your account?</Txt>
            <Txt v="label">Your profile and assignments on this phone are removed and you’re signed out. Results you already submitted stay with the turfs.</Txt>
            <View style={{ flexDirection: 'row', gap: space.sm }}>
              <Button kind="secondary" label="Keep it" style={{ flex: 1 }} onPress={() => setConfirm(false)} />
              <Button kind="danger" label="Delete" style={{ flex: 1 }} onPress={deleteAccount} />
            </View>
          </View>
        ) : (
          <Button kind="ghost" label="Delete account" onPress={() => setConfirm(true)} />
        )}
      </Section>
    </Screen>
  );
}
