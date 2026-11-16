import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';

import { Wordmark } from '@/components/brand';
import { Button, Screen, Txt } from '@/components/ui';
import { useLineUp } from '@/store/useLineUp';
import { space } from '@/theme/tokens';

/**
 * Where a machine's sticker QR and NFC tag lead: lineup://m/vm-kala, or
 * https://lineup.app/m/vm-kala once the domain serves its app links. Tapping
 * the phone on the machine, or pointing the camera at it, opens the machine
 * in LineUp without hunting for it.
 */
export default function MachineLink() {
  const { machineId } = useLocalSearchParams<{ machineId: string }>();
  const role = useLineUp((s) => (s.session?.userId ? s.session.role : null));
  if (role === 'player') return <Redirect href={{ pathname: '/vend/[machineId]', params: { machineId } }} />;
  return (
    <Screen>
      <View style={{ flex: 1, gap: space.lg, paddingTop: space.xxl }}>
        <Wordmark size={30} />
        <Txt v="largeTitle">{role ? 'Machines are for players' : 'Sign in to buy a drink'}</Txt>
        <Txt v="dim">
          {role
            ? 'Turf staff and referees manage machines from their own tabs. Sign in with a player number to buy.'
            : 'This is a LineUp drinks machine. Sign in with your number, then pay with bKash or points.'}
        </Txt>
        <Button label={role ? 'Go to my LineUp' : 'Sign in'} onPress={() => router.replace('/')} />
      </View>
    </Screen>
  );
}
