import { useLocalSearchParams } from 'expo-router';

import { ProfileView } from '@/components/profile';
import { Screen, Txt } from '@/components/ui';
import { useTurfy } from '@/store/useTurfy';

export default function PlayerProfile() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const player = useTurfy((s) => s.players[id]);
  return (
    <Screen back>
      {player ? <ProfileView player={player} /> : <Txt v="dim">This player’s profile isn’t available.</Txt>}
    </Screen>
  );
}
