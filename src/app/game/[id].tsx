import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar, Button, Card, Chip, firstName, goBack, Icon, IconButton, KitSwatch, List, ListRow, Pill, Screen, Section, Segmented, Sheet, tap, Txt, type IconName } from '@/components/ui';
import { clockMs, eventMinute, lines, mmss, modeLabel, other, periodMs, periodName, periods, resultFor, score, SIDE_KIT, SIDE_NAME } from '@/data/game';
import type { Game, GameEvent, Player, Side } from '@/data/types';
import { useNow } from '@/hooks/useNow';
import { currentUserId, ME_ID, useTurfy } from '@/store/useTurfy';
import { color, radius, space } from '@/theme/tokens';

const eventIcon: Record<GameEvent['type'], IconName> = {
  goal: 'soccer',
  save: 'hand-back-right-outline',
  yellow: 'card',
  red: 'card',
  kickoff: 'whistle-outline',
  halftime: 'whistle-outline',
  fulltime: 'whistle',
};
const eventTint = (t: GameEvent['type'], dark?: boolean) =>
  t === 'goal' ? (dark ? color.flood : color.accent) : t === 'yellow' ? color.yellowCard : t === 'red' ? color.live : dark ? color.onBoardDim : color.inkFaint;

function describe(e: GameEvent, players: Record<string, Player>) {
  const side = e.side ? SIDE_NAME[e.side] : '';
  const who = e.playerId ? players[e.playerId]?.name : undefined;
  switch (e.type) {
    case 'goal':
      return `Goal, ${who ?? side}${e.assistId ? ` (${firstName(players[e.assistId]?.name)})` : ''}`;
    case 'save':
      return `Save, ${who ?? side}`;
    case 'yellow':
      return `Yellow card, ${who ?? side}`;
    case 'red':
      return `Red card, ${who ?? side}`;
    case 'kickoff':
      return e.period > 1 ? 'Second half under way' : 'Kick-off';
    case 'halftime':
      return 'Half-time';
    case 'fulltime':
      return 'Full time';
  }
}

/** Keeps the phone screen on while a game is being refereed. */
function StayAwake() {
  useEffect(() => {
    const tag = 'referee';
    // Release only once the lock is actually held, or a quick unmount throws.
    const held = activateKeepAwakeAsync(tag).catch(() => {});
    return () => {
      held.then(() => deactivateKeepAwake(tag)).catch(() => {});
    };
  }, []);
  return null;
}

/** Buzz when the period's time is up. The referee still decides when to blow. */
function useTimeUpAlert(g: Game) {
  const toast = useTurfy((s) => s.showToast);
  const { runningSince, bankedMs, period, mode, status } = g;
  useEffect(() => {
    if (status !== 'live' || runningSince == null) return;
    const remaining = periodMs(mode) - (bankedMs + Date.now() - runningSince);
    if (remaining <= 0) return;
    const t = setTimeout(() => {
      tap('heavy');
      toast(period < periods(mode) ? 'Time’s up for the first half' : 'Time’s up. Blow for full time when ready');
    }, remaining);
    return () => clearTimeout(t);
  }, [runningSince, bankedMs, period, mode, status, toast]);
}

type Pick =
  | { step: 'scorer'; side: Side }
  | { step: 'assist'; side: Side; scorerId?: string }
  | { step: 'save' }
  | { step: 'card'; card: 'yellow' | 'red' };

/** Big name buttons, two to a row, for picking a player quickly with a thumb. */
function PlayerGrid({ ids, players, side, onPick }: { ids: string[]; players: Record<string, Player>; side?: Side; onPick: (id: string) => void }) {
  return (
    <View style={styles.grid}>
      {ids.map((pid) => (
        <Pressable
          key={pid}
          accessibilityRole="button"
          accessibilityLabel={players[pid].name}
          onPress={() => {
            tap();
            onPick(pid);
          }}
          style={({ pressed }) => [styles.pick, pressed && { backgroundColor: color.boardLine }]}>
          {side ? <KitSwatch kit={SIDE_KIT[side]} sizePx={12} /> : null}
          <Txt v="headline" tint={color.onBoard} numberOfLines={1} style={{ flex: 1 }}>
            {firstName(players[pid].name)}
          </Txt>
          <Txt v="caption" tint={color.onBoardDim}>
            {players[pid].position}
          </Txt>
        </Pressable>
      ))}
    </View>
  );
}

