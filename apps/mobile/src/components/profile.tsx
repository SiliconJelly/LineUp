import { router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';

import { achievements, positionName } from '@/data/rating';
import { career, gamesFor, lines as gameLines, resultFor, score, sideOf, SIDE_NAME } from '@/data/game';
import type { Player } from '@/data/types';
import { realtime } from '@/realtime';
import { ME_ID, useLineUp } from '@/store/useLineUp';
import { themed } from '@/theme/scheme';
import { color, DEFAULT_KIT, font, radius, space } from '@/theme/tokens';

import { PlayerCard } from './card';
import { Floodlight } from './glow';
import { HeatPitch } from './pitch';
import { SafetySheet } from './safety';
import { Button, Card, Chip, firstName, FormStrip, Icon, KitSwatch, List, ListRow, Section, Stat, StatTile, Txt, type IconName } from './ui';

export { positionName };
const DAYS = ['Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri'];

/** Medals for milestones. Locked ones show how close you are. */
function Achievements({ player }: { player: Player }) {
  const games = useLineUp((s) => s.games);
  const list = achievements(player, games).slice(0, 6);
  return (
    <View style={styles.medals}>
      {list.map((a) => (
        <View key={a.id} style={styles.medal} accessible accessibilityLabel={`${a.title}. ${a.detail}. ${a.earned ? 'Earned' : `${Math.round(a.progress * 100)} percent there`}`}>
          <View style={[styles.medalIcon, a.earned ? { backgroundColor: color.accent } : { borderWidth: 2, borderColor: color.lineStrong }]}>
            <Icon name={a.icon as IconName} size={22} tint={a.earned ? color.onAccent : color.inkFaint} />
          </View>
          <Txt v="label" tint={a.earned ? color.ink : color.inkFaint} numberOfLines={1} style={{ fontFamily: font.bodySemi }}>
            {a.title}
          </Txt>
          <Txt v="caption" numberOfLines={2} style={{ textAlign: 'center' }}>
            {a.earned ? a.detail : `${Math.round(a.progress * 100)}% there`}
          </Txt>
        </View>
      ))}
    </View>
  );
}

export function ProfileView({ player, actions }: { player: Player; actions?: ReactNode }) {
  const teams = useLineUp((s) => s.teams);
  const connection = useLineUp((s) => s.connections[player.id]);
  const connect = useLineUp((s) => s.connect);
  const openChatWith = useLineUp((s) => s.openChatWith);
  const toast = useLineUp((s) => s.showToast);
  const games = useLineUp((s) => s.games);
  const turfs = useLineUp((s) => s.turfs);
  const { width } = useWindowDimensions();
  const isMe = player.id === ME_ID;
  const blocked = useLineUp((st) => st.blocked.includes(player.id));
  const [safety, setSafety] = useState(false);
  // Seeded career plus every game refereed in LineUp since.
  const { stats: s, form } = career(player, games);
  const recent = gamesFor(player.id, games).reverse().slice(0, 5);
  const winPct = Math.round((s.wins / Math.max(1, s.matches)) * 100);

  return (
    <View style={{ gap: space.xl }}>
      {/* The card, lit in their kit colour */}
      <View style={styles.hero}>
        <Floodlight tint={player.kit ?? DEFAULT_KIT} strength={0.5} cx={0.5} cy={0.45} rx={0.8} ry={0.45} />
        <PlayerCard player={player} games={games} width={Math.min(width - space.xl * 2, 264)} />
        <View style={{ alignItems: 'center', gap: space.xs }}>
          <Txt v="label" accessibilityRole="header">
            {positionName[player.position]} in {player.area}
          </Txt>
          <FormStrip form={form} />
        </View>
        {actions}
      </View>
      {player.bio ? <Txt v="dim">{player.bio}</Txt> : null}

      {!isMe ? (
        blocked ? (
          <Txt v="dim">You blocked {firstName(player.name)}.</Txt>
        ) : connection === 'connected' ? (
          <Button icon="message-outline" label={`Message ${firstName(player.name)}`} onPress={() => router.push({ pathname: '/chat/[id]', params: { id: openChatWith(player.id) } })} />
        ) : (
          <Button
            icon={connection === 'pending' ? 'clock-outline' : 'account-plus-outline'}
            label={connection === 'pending' ? 'Request sent' : 'Connect'}
            disabled={connection === 'pending'}
            onPress={() => {
              connect(player.id);
              realtime.requestConnection?.(player.id);
              toast(`Request sent to ${firstName(player.name)}`);
            }}
          />
        )
      ) : null}
      {!isMe ? (
        <>
          <Txt
            v="label"
            tint={color.inkDim}
            accessibilityRole="button"
            accessibilityHint={`Report ${firstName(player.name)} to LineUp, or block them`}
            onPress={() => setSafety(true)}
            style={{ alignSelf: 'center', paddingHorizontal: space.lg, paddingVertical: space.md }}>
            Report or block
          </Txt>
          <SafetySheet open={safety} onClose={() => setSafety(false)} playerId={player.id} name={player.name} />
        </>
      ) : null}

      {/* Numbers: four tiles, then the softer ones in one card */}
      <View style={{ gap: space.md }}>
        <View style={styles.tiles}>
          <StatTile icon="soccer" value={s.matches} label="Games" />
          <StatTile icon="target" value={player.position === 'GK' ? s.cleanSheets : s.goals} label={player.position === 'GK' ? 'Clean sheets' : 'Goals'} tone="accent" />
        </View>
        <View style={styles.tiles}>
          <StatTile icon="shoe-cleat" value={s.assists} label="Assists" />
          <StatTile icon="trophy-outline" value={s.motm} label="Best on the turf" />
        </View>
        <Card style={{ flexDirection: 'row' }}>
          <Stat value={s.rating.toFixed(1)} label="Peer rating" />
          <Stat value={`${s.reliability}%`} label="Turns up" />
          <Stat value={`${winPct}%`} label="Win rate" />
        </Card>
      </View>

      <Section title="Achievements">
        <Achievements player={player} />
      </Section>

      {recent.length ? (
        <Section title="Recent games">
          <List>
            {recent.map((g) => {
              const side = sideOf(g, player.id)!;
              const sc = score(g);
              const r = resultFor(g, side);
              const l = gameLines(g)[player.id];
              const bits = [
                l.goals && `${l.goals} goal${l.goals > 1 ? 's' : ''}`,
                l.assists && `${l.assists} assist${l.assists > 1 ? 's' : ''}`,
                l.saves && `${l.saves} save${l.saves > 1 ? 's' : ''}`,
                g.bestId === player.id && 'best on the turf',
              ].filter(Boolean) as string[];
              const other = side === 'A' ? 'B' : 'A';
              return (
                <ListRow
                  key={g.id}
                  left={<FormStrip form={[r]} />}
                  title={`${sc[side]}–${sc[other]} in ${SIDE_NAME[side].toLowerCase()}`}
                  subtitle={`${turfs[g.turfId]?.name ?? 'Unknown turf'}${bits.length ? `. ${bits.join(', ')}` : ''}`}
                  label={`${r === 'W' ? 'Won' : r === 'L' ? 'Lost' : 'Drew'} ${sc[side]}–${sc[other]} at ${turfs[g.turfId]?.name ?? 'Unknown turf'}. ${bits.join(', ')}`}
                  onPress={() => router.push({ pathname: '/game/[id]', params: { id: g.id } })}
                />
              );
            })}
          </List>
        </Section>
      ) : null}

      <Section title={isMe ? 'Where you play' : 'Where they play'}>
        <View style={{ alignItems: 'center' }}>
          <HeatPitch player={player} width={Math.min(width - space.lg * 2, 360)} />
        </View>
      </Section>

      <Section title="Free to play">
        <View style={styles.wrap}>
          {DAYS.map((d) => (
            <Chip key={d} label={d} active={player.availability.includes(d)} />
          ))}
        </View>
      </Section>

      {player.endorsements.length ? (
        <Section title="Known for">
          <View style={styles.wrap}>
            {player.endorsements.map((e) => (
              <Chip key={e.label} label={`${e.label}  ${e.count}`} />
            ))}
          </View>
        </Section>
      ) : null}

      {player.teamIds.length ? (
        <Section title="Teams">
          <List>
            {player.teamIds.map((id) => {
              const t = teams[id];
              if (!t) return null;
              return (
                <ListRow
                  key={id}
                  left={<KitSwatch kit={t.kit} sizePx={18} />}
                  title={t.name}
                  subtitle={`${t.level}, ${t.record.w}W ${t.record.d}D ${t.record.l}L${t.captainId === player.id ? ', captain' : ''}`}
                  right={t.openSpots ? <Txt v="label" tint={color.accent}>{t.openSpots} open</Txt> : undefined}
                />
              );
            })}
          </List>
        </Section>
      ) : null}
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  hero: { alignItems: 'center', gap: space.lg, paddingTop: space.lg, marginHorizontal: -space.lg, paddingHorizontal: space.lg },
  medals: { flexDirection: 'row', flexWrap: 'wrap', rowGap: space.lg },
  medal: { width: '33.33%', alignItems: 'center', gap: 4, paddingHorizontal: 4 },
  medalIcon: { width: 52, height: 52, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  tiles: { flexDirection: 'row', gap: space.md },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
}));
