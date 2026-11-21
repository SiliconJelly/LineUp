import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { joinByCode } from '@/booking/actions';
import { useBook } from '@/booking/useBook';
import { Art } from '@/components/art';
import { Float } from '@/components/backdrop';
import { Button, Screen, Txt } from '@/components/ui';
import { useLineUp } from '@/store/useLineUp';
import { color, space } from '@/theme/tokens';

/**
 * An invite link: lineup.app/j/<code>. Signed in, it puts you straight in
 * the game. Signed out, it waits while you sign up, then does the same.
 */
export default function JoinLink() {
  const { code } = useLocalSearchParams<{ code: string }>();
  const session = useLineUp((s) => s.session);
  const setPending = useBook((s) => s.setPending);
  const [error, setError] = useState<string | null>(null);
  const ready = !!session && session.role === 'player' && !!session.name;

  useEffect(() => {
    if (!code) return;
    if (!ready) {
      setPending({ invite: code });
      return;
    }
    let on = true;
    joinByCode(code).then((r) => {
      if (!on) return;
      setPending({ invite: null });
      if ('error' in r) setError(r.error);
      else router.replace({ pathname: '/squad/[id]', params: { id: r.ok } });
    });
    return () => {
      on = false;
    };
  }, [code, ready, setPending]);

  if (!ready) {
    return (
      <Screen>
        <View style={{ flex: 1, gap: space.lg, paddingTop: space.xxl }}>
          <Float depth={1.2} rotate={-8} style={{ alignSelf: 'flex-start' }}>
            <Art kind="ball" size={96} />
          </Float>
          <Txt v="largeTitle" accessibilityRole="header">
            You’re invited to a game
          </Txt>
          <Txt v="dim">Sign in with Facebook or Apple and pick a username. You’ll land in the game, with ৳50 off your share.</Txt>
          <Button icon="arrow-right" label="Sign in to join" onPress={() => router.replace('/welcome')} />
        </View>
      </Screen>
    );
  }

  return (
    <Screen back title="Joining">
      {error ? (
        <View style={{ gap: space.md }}>
          <Txt v="headline">{error}</Txt>
          <Button label="Book your own game" onPress={() => router.replace('/book')} />
        </View>
      ) : (
        <View style={{ alignItems: 'center', gap: space.md, paddingTop: space.xxl }}>
          <ActivityIndicator color={color.accent} />
          <Txt v="dim">Putting you in the game…</Txt>
        </View>
      )}
    </Screen>
  );
}
