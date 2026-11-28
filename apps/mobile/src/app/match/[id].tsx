import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button, Icon, KitSwatch, List, ListRow, Screen, Section, tap, Txt, type IconName } from '@/components/ui';
import type { MatchEvent } from '@/data/types';
import { realtime } from '@/realtime';
import { ME_ID, useLineUp } from '@/store/useLineUp';
import { color, radius, space } from '@/theme/tokens';
import { themed } from '@/theme/scheme';

const eventIcon: Record<MatchEvent['type'], IconName> = {
  goal: 'soccer',
  yellow: 'card',
  red: 'card',
  save: 'hand-back-right-outline',
  kickoff: 'whistle-outline',
  halftime: 'whistle-outline',
  fulltime: 'whistle',
};

export default function MatchCentre() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const m = useLineUp((s) => s.matches[id]);
  const teams = useLineUp((s) => s.teams);
  const players = useLineUp((s) => s.players);
  const turf = useLineUp((s) => (m ? s.turfs[m.turfId] : undefined));
  const apply = useLineUp((s) => s.applyMatchEvent);
  const me = useLineUp((s) => s.players[ME_ID]);
  const role = useLineUp((s) => s.session?.role);
  const cup = useLineUp((s) => (m?.tournamentId ? s.tournaments[m.tournamentId] : undefined));
  const [keeping, setKeeping] = useState(false);

  if (!m || !turf) return null;
  const home = teams[m.homeId];
  const away = teams[m.awayId];
  if (!home || !away) return null;
  const canKeepScore = m.status === 'live' && role === 'player' && !!me && (me.teamIds.includes(m.homeId) || me.teamIds.includes(m.awayId));

  const describe = (e: MatchEvent) => {
    const who = e.playerId ? players[e.playerId]?.name : undefined;
    const team = teams[e.teamId]?.short;
    switch (e.type) {
      case 'goal':
        return `Goal, ${team}${who ? `. ${who}` : ''}${e.assistId ? `, assist ${players[e.assistId]?.name.split(' ')[0]}` : ''}`;
      case 'yellow':
        return `Yellow card${who ? `, ${who}` : ''} (${team})`;
      case 'red':
        return `Red card${who ? `, ${who}` : ''} (${team})`;
      case 'save':
        return `Big save by the ${team} keeper`;
      case 'kickoff':
        return 'Kick-off';
      case 'halftime':
        return 'Half-time';
      case 'fulltime':
        return 'Full time';
    }
  };

  const logGoal = (teamId: string) => {
    const scorerId = me?.teamIds.includes(teamId) ? ME_ID : teams[teamId]?.captainId;
    const event: MatchEvent = { id: `me${Date.now()}`, minute: m.minute, type: 'goal', teamId, playerId: scorerId };
    apply(m.id, event);
    realtime.publish({ kind: 'match.event', matchId: m.id, event });
    tap('success');
  };

  const status = m.status === 'live' ? `Live, ${m.minute}′` : m.status === 'finished' ? 'Full time' : `Kicks off ${m.kickoff}`;

  return (
    <Screen back title={cup?.name ?? 'Friendly'} subtitle={`${m.round ? `${m.round} at ` : ''}${turf.name}`}>
      <View
        style={styles.board}
        accessible
        accessibilityLiveRegion="polite"
        accessibilityLabel={`${home.name} ${m.homeScore}, ${away.name} ${m.awayScore}. ${status}`}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.sm }}>
          {m.status === 'live' ? <View style={styles.liveDot} /> : null}
          <Txt v="label" tint={m.status === 'live' ? color.onBoard : color.onBoardDim}>
            {status}
          </Txt>
        </View>
        <View style={styles.scoreLine}>
          <View style={styles.team}>
            <KitSwatch kit={home.kit} sizePx={22} />
            <Txt v="headline" tint={color.onBoard} style={{ textAlign: 'center' }}>
              {home.short}
            </Txt>
          </View>
          <Txt v="score" tint={color.onBoard}>
            {m.status === 'upcoming' ? '–' : `${m.homeScore}–${m.awayScore}`}
          </Txt>
          <View style={styles.team}>
            <KitSwatch kit={away.kit} sizePx={22} />
            <Txt v="headline" tint={color.onBoard} style={{ textAlign: 'center' }}>
              {away.short}
            </Txt>
          </View>
        </View>
        <View style={styles.track} aria-hidden>
          <View style={[styles.fill, { width: `${(m.minute / m.durationMin) * 100}%` }]} />
        </View>
      </View>

      {canKeepScore ? (
        keeping ? (
          <View style={{ gap: space.sm }}>
            <View style={{ flexDirection: 'row', gap: space.sm }}>
              <Button icon="plus" label={`Goal ${home.short}`} onPress={() => logGoal(home.id)} style={{ flex: 1 }} />
              <Button icon="plus" label={`Goal ${away.short}`} onPress={() => logGoal(away.id)} style={{ flex: 1 }} />
            </View>
            <Button kind="ghost" label="Done keeping score" onPress={() => setKeeping(false)} />
          </View>
        ) : (
          <Button kind="secondary" icon="scoreboard-outline" label="Keep score for this match" onPress={() => setKeeping(true)} />
        )
      ) : null}

      <Section title="Timeline">
        {m.events.length === 0 ? (
          <Txt v="dim">Nothing yet. Events appear here as they happen.</Txt>
        ) : (
          <List>
            {[...m.events].reverse().map((e) => (
              <ListRow
                key={e.id}
                left={
                  <Txt v="label" style={{ width: 36 }}>
                    {e.minute}′
                  </Txt>
                }
                title={<Txt v={e.type === 'goal' ? 'headline' : 'body'}>{describe(e)}</Txt>}
                right={<Icon name={eventIcon[e.type]} size={18} tint={e.type === 'goal' ? color.accent : e.type === 'yellow' ? color.yellowCard : e.type === 'red' ? color.live : color.inkFaint} />}
                chevron={false}
              />
            ))}
          </List>
        )}
      </Section>
    </Screen>
  );
}

const styles = themed(() => StyleSheet.create({
  board: { backgroundColor: color.board, borderRadius: radius.card + 4, padding: space.lg, gap: space.md },
  scoreLine: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  team: { width: 72, alignItems: 'center', gap: space.xs },
  liveDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: color.live },
  track: { height: 4, backgroundColor: color.boardLine, borderRadius: 2, overflow: 'hidden' },
  fill: { height: 4, backgroundColor: color.flood },
}));
