import { router } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Animated, PanResponder, Platform, View } from 'react-native';

import { positionName } from '@/components/profile';
import { Avatar, Button, Card, Chip, Empty, firstName, Icon, Screen, Stat, tap, Txt } from '@/components/ui';
import { distanceLabel } from '@/data/game';
import { fit, freeTonight, metres, playerSpot } from '@/data/nearby';
import type { Player } from '@/data/types';
import { useHere } from '@/hooks/useHere';
import { useReducedMotion } from '@/hooks/useReducedMotion';
import { realtime } from '@/realtime';
import { ME_ID, useLineUp } from '@/store/useLineUp';
import { color, space } from '@/theme/tokens';

function PlayerCard({ player, me, m, onDecide }: { player: Player; me: Player; m: number; onDecide: (yes: boolean) => void }) {
  const [x] = useState(() => new Animated.Value(0));
  const native = Platform.OS !== 'web';
  const reduced = useReducedMotion();
  const { reasons } = fit(me, player);
  const [decision, setDecision] = useState<boolean | null>(null);
  useEffect(() => {
    if (decision !== null) onDecide(decision);
  }, [decision, onDecide]);

  const fling = useCallback(
    (yes: boolean) => {
      // Less motion: no fly-off, the next card just appears.
      if (reduced) return setDecision(yes);
      Animated.timing(x, { toValue: yes ? 500 : -500, duration: 180, useNativeDriver: native }).start(() => setDecision(yes));
    },
    [x, native, reduced],
  );

  const pan = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 12 && Math.abs(g.dx) > Math.abs(g.dy),
        onPanResponderMove: (_, g) => x.setValue(g.dx),
        onPanResponderRelease: (_, g) => {
          if (g.dx > 110) fling(true);
          else if (g.dx < -110) fling(false);
          else if (reduced) x.setValue(0);
          else Animated.spring(x, { toValue: 0, useNativeDriver: native }).start();
        },
      }),
    [x, native, fling, reduced],
  );
  const rotate = x.interpolate({ inputRange: [-300, 0, 300], outputRange: ['-6deg', '0deg', '6deg'] });

  return (
    <View style={{ gap: space.md }}>
      <Animated.View {...pan.panHandlers} style={{ transform: [{ translateX: x }, { rotate }] }}>
        <Card style={{ gap: space.lg, padding: space.xl }}>
          <View style={{ alignItems: 'center', gap: space.sm }}>
            <Avatar name={player.name} sizePx={88} />
            <View style={{ alignItems: 'center' }}>
              <Txt v="title">{player.name}</Txt>
              <Txt v="label">
                {positionName[player.position]}, {player.area}, {distanceLabel(m)} away
              </Txt>
            </View>
          </View>
          <View style={{ flexDirection: 'row', borderTopWidth: 1, borderBottomWidth: 1, borderColor: color.line, paddingVertical: space.md }}>
            <Stat value={player.stats.matches} label="Games" />
            <Stat value={player.position === 'GK' ? player.stats.cleanSheets : player.stats.goals} label={player.position === 'GK' ? 'Clean sheets' : 'Goals'} />
            <Stat value={player.stats.rating.toFixed(1)} label="Rating" />
          </View>
          <View style={{ gap: space.sm }}>
            {(freeTonight(player) ? ['Free tonight', ...reasons] : reasons).slice(0, 3).map((r) => (
              <View key={r} style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
                <Icon name="check-circle" size={18} tint={color.accent} />
                <Txt>{r}</Txt>
              </View>
            ))}
          </View>
        </Card>
      </Animated.View>
      <View style={{ flexDirection: 'row', gap: space.md }}>
        <Button kind="secondary" icon="close" label="Pass" onPress={() => fling(false)} style={{ flex: 1 }} />
        <Button icon="account-plus-outline" label="Connect" onPress={() => fling(true)} style={{ flex: 1.4 }} accessibilityHint={`Sends ${firstName(player.name)} a request`} />
      </View>
      <Txt v="caption" style={{ textAlign: 'center' }}>
        Or swipe the card
      </Txt>
    </View>
  );
}

export default function Meet() {
  const here = useHere();
  const players = useLineUp((s) => s.players);
  const seen = useLineUp((s) => s.seen);
  const blocked = useLineUp((s) => s.blocked);
  const connections = useLineUp((s) => s.connections);
  const connect = useLineUp((s) => s.connect);
  const pass = useLineUp((s) => s.pass);
  const toast = useLineUp((s) => s.showToast);
  const me = players[ME_ID];
  const [want, setWant] = useState<'all' | 'team' | 'players'>('all');

  const queue = useMemo(
    () =>
      Object.values(players)
        .filter((p) => p.id !== ME_ID && !seen.includes(p.id) && !blocked.includes(p.id) && !connections[p.id] && p.bio)
        .filter((p) => want === 'all' || p.lookingFor === want)
        .map((p) => ({ p, m: metres(here.coords, playerSpot(p)) }))
        // Good fit first, nudged by how close they are.
        .sort((a, b) => fit(me, b.p).score - b.m / 1500 - (fit(me, a.p).score - a.m / 1500)),
    [players, seen, blocked, connections, me, want, here.coords],
  );
  const next = queue[0];

  return (
    <Screen back title="Meet players" subtitle="People near you who fit your game">
      <View style={{ flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' }}>
        <Chip label="Everyone" active={want === 'all'} onPress={() => setWant('all')} />
        <Chip label="Need a team" active={want === 'team'} onPress={() => setWant('team')} />
        <Chip label="Need players" active={want === 'players'} onPress={() => setWant('players')} />
      </View>
      {next ? (
        <PlayerCard
          key={next.p.id}
          player={next.p}
          me={me}
          m={next.m}
          onDecide={(yes) => {
            if (yes) {
              connect(next.p.id);
              realtime.requestConnection?.(next.p.id);
              tap('success');
              toast(`Request sent to ${firstName(next.p.name)}`);
            } else pass(next.p.id);
          }}
        />
      ) : (
        <Empty
          icon="account-search-outline"
          title="You’ve seen everyone nearby"
          body="New players join every day. Widen the filter, or open a game so people can find you."
          action={<Button kind="secondary" label="Start a game" onPress={() => router.push('/host')} />}
        />
      )}
    </Screen>
  );
}