function Referee({ g }: { g: Game }) {
  const players = useTurfy((s) => s.players);
  const turf = useTurfy((s) => s.turfs[g.turfId]);
  const toggleClock = useTurfy((s) => s.toggleClock);
  const logEvent = useTurfy((s) => s.logEvent);
  const undoEvent = useTurfy((s) => s.undoEvent);
  const endPeriod = useTurfy((s) => s.endPeriod);
  const startNextPeriod = useTurfy((s) => s.startNextPeriod);
  const endGame = useTurfy((s) => s.endGame);
  const toast = useTurfy((s) => s.showToast);
  const insets = useSafeAreaInsets();
  const now = useNow(250, g.status === 'live' && g.runningSince != null);
  const [pick, setPick] = useState<Pick | null>(null);
  const [log, setLog] = useState(false);
  useTimeUpAlert(g);

  const s = score(g);
  const running = g.runningSince != null;
  const onBreak = g.status === 'break';
  const lastPeriod = g.period >= periods(g.mode);
  const len = periodMs(g.mode);
  const ms = clockMs(g, now);
  const over = ms - len;
  const base = (g.period - 1) * len;
  const target = g.mode.kind === 'race' ? g.mode.target : undefined;
  const reached = target ? (['A', 'B'] as const).find((side) => s[side] >= target) : undefined;
  const last = [...g.events].reverse().find((e) => e.type === 'goal' || e.type === 'save' || e.type === 'yellow' || e.type === 'red');

  const whistle = () => {
    tap('success');
    if (lastPeriod || reached) endGame(g.id);
    else endPeriod(g.id);
  };

  const goal = (side: Side, scorerId?: string, assistId?: string) => {
    logEvent(g.id, { type: 'goal', side, playerId: scorerId, assistId });
    setPick(null);
    tap('success');
    const next = s[side] + 1;
    toast(`${scorerId ? firstName(players[scorerId].name) : SIDE_NAME[side]} scores. ${SIDE_NAME.A} ${side === 'A' ? next : s.A}–${side === 'B' ? next : s.B} ${SIDE_NAME.B}`);
  };

  const sideOf = (pid: string): Side => (g.sides.A.includes(pid) ? 'A' : 'B');
  const clockTint = onBreak || !running ? color.onBoardDim : over > 0 ? color.live : color.flood;
  const label = onBreak ? 'Half-time' : !running ? `${periodName(g)}, paused` : periodName(g);

  return (
    <View style={[styles.ref, { paddingTop: insets.top + space.sm, paddingBottom: insets.bottom + space.md }]}>
      <StayAwake />
      <View style={styles.refTop}>
        <IconButton icon="close" label="Leave referee mode. The clock keeps running" tint={color.onBoard} onPress={goBack} />
        <View style={{ alignItems: 'center', flex: 1 }}>
          <Txt v="label" tint={color.onBoard} numberOfLines={1}>
            {turf.name}
          </Txt>
          <Txt v="caption" tint={color.onBoardDim}>
            {modeLabel(g.mode)}
          </Txt>
        </View>
        <IconButton icon="format-list-bulleted" label="Timeline and match options" tint={color.onBoard} onPress={() => setLog(true)} />
      </View>

      {/* The clock */}
      <View style={styles.clockBlock} accessible accessibilityLiveRegion="polite" accessibilityLabel={`${label}. ${mmss(base + ms)}${over > 0 ? `, ${mmss(over)} added` : ''}.`}>
        <Txt v="label" tint={clockTint}>
          {label}
        </Txt>
        <Txt v="score" tint={clockTint} style={{ fontSize: 96, lineHeight: 100 }}>
          {over > 0 ? mmss(base + len) : mmss(base + ms)}
        </Txt>
        <Txt v="label" tint={over > 0 ? color.live : color.onBoardDim}>
          {onBreak ? 'Swap ends, then start the second half' : over > 0 ? `+${mmss(over)} added time` : `${mmss(len - ms)} left${target ? `, first to ${target}` : ''}`}
        </Txt>
      </View>

      {onBreak ? (
        <Button kind="light" icon="whistle" label="Start second half" onPress={() => startNextPeriod(g.id)} style={{ alignSelf: 'center', paddingHorizontal: space.xxl }} />
      ) : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={running ? 'Pause the clock' : 'Restart the clock'}
          onPress={() => {
            tap('heavy');
            toggleClock(g.id);
          }}
          style={({ pressed }) => [styles.playPause, !running && { backgroundColor: color.flood, borderColor: color.flood }, pressed && { transform: [{ scale: 0.95 }] }]}>
          <Icon name={running ? 'pause' : 'play'} size={34} tint={running ? color.onBoard : color.board} />
        </Pressable>
      )}

      {/* Score tiles: tap a side to log a goal */}
      <View style={styles.tiles}>
        {(['A', 'B'] as const).map((side) => (
          <Pressable
            key={side}
            disabled={onBreak}
            accessibilityRole="button"
            accessibilityLabel={`${SIDE_NAME[side]}, ${s[side]}. Add a goal`}
            onPress={() => {
              tap();
              setPick({ step: 'scorer', side });
            }}
            style={({ pressed }) => [
              styles.tile,
              reached === side && { borderColor: color.flood },
              pressed && { backgroundColor: color.boardLine, transform: [{ scale: 0.98 }] },
              onBreak && { opacity: 0.5 },
            ]}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
              <KitSwatch kit={SIDE_KIT[side]} sizePx={14} />
              <Txt v="headline" tint={color.onBoard}>
                {SIDE_NAME[side]}
              </Txt>
            </View>
            <Txt v="score" tint={color.onBoard} style={{ fontSize: 88, lineHeight: 92 }}>
              {s[side]}
            </Txt>
            <View style={styles.addGoal}>
              <Icon name="plus" size={16} tint={color.onBoard} />
              <Txt v="label" tint={color.onBoard}>
                Goal
              </Txt>
            </View>
          </Pressable>
        ))}
      </View>

      {/* Last thing logged, with undo */}
      <View style={styles.lastRow}>
        <Txt v="label" tint={reached ? color.flood : color.onBoardDim} numberOfLines={1} style={{ flex: 1 }}>
          {reached ? `${SIDE_NAME[reached]} reach ${target}. Blow for full time.` : last ? `${eventMinute(last, g.mode)}  ${describe(last, players)}` : 'Tap a score to add a goal'}
        </Txt>
        {last ? (
          <Pressable accessibilityRole="button" accessibilityLabel={`Undo ${describe(last, players)}`} hitSlop={10} onPress={() => undoEvent(g.id)} style={styles.undo}>
            <Icon name="undo-variant" size={16} tint={color.onBoard} />
            <Txt v="label" tint={color.onBoard}>
              Undo
            </Txt>
          </Pressable>
        ) : null}
      </View>

      {/* One toolbar for everything else */}
      <View style={styles.toolbar}>
        <Button kind="board" icon="card-outline" label="Card" disabled={onBreak} style={{ flex: 1, paddingHorizontal: space.sm }} onPress={() => setPick({ step: 'card', card: 'yellow' })} />
        <Button kind="board" icon="hand-back-right-outline" label="Save" disabled={onBreak} style={{ flex: 1, paddingHorizontal: space.sm }} onPress={() => setPick({ step: 'save' })} />
        <Button
          kind={reached || over > 0 ? 'light' : 'board'}
          icon="whistle"
          label={lastPeriod || reached ? 'Full time' : 'Half-time'}
          disabled={onBreak}
          style={{ flex: 1.3, paddingHorizontal: space.sm }}
          onPress={whistle}
        />
      </View>

      <Sheet
        dark
        open={pick != null}
        onClose={() => setPick(null)}
        title={
          !pick
            ? ''
            : pick.step === 'scorer'
              ? `Who scored for ${SIDE_NAME[pick.side]}?`
              : pick.step === 'assist'
                ? 'Who set it up?'
                : pick.step === 'save'
                  ? 'Who made the save?'
                  : 'Who gets the card?'
        }>
        <View style={{ padding: space.lg, paddingTop: space.sm, gap: space.md }}>
          {pick?.step === 'card' ? (
            <Segmented
              value={pick.card}
              onChange={(card) => setPick({ step: 'card', card })}
              options={[
                { value: 'yellow', label: 'Yellow' },
                { value: 'red', label: 'Red' },
              ]}
            />
          ) : null}
          {pick?.step === 'scorer' ? (
            <>
              <PlayerGrid
                ids={g.sides[pick.side]}
                players={players}
                side={pick.side}
                onPick={(pid) => (g.sides[pick.side].length > 1 ? setPick({ step: 'assist', side: pick.side, scorerId: pid }) : goal(pick.side, pid))}
              />
              <Button kind="board" label="Not sure who scored" onPress={() => goal(pick.side)} />
            </>
          ) : null}
          {pick?.step === 'assist' ? (
            <>
              <PlayerGrid ids={g.sides[pick.side].filter((p) => p !== pick.scorerId)} players={players} side={pick.side} onPick={(pid) => goal(pick.side, pick.scorerId, pid)} />
              <Button kind="board" label="No assist" onPress={() => goal(pick.side, pick.scorerId)} />
            </>
          ) : null}
          {pick?.step === 'save' || pick?.step === 'card'
            ? (['A', 'B'] as const).map((side) => (
                <View key={side} style={{ gap: space.sm }}>
                  <Txt v="label" tint={color.onBoardDim}>
                    {SIDE_NAME[side]}
                  </Txt>
                  <PlayerGrid
                    ids={g.sides[side]}
                    players={players}
                    side={side}
                    onPick={(pid) => {
                      logEvent(g.id, { type: pick.step === 'save' ? 'save' : pick.card, side: sideOf(pid), playerId: pid });
                      setPick(null);
                    }}
                  />
                </View>
              ))
            : null}
        </View>
      </Sheet>

      <Sheet dark open={log} title="Timeline" onClose={() => setLog(false)}>
        <View style={{ paddingHorizontal: space.lg, gap: space.lg }}>
          <View>
            {[...g.events].reverse().map((e) => (
              <View key={e.id} style={styles.event}>
                <Txt v="label" tint={color.onBoardDim} style={{ width: 52 }}>
                  {eventMinute(e, g.mode)}
                </Txt>
                <Icon name={eventIcon[e.type]} size={18} tint={eventTint(e.type, true)} />
                <Txt tint={color.onBoard} style={{ flex: 1 }}>
                  {describe(e, players)}
                </Txt>
              </View>
            ))}
          </View>
          <Txt v="caption" tint={color.onBoardDim}>
            Everyone following this game sees each update as you make it.
          </Txt>
          <Button
            kind="danger"
            icon="flag-outline"
            label="End the match now"
            onPress={() => {
              setLog(false);
              endGame(g.id);
            }}
          />
        </View>
      </Sheet>
    </View>
  );
}

