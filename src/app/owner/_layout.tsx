import { Tabs } from 'expo-router/js-tabs';
import { View } from 'react-native';

import { reloadSession } from '@/backend/sync';
import { Art } from '@/components/art';
import { Float } from '@/components/backdrop';
import { hiddenTab, tab, TabBar, TabShell, useTabBarStyle } from '@/components/tabs';
import { Button, Screen, Txt } from '@/components/ui';
import { useOwner } from '@/hooks/useOwner';
import { useLineUp } from '@/store/useLineUp';
import { space } from '@/theme/tokens';

/** Signed up as an owner, but LineUp hasn't confirmed the turf is theirs yet. */
function Pending() {
  const signOut = useLineUp((s) => s.signOut);
  return (
    <Screen title="Almost there">
      <View style={{ gap: space.md, alignItems: 'flex-start' }}>
        <Float depth={1.2} rotate={-8}>
          <Art kind="shield" size={96} tone="volt" />
        </Float>
        <Txt v="headline">We’re checking you run this turf</Txt>
        <Txt v="dim">
          Someone at LineUp checks your ID against the turf’s listing and calls the turf’s listed number to confirm. It usually takes less than a day, and we’ll let you know in the app.
        </Txt>
      </View>
      <View style={{ gap: space.sm }}>
        <Button icon="refresh" label="Check again" onPress={() => void reloadSession()} />
        <Button kind="ghost" label="Sign out" onPress={signOut} />
      </View>
    </Screen>
  );
}

/** Four screens: this week, the schedule (synced with Google Calendar), statements, and your turf's settings. */
export default function OwnerTabs() {
  const screenOptions = useTabBarStyle();
  const { turf } = useOwner();
  if (!turf) return <Pending />;
  return (
    <TabShell>
    <Tabs screenOptions={screenOptions} tabBar={(p) => <TabBar {...p} />}>
      <Tabs.Screen name="index" options={tab('This week', 'calendar-week-begin-outline', 'calendar-week-begin')} />
      <Tabs.Screen name="schedule" options={tab('Schedule', 'calendar-check-outline', 'calendar-check')} />
      <Tabs.Screen name="statements" options={tab('Statements', 'file-document-outline', 'file-document')} />
      <Tabs.Screen name="account" options={tab('Turf', 'store-outline', 'store')} />
      {/* Reached from Turf and Statements, not a tab of its own. */}
      <Tabs.Screen name="members" options={{ href: null, title: 'Members', ...hiddenTab }} />
    </Tabs>
    </TabShell>
  );
}
