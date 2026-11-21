import { Tabs } from 'expo-router/js-tabs';
import { View } from 'react-native';

import { reloadSession } from '@/backend/sync';
import { Art } from '@/components/art';
import { Float } from '@/components/backdrop';
import { tab, useTabBarStyle } from '@/components/tabs';
import { Button, Screen, Txt } from '@/components/ui';
import { useOwner } from '@/hooks/useOwner';
import { useLineUp } from '@/store/useLineUp';
import { space } from '@/theme/tokens';

/** Signed up as an owner, but LineUp hasn't confirmed the turf is theirs yet. */
function Pending() {
  const session = useLineUp((s) => s.session);
  const signOut = useLineUp((s) => s.signOut);
  return (
    <Screen title="Almost there">
      <View style={{ gap: space.md, alignItems: 'flex-start' }}>
        <Float depth={1.2} rotate={-8}>
          <Art kind="shield" size={96} tone="volt" />
        </Float>
        <Txt v="headline">We’re checking you run this turf</Txt>
        {session?.phone ? (
          <>
            <Txt v="dim">
              The number you signed in with, {session.phone}, isn’t the one on the turf’s listing, so someone at LineUp confirms it by phone. It usually takes less than a day, and we’ll text you when it’s done.
            </Txt>
            <Txt v="dim">Signed in with the turf’s own number? Check again.</Txt>
          </>
        ) : (
          <Txt v="dim">
            You signed in with {session?.email ? `${session.email}, not a phone number` : 'no phone number'}, so someone at LineUp confirms the turf is yours. It usually takes less than a day, and we’ll email you when it’s done. Signing in with the number on the turf’s listing is quicker.
          </Txt>
        )}
      </View>
      <View style={{ gap: space.sm }}>
        <Button icon="refresh" label="Check again" onPress={() => void reloadSession()} />
        <Button kind="ghost" label="Sign out" onPress={signOut} />
      </View>
    </Screen>
  );
}

/** Three screens: what you earned this week, statements, and your turf's settings. */
export default function OwnerTabs() {
  const screenOptions = useTabBarStyle();
  const { turf } = useOwner();
  if (!turf) return <Pending />;
  return (
    <Tabs screenOptions={screenOptions}>
      <Tabs.Screen name="index" options={tab('This week', 'calendar-week-begin-outline', 'calendar-week-begin')} />
      <Tabs.Screen name="statements" options={tab('Statements', 'file-document-outline', 'file-document')} />
      <Tabs.Screen name="account" options={tab('Turf', 'store-outline', 'store')} />
      {/* Reached from Turf and Statements, not a tab of its own. */}
      <Tabs.Screen name="members" options={{ href: null, title: 'Members' }} />
    </Tabs>
  );
}