function Summary({ g }: { g: Game }) {
  const players = useTurfy((s) => s.players);
  const turf = useTurfy((s) => s.turfs[g.turfId]);
  const pickBest = useTurfy((s) => s.pickBest);
  const me = useTurfy(currentUserId);
  const [tab, setTab] = useState<Side>('A');
  const s = score(g);
  const l = lines(g);
  const r = resultFor(g, 'A');
  const winner = r === 'W' ? 'A' : r === 'L' ? 'B' : undefined;
  const involved = g.refereeId === me || g.sides.A.includes(ME_ID) || g.sides.B.includes(ME_ID);
  const all = [...g.sides.A, ...g.sides.B];

  return (
    <Screen
      back
      footer={
        g.refereeId === me ? (
          <>
            <Button kind="secondary" label="Done" style={{ flex: 1 }} onPress={goBack} />
            <Button icon="whistle-outline" label="Play again" style={{ flex: 1.4 }} onPress={() => router.replace({ pathname: '/booking/[id]/setup', params: { id: g.bookingId } })} />
          </>
        ) : undefined
      }>
      <View style={styles.board} accessible accessibilityLabel={`Full time. ${SIDE_NAME.A} ${s.A}, ${SIDE_NAME.B} ${s.B}.`}>
        <Txt v="label" tint={color.onBoardDim} style={{ textAlign: 'center' }}>
          Full time at {turf.name}
        </Txt>
        <View style={styles.scoreLine}>
          <Txt v="headline" tint={color.onBoardDim} style={{ width: 64 }}>
            {SIDE_NAME.A}
          </Txt>
          <Txt v="score" tint={color.onBoard}>
            {s.A} – {s.B}
          </Txt>
          <Txt v="headline" tint={color.onBoardDim} style={{ width: 64, textAlign: 'right' }}>
            {SIDE_NAME.B}
          </Txt>
        </View>
        <Txt v="headline" tint={winner ? color.flood : color.onBoard} style={{ textAlign: 'center' }}>
          {winner ? `${SIDE_NAME[winner]} win` : 'A draw'}
        </Txt>
      </View>

      <Section title="Best on the pitch">
        {g.bestId ? (
          <Card style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
            <Avatar name={players[g.bestId].name} sizePx={48} />
            <View style={{ flex: 1 }}>
              <Txt v="headline">{players[g.bestId].name}</Txt>
              <Txt v="label">Added to their Best on pitch count</Txt>
            </View>
            <Icon name="trophy" tint={color.warn} />
          </Card>
        ) : involved ? (
          <Card style={{ gap: space.md }}>
            <Txt v="dim">Pick one player. It goes on their profile.</Txt>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
              {all.map((pid) => (
                <Chip key={pid} label={firstName(players[pid].name)} onPress={() => pickBest(g.id, pid)} />
              ))}
            </View>
          </Card>
        ) : (
          <Txt v="dim">Not picked yet.</Txt>
        )}
      </Section>

      <Section title="Player stats">
        <Segmented
          value={tab}
          onChange={setTab}
          options={(['A', 'B'] as const).map((side) => ({
            value: side,
            label: `${SIDE_NAME[side]} ${resultFor(g, side) === 'W' ? 'won' : resultFor(g, side) === 'L' ? 'lost' : 'drew'} ${s[side]}–${s[other(side)]}`,
          }))}
        />
        <List>
          {g.sides[tab].map((pid) => {
            const x = l[pid];
            const bits = [
              x.goals && `${x.goals} goal${x.goals > 1 ? 's' : ''}`,
              x.assists && `${x.assists} assist${x.assists > 1 ? 's' : ''}`,
              x.saves && `${x.saves} save${x.saves > 1 ? 's' : ''}`,
              x.yellow && 'yellow card',
              x.red && 'red card',
            ].filter(Boolean) as string[];
            return (
              <ListRow
                key={pid}
                left={<Avatar name={players[pid].name} sizePx={36} />}
                title={players[pid].name}
                subtitle={bits.length ? bits.join(', ') : 'Played'}
                right={g.bestId === pid ? <Pill label="Best" tone="warn" icon="trophy" /> : undefined}
                onPress={() => router.push({ pathname: '/player/[id]', params: { id: pid } })}
              />
            );
          })}
        </List>
        <Txt v="caption">These numbers are on each player’s profile now.</Txt>
      </Section>

      <Section title="Timeline">
        <List>
          {[...g.events].reverse().map((e) => (
            <ListRow
              key={e.id}
              left={
                <Txt v="label" style={{ width: 48 }}>
                  {eventMinute(e, g.mode)}
                </Txt>
              }
              title={<Txt>{describe(e, players)}</Txt>}
              right={<Icon name={eventIcon[e.type]} size={18} tint={eventTint(e.type)} />}
              chevron={false}
            />
          ))}
        </List>
      </Section>
    </Screen>
  );
}

/** Someone following a game another person is refereeing. */
function Spectate({ g }: { g: Game }) {
  const players = useTurfy((s) => s.players);
  const turf = useTurfy((s) => s.turfs[g.turfId]);
  const now = useNow(1000, g.status === 'live' && g.runningSince != null);
  const s = score(g);
  const base = (g.period - 1) * periodMs(g.mode);
  return (
    <Screen back title={turf.name} subtitle={modeLabel(g.mode)}>
      <View style={styles.board}>
        <View style={styles.scoreLine}>
          <Txt v="headline" tint={color.onBoardDim}>
            {SIDE_NAME.A}
          </Txt>
          <Txt v="score" tint={color.onBoard}>
            {s.A} – {s.B}
          </Txt>
          <Txt v="headline" tint={color.onBoardDim}>
            {SIDE_NAME.B}
          </Txt>
        </View>
        <Txt v="numeral" tint={color.flood} style={{ textAlign: 'center' }}>
          {mmss(base + clockMs(g, now))}
        </Txt>
      </View>
      <List>
        {[...g.events].reverse().map((e) => (
          <ListRow
            key={e.id}
            left={
              <Txt v="label" style={{ width: 48 }}>
                {eventMinute(e, g.mode)}
              </Txt>
            }
            title={<Txt>{describe(e, players)}</Txt>}
            chevron={false}
          />
        ))}
      </List>
    </Screen>
  );
}

export default function GameScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const g = useTurfy((s) => s.games[id]);
  const me = useTurfy(currentUserId);
  if (!g) {
    return (
      <Screen back title="Game not found">
        <Txt v="dim">It may have been recorded on another phone.</Txt>
      </Screen>
    );
  }
  if (g.status === 'finished') return <Summary g={g} />;
  if (g.refereeId === me) return <Referee g={g} />;
  return <Spectate g={g} />;
}

const styles = StyleSheet.create({
  ref: { flex: 1, backgroundColor: color.board, paddingHorizontal: space.lg, gap: space.lg },
  refTop: { flexDirection: 'row', alignItems: 'center', marginHorizontal: -space.sm },
  clockBlock: { alignItems: 'center', gap: 2 },
  playPause: {
    alignSelf: 'center',
    width: 76,
    height: 76,
    borderRadius: 38,
    backgroundColor: color.boardRaised,
    borderWidth: 1,
    borderColor: color.boardLine,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tiles: { flexDirection: 'row', gap: space.md, flex: 1, maxHeight: 260 },
  tile: {
    flex: 1,
    borderRadius: radius.card + 4,
    backgroundColor: color.boardRaised,
    borderWidth: 2,
    borderColor: color.boardLine,
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.xs,
    padding: space.md,
  },
  addGoal: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: space.md, paddingVertical: 4, borderRadius: radius.pill, backgroundColor: color.boardLine },
  lastRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 32 },
  undo: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: space.md, paddingVertical: 6, borderRadius: radius.pill, borderWidth: 1, borderColor: color.boardLine },
  toolbar: { flexDirection: 'row', gap: space.sm },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  pick: {
    width: '48.5%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    minHeight: 56,
    paddingHorizontal: space.md,
    borderRadius: radius.md,
    backgroundColor: color.boardRaised,
    borderWidth: 1,
    borderColor: color.boardLine,
  },
  event: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.md, borderBottomWidth: 1, borderBottomColor: color.boardLine },
  board: { backgroundColor: color.board, borderRadius: radius.card + 4, padding: space.lg, gap: space.sm },
  scoreLine: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
});
