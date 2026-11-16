import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar, Button, Card, Chip, firstName, goBack, Icon, IconButton, KitSwatch, List, ListRow, Pill, Screen, Section, Segmented, Sheet, tap, Txt, type IconName } from '@/components/ui';
import { clockMs, eventMinute, lines, mmss, modeLabel, other, periodMs, periodName, periods, resultFor, score, sideKit, sideName } from '@/data/game';
import type { EventDetail, Game, GameEvent, Player, Side } from '@/data/types';
import { useNow } from '@/hooks/useNow';
import { currentUserId, ME_ID, useLineUp } from '@/store/useLineUp';
import { themed } from '@/theme/scheme';
import { color, radius, space } from '@/theme/tokens';

const eventIcon: Record<GameEvent['type'], IconName> = {
  goal: 'soccer',
  save: 'hand-back-right-outline',
  yellow: 'card',
  red: 'card',
  foul: 'alert-octagon-outline',
  sub: 'swap-horizontal',
  kickoff: 'whistle-outline',
  halftime: 'whistle-outline',
  fulltime: 'whistle',
};
const eventTint = (t: GameEvent['type'], dark?: boolean) =>
  t === 'goal' ? (dark ? color.flood : color.go) : t === 'yellow' ? color.yellowCard : t === 'red' ? color.live : dark ? color.onBoardDim : color.inkFaint;

const restart: Record<'free_kick' | 'penalty_kick' | 'advantage', string> = { free_kick: 'free kick', penalty_kick: 'penalty', advantage: 'advantage played' };

function describe(e: GameEvent, g: Game, players: Record<string, Player>) {
  const side = e.side ? sideName(g, e.side) : '';
  const who = e.playerId ? players[e.playerId]?.name : undefined;
  switch (e.type) {
    case 'goal':
      if (e.detail === 'own_goal') return `Own goal by ${who ?? 'a player'}, ${side} score`;
      return `${e.detail === 'penalty' ? 'Penalty' : 'Goal'}, ${who ?? side}${e.assistId ? ` (${firstName(players[e.assistId]?.name)})` : ''}`;
    case 'save':
      return `Save, ${who ?? side}`;
    case 'yellow':
      return `Yellow card, ${who ?? side}`;
    case 'red':
      return e.detail === 'second_yellow' ? `Second yellow, ${who ?? side} is sent off` : `Red card, ${who ?? side}`;
    case 'foul': {
      const on = e.victimId ? ` on ${firstName(players[e.victimId]?.name)}` : '';
      const r = e.detail && e.detail in restart ? `, ${restart[e.detail as keyof typeof restart]}` : '';
      return `Foul by ${who ?? side}${on}${r}`;
    }
    case 'sub':
      return `${side} sub: ${firstName(e.inId ? players[e.inId]?.name : '')} on, ${firstName(who)} off`;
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
  const toast = useLineUp((s) => s.showToast);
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

type GoalKind = 'open' | 'penalty' | 'own';
type Restart = 'free_kick' | 'penalty_kick' | 'advantage';
type Pick =
  | { step: 'scorer'; side: Side; kind: GoalKind }
  | { step: 'assist'; side: Side; scorerId?: string; kind: GoalKind }
  | { step: 'save' }
  | { step: 'card'; card: 'yellow' | 'red' }
  | { step: 'foul'; restart: Restart }
  | { step: 'victim'; restart: Restart; foulerId: string }
  | { step: 'foul-card'; restart: Restart; foulerId: string; victimId?: string }
  | { step: 'sub-off'; side: Side }
  | { step: 'sub-on'; side: Side; offId: string };

/** Big name buttons, two to a row, for picking a player quickly with a thumb. */
function PlayerGrid({ ids, players, kit, onPick }: { ids: string[]; players: Record<string, Player>; kit?: string; onPick: (id: string) => void }) {
  if (!ids.length) {
    return (
      <Txt v="label" tint={color.onBoardDim}>
        No one to pick here.
      </Txt>
    );
  }
  return (
    <View style={styles.grid}>
      {ids.map((pid) => (
        <Pressable
          key={pid}
          accessibilityRole="button"
          accessibilityLabel={players[pid]?.name}
          onPress={() => {
            tap();
            onPick(pid);
          }}
          style={({ pressed }) => [styles.pick, pressed && { backgroundColor: color.boardLine }]}>
          {kit ? <KitSwatch kit={kit} sizePx={12} /> : null}
          <Txt v="headline" tint={color.onBoard} numberOfLines={1} style={{ flex: 1 }}>
            {firstName(players[pid]?.name)}
          </Txt>
          <Txt v="caption" tint={color.onBoardDim}>
            {players[pid]?.position}
          </Txt>
        </Pressable>
      ))}
    </View>
  );
}

/** A small board button in the toolbar: icon over label. */
function Tool({ icon, label, onPress, disabled }: { icon: IconName; label: string; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={() => {
        tap();
        onPress();
      }}
      style={({ pressed }) => [styles.tool, pressed && { backgroundColor: color.boardLine }, disabled && { opacity: 0.4 }]}>
      <Icon name={icon} size={22} tint={color.onBoard} />
      <Txt v="caption" tint={color.onBoard}>
        {label}
      </Txt>
    </Pressable>
  );
}

function Referee({ g }: { g: Game }) {
  const players = useLineUp((s) => s.players);
  const turf = useLineUp((s) => s.turfs[g.turfId]);
  const booking = useLineUp((s) => (g.bookingId ? s.bookings[g.bookingId] : undefined));
  const team = useLineUp((s) => s.teams);
  const toggleClock = useLineUp((s) => s.toggleClock);
  const logEvent = useLineUp((s) => s.logEvent);
  const undoEvent = useLineUp((s) => s.undoEvent);
  const endPeriod = useLineUp((s) => s.endPeriod);
  const startNextPeriod = useLineUp((s) => s.startNextPeriod);
  const endGame = useLineUp((s) => s.endGame);
  const toast = useLineUp((s) => s.showToast);
  const match = useLineUp((s) => (g.matchId ? s.matches[g.matchId] : undefined));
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
  const last = [...g.events].reverse().find((e) => !['kickoff', 'halftime', 'fulltime'].includes(e.type));
  const sideOf = (pid: string): Side => (g.sides.A.includes(pid) ? 'A' : 'B');
  // Who can come on: the booking's arrivals, or the squad, not already playing.
  const pool = booking ? [...new Set([...booking.checkedInIds, ...booking.rosterIds])] : match ? [...(team[match.homeId]?.memberIds ?? []), ...(team[match.awayId]?.memberIds ?? [])] : [];
  const bench = pool.filter((p) => !g.sides.A.includes(p) && !g.sides.B.includes(p));
  const sentOff = (pid: string) => g.events.some((e) => e.type === 'red' && e.playerId === pid);

  const whistle = () => {
    tap('success');
    if (lastPeriod || reached) endGame(g.id);
    else endPeriod(g.id);
  };

  const goal = (side: Side, kind: GoalKind, scorerId?: string, assistId?: string) => {
    const detail: EventDetail | undefined = kind === 'penalty' ? 'penalty' : kind === 'own' ? 'own_goal' : undefined;
    logEvent(g.id, { type: 'goal', side, playerId: scorerId, assistId, detail });
    setPick(null);
    tap('success');
    const next = s[side] + 1;
    const who = scorerId ? firstName(players[scorerId]?.name) : sideName(g, side);
    toast(`${kind === 'own' ? `Own goal by ${who}` : `${who} scores`}. ${sideName(g, 'A')} ${side === 'A' ? next : s.A}–${side === 'B' ? next : s.B} ${sideName(g, 'B')}`);
  };

  const foul = (restartKind: Restart, foulerId: string, victimId: string | undefined, card: 'none' | 'yellow' | 'red') => {
    const side = sideOf(foulerId);
    logEvent(g.id, { type: 'foul', side, playerId: foulerId, victimId, detail: restartKind });
    if (card !== 'none') {
      const second = card === 'yellow' && g.events.some((e) => e.type === 'yellow' && e.playerId === foulerId);
      logEvent(g.id, { type: card, side, playerId: foulerId });
      if (second) toast(`Second yellow. ${firstName(players[foulerId]?.name)} is sent off`);
    }
    setPick(null);
    tap('success');
  };

  const clockTint = onBreak || !running ? color.onBoardDim : over > 0 ? color.live : color.flood;
  const label = onBreak ? 'Half-time' : !running ? `${periodName(g)}, paused` : periodName(g);
  const goalKindPicker = (side: Side, kind: GoalKind) => (
    <Segmented<GoalKind>
      value={kind}
      onChange={(k) => setPick({ step: 'scorer', side, kind: k })}
      options={[
        { value: 'open', label: 'Open play' },
        { value: 'penalty', label: 'Penalty' },
        { value: 'own', label: 'Own goal' },
      ]}
    />
  );

  const title = !pick
    ? ''
    : pick.step === 'scorer'
      ? pick.kind === 'own'
        ? `Own goal for ${sideName(g, pick.side)}. Who put it in?`
        : `Who scored for ${sideName(g, pick.side)}?`
      : pick.step === 'assist'
        ? 'Who set it up?'
        : pick.step === 'save'
          ? 'Who made the save?'
          : pick.step === 'card'
            ? 'Who gets the card?'
            : pick.step === 'foul'
              ? 'Who committed the foul?'
              : pick.step === 'victim'
                ? 'Who was fouled?'
                : pick.step === 'foul-card'
                  ? 'Show a card?'
                  : pick.step === 'sub-off'
                    ? `${sideName(g, pick.side)}: who comes off?`
                    : 'Who comes on?';

  return (
    <View style={[styles.ref, { paddingTop: insets.top + space.sm, paddingBottom: insets.bottom + space.md }]}>
      <StayAwake />
      <View style={styles.refTop}>
        <IconButton icon="close" label="Leave referee mode. The clock keeps running" tint={color.onBoard} onPress={goBack} />
        <View style={{ alignItems: 'center', flex: 1 }}>
          <Txt v="label" tint={color.onBoard} numberOfLines={1}>
            {match ? `${g.teams?.A.name} v ${g.teams?.B.name}` : (turf?.name ?? "Pickup game")}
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
        <Txt v="score" tint={clockTint} style={{ fontSize: 88, lineHeight: 92 }}>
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
            accessibilityLabel={`${sideName(g, side)}, ${s[side]}. Add a goal`}
            onPress={() => {
              tap();
              setPick({ step: 'scorer', side, kind: 'open' });
            }}
            style={({ pressed }) => [
              styles.tile,
              reached === side && { borderColor: color.flood },
              pressed && { backgroundColor: color.boardLine, transform: [{ scale: 0.98 }] },
              onBreak && { opacity: 0.5 },
            ]}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
              <KitSwatch kit={sideKit(g, side)} sizePx={14} />
              <Txt v="headline" tint={color.onBoard} numberOfLines={1}>
                {sideName(g, side)}
              </Txt>
            </View>
            <Txt v="score" tint={color.onBoard} style={{ fontSize: 80, lineHeight: 84 }}>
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
          {reached ? `${sideName(g, reached)} reach ${target}. Blow for full time.` : last ? `${eventMinute(last, g.mode)}  ${describe(last, g, players)}` : 'Tap a score to add a goal'}
        </Txt>
        {last ? (
          <Pressable accessibilityRole="button" accessibilityLabel={`Undo ${describe(last, g, players)}`} hitSlop={10} onPress={() => undoEvent(g.id)} style={styles.undo}>
            <Icon name="undo-variant" size={16} tint={color.onBoard} />
            <Txt v="label" tint={color.onBoard}>
              Undo
            </Txt>
          </Pressable>
        ) : null}
      </View>

      {/* Everything else a referee logs, then the whistle */}
      <View style={styles.toolbar}>
        <Tool icon="alert-octagon-outline" label="Foul" disabled={onBreak} onPress={() => setPick({ step: 'foul', restart: 'free_kick' })} />
        <Tool icon="card-outline" label="Card" disabled={onBreak} onPress={() => setPick({ step: 'card', card: 'yellow' })} />
        <Tool icon="swap-horizontal" label="Sub" onPress={() => setPick({ step: 'sub-off', side: 'A' })} />
        <Tool icon="hand-back-right-outline" label="Save" disabled={onBreak} onPress={() => setPick({ step: 'save' })} />
      </View>
      <Button kind={reached || over > 0 ? 'light' : 'board'} icon="whistle" label={lastPeriod || reached ? 'Blow for full time' : 'Blow for half-time'} disabled={onBreak} onPress={whistle} />

      <Sheet dark open={pick != null} onClose={() => setPick(null)} title={title}>
        <View style={{ padding: space.lg, paddingTop: space.sm, gap: space.md }}>
          {pick?.step === 'scorer' ? (
            <>
              {goalKindPicker(pick.side, pick.kind)}
              <PlayerGrid
                ids={(pick.kind === 'own' ? g.sides[other(pick.side)] : g.sides[pick.side]).filter((p) => !sentOff(p))}
                players={players}
                kit={sideKit(g, pick.kind === 'own' ? other(pick.side) : pick.side)}
                onPick={(pid) =>
                  pick.kind === 'open' && g.sides[pick.side].length > 1 ? setPick({ step: 'assist', side: pick.side, scorerId: pid, kind: pick.kind }) : goal(pick.side, pick.kind, pid)
                }
              />
              <Button kind="board" label="Not sure who scored" onPress={() => goal(pick.side, pick.kind)} />
            </>
          ) : null}
          {pick?.step === 'assist' ? (
            <>
              <PlayerGrid ids={g.sides[pick.side].filter((p) => p !== pick.scorerId && !sentOff(p))} players={players} kit={sideKit(g, pick.side)} onPick={(pid) => goal(pick.side, pick.kind, pick.scorerId, pid)} />
              <Button kind="board" label="No assist" onPress={() => goal(pick.side, pick.kind, pick.scorerId)} />
            </>
          ) : null}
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
          {pick?.step === 'foul' ? (
            <Segmented<Restart>
              value={pick.restart}
              onChange={(r) => setPick({ step: 'foul', restart: r })}
              options={[
                { value: 'free_kick', label: 'Free kick' },
                { value: 'penalty_kick', label: 'Penalty' },
                { value: 'advantage', label: 'Advantage' },
              ]}
            />
          ) : null}
          {pick?.step === 'save' || pick?.step === 'card' || pick?.step === 'foul'
            ? (['A', 'B'] as const).map((side) => (
                <View key={side} style={{ gap: space.sm }}>
                  <Txt v="label" tint={color.onBoardDim}>
                    {sideName(g, side)}
                  </Txt>
                  <PlayerGrid
                    ids={g.sides[side].filter((p) => !sentOff(p))}
                    players={players}
                    kit={sideKit(g, side)}
                    onPick={(pid) => {
                      if (pick.step === 'foul') return setPick({ step: 'victim', restart: pick.restart, foulerId: pid });
                      if (pick.step === 'card' && pick.card === 'yellow' && g.events.some((e) => e.type === 'yellow' && e.playerId === pid)) {
                        toast(`Second yellow. ${firstName(players[pid]?.name)} is sent off`);
                      }
                      logEvent(g.id, { type: pick.step === 'save' ? 'save' : pick.card, side: sideOf(pid), playerId: pid });
                      setPick(null);
                    }}
                  />
                </View>
              ))
            : null}
          {pick?.step === 'victim' ? (
            <>
              <PlayerGrid
                ids={g.sides[other(sideOf(pick.foulerId))]}
                players={players}
                kit={sideKit(g, other(sideOf(pick.foulerId)))}
                onPick={(pid) => setPick({ step: 'foul-card', restart: pick.restart, foulerId: pick.foulerId, victimId: pid })}
              />
              <Button kind="board" label="Skip" onPress={() => setPick({ step: 'foul-card', restart: pick.restart, foulerId: pick.foulerId })} />
            </>
          ) : null}
          {pick?.step === 'foul-card' ? (
            <View style={{ gap: space.sm }}>
              <Txt v="label" tint={color.onBoardDim}>
                Foul by {players[pick.foulerId]?.name}
                {pick.victimId ? ` on ${firstName(players[pick.victimId]?.name)}` : ''}, {restart[pick.restart]}.
              </Txt>
              <Button kind="board" label="No card" onPress={() => foul(pick.restart, pick.foulerId, pick.victimId, 'none')} />
              <Button kind="board" icon="card" label="Yellow card" onPress={() => foul(pick.restart, pick.foulerId, pick.victimId, 'yellow')} />
              <Button kind="danger" icon="card" label="Red card" onPress={() => foul(pick.restart, pick.foulerId, pick.victimId, 'red')} />
            </View>
          ) : null}
          {pick?.step === 'sub-off' ? (
            <>
              <Segmented<Side>
                value={pick.side}
                onChange={(side) => setPick({ step: 'sub-off', side })}
                options={[
                  { value: 'A', label: sideName(g, 'A') },
                  { value: 'B', label: sideName(g, 'B') },
                ]}
              />
              <PlayerGrid ids={g.sides[pick.side].filter((p) => !sentOff(p))} players={players} kit={sideKit(g, pick.side)} onPick={(pid) => setPick({ step: 'sub-on', side: pick.side, offId: pid })} />
            </>
          ) : null}
          {pick?.step === 'sub-on' ? (
            <>
              <PlayerGrid
                ids={bench}
                players={players}
                kit={sideKit(g, pick.side)}
                onPick={(pid) => {
                  logEvent(g.id, { type: 'sub', side: pick.side, playerId: pick.offId, inId: pid });
                  setPick(null);
                  tap('success');
                }}
              />
              {!bench.length ? (
                <Txt v="caption" tint={color.onBoardDim}>
                  Everyone who turned up is already playing. Add arrivals on the booking screen.
                </Txt>
              ) : null}
            </>
          ) : null}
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
                  {describe(e, g, players)}
                </Txt>
              </View>
            ))}
          </View>
          <Txt v="caption" tint={color.onBoardDim}>
            Everyone following this game sees each update as you make it. Players’ stats update once you submit the result and both captains confirm it.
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

/** Where the result is in sign-off, in words. */
function ResultStatus({ g, isRef }: { g: Game; isRef: boolean }) {
  if (g.result === undefined || g.result === 'confirmed') {
    return <Pill label="Confirmed. Stats are live" tone="go" icon="check-decagram" />;
  }
  if (g.result === 'submitted') return <Pill label="Waiting for both captains to confirm" tone="warn" icon="timer-sand" />;
  if (g.result === 'disputed') return <Pill label="Disputed. The turf will review it" tone="live" />;
  return <Pill label={isRef ? 'Check the timeline, then submit' : 'The referee is checking the result'} tone="neutral" icon="clipboard-check-outline" />;
}

function Summary({ g }: { g: Game }) {
  const players = useLineUp((s) => s.players);
  const turf = useLineUp((s) => s.turfs[g.turfId]);
  const pickBest = useLineUp((s) => s.pickBest);
  const submit = useLineUp((s) => s.submitResult);
  const signOff = useLineUp((s) => s.signOffResult);
  const role = useLineUp((s) => s.session?.role);
  const me = useLineUp(currentUserId);
  const match = useLineUp((s) => (g.matchId ? s.matches[g.matchId] : undefined));
  const teams = useLineUp((s) => s.teams);
  const [tab, setTab] = useState<Side>('A');
  const [disputing, setDisputing] = useState(false);
  const [signed, setSigned] = useState(false);
  const s = score(g);
  const l = lines(g);
  const r = resultFor(g, 'A');
  const winner = r === 'W' ? 'A' : r === 'L' ? 'B' : undefined;
  const isRef = g.refereeId === me;
  const involved = isRef || g.sides.A.includes(ME_ID) || g.sides.B.includes(ME_ID);
  const all = [...g.sides.A, ...g.sides.B];
  const live = g.result === undefined || g.result === 'confirmed';

  // Who signs off for a side: in a cup its captain, in a pickup game anyone who played on it.
  const mySide = match
    ? teams[match.homeId]?.captainId === ME_ID
      ? 'A'
      : teams[match.awayId]?.captainId === ME_ID
        ? 'B'
        : undefined
    : g.sides.A.includes(ME_ID)
      ? 'A'
      : g.sides.B.includes(ME_ID)
        ? 'B'
        : undefined;
  const canSignOff = !isRef && !signed && g.result === 'submitted' && !!mySide;

  let footer;
  if (canSignOff && disputing) {
    footer = (
      <>
        <Button kind="secondary" label="Keep it" style={{ flex: 1 }} onPress={() => setDisputing(false)} />
        <Button
          kind="danger"
          icon="flag-outline"
          label="Dispute result"
          style={{ flex: 1.6 }}
          onPress={() => {
            setSigned(true);
            signOff(g.id, 'dispute');
          }}
        />
      </>
    );
  } else if (canSignOff) {
    footer = (
      <>
        <Button kind="secondary" label="Dispute" style={{ flex: 1 }} accessibilityHint="Asks you to confirm, then sends the result to the turf to review" onPress={() => setDisputing(true)} />
        <Button
          icon="check-decagram"
          label={`Confirm ${s.A}–${s.B}`}
          style={{ flex: 1.6 }}
          accessibilityHint={`Signs off the result for ${sideName(g, mySide!)}`}
          onPress={() => {
            tap('success');
            setSigned(true);
            signOff(g.id, 'confirm');
          }}
        />
      </>
    );
  } else if (isRef && g.result === 'pending') {
    footer = (
      <>
        <Button kind="secondary" label="Later" style={{ flex: 1 }} onPress={goBack} />
        <Button icon="send-check" label="Submit result" style={{ flex: 1.6 }} onPress={() => { tap('success'); submit(g.id); }} />
      </>
    );
  } else if (isRef) {
    footer = (
      <>
        <Button kind="secondary" label="Done" style={{ flex: 1 }} onPress={() => (role === 'referee' ? router.replace('/referee') : goBack())} />
        {g.bookingId ? (
          <Button icon="whistle-outline" label="Play again" style={{ flex: 1.4 }} onPress={() => router.replace({ pathname: '/booking/[id]/setup', params: { id: g.bookingId } })} />
        ) : null}
      </>
    );
  }

  return (
    <Screen back footer={footer}>
      <View style={styles.board} accessible accessibilityLabel={`Full time. ${sideName(g, 'A')} ${s.A}, ${sideName(g, 'B')} ${s.B}.`}>
        <Txt v="label" tint={color.onBoardDim} style={{ textAlign: 'center' }}>
          Full time{turf ? ` at ${turf.name}` : ''}
        </Txt>
        <View style={styles.scoreLine}>
          <Txt v="headline" tint={color.onBoardDim} style={{ width: 72 }} numberOfLines={1}>
            {sideName(g, 'A')}
          </Txt>
          <Txt v="score" tint={color.onBoard}>
            {s.A} – {s.B}
          </Txt>
          <Txt v="headline" tint={color.onBoardDim} style={{ width: 72, textAlign: 'right' }} numberOfLines={1}>
            {sideName(g, 'B')}
          </Txt>
        </View>
        <Txt v="headline" tint={winner ? color.flood : color.onBoard} style={{ textAlign: 'center' }}>
          {winner ? `${sideName(g, winner)} win` : 'A draw'}
        </Txt>
      </View>

      <View style={{ alignItems: 'center' }}>
        <ResultStatus g={g} isRef={isRef} />
      </View>
      {canSignOff ? (
        <Txt v="dim" style={{ textAlign: 'center' }}>
          {disputing
            ? 'The turf looks at the referee’s timeline and decides. Stats wait until then.'
            : `Check the score and the timeline below, then sign off for ${sideName(g, mySide!)}. Stats count once both sides confirm.`}
        </Txt>
      ) : null}

      <Section title="Best on the turf">
        {g.bestId ? (
          <Card style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
            <Avatar name={players[g.bestId]?.name ?? '?'} sizePx={48} />
            <View style={{ flex: 1 }}>
              <Txt v="headline">{players[g.bestId]?.name}</Txt>
              <Txt v="label">Added to their Best on the turf count</Txt>
            </View>
            <Icon name="trophy" tint={color.warn} />
          </Card>
        ) : involved ? (
          <Card style={{ gap: space.md }}>
            <Txt v="dim">Pick one player. It goes on their profile.</Txt>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
              {all.map((pid) => (
                <Chip key={pid} label={firstName(players[pid]?.name)} onPress={() => pickBest(g.id, pid)} />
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
            label: `${sideName(g, side)} ${resultFor(g, side) === 'W' ? 'won' : resultFor(g, side) === 'L' ? 'lost' : 'drew'} ${s[side]}–${s[other(side)]}`,
          }))}
        />
        <List>
          {g.sides[tab].map((pid) => {
            const x = l[pid];
            const bits = [
              x.goals && `${x.goals} goal${x.goals > 1 ? 's' : ''}${x.penalties ? ` (${x.penalties} pen)` : ''}`,
              x.assists && `${x.assists} assist${x.assists > 1 ? 's' : ''}`,
              x.saves && `${x.saves} save${x.saves > 1 ? 's' : ''}`,
              x.fouls && `${x.fouls} foul${x.fouls > 1 ? 's' : ''}`,
              x.ownGoals && 'own goal',
              x.yellow && 'yellow card',
              x.red && 'red card',
            ].filter(Boolean) as string[];
            return (
              <ListRow
                key={pid}
                left={<Avatar name={players[pid]?.name ?? '?'} sizePx={36} />}
                title={players[pid]?.name ?? 'Guest'}
                subtitle={bits.length ? bits.join(', ') : 'Played'}
                right={g.bestId === pid ? <Pill label="Best" tone="warn" icon="trophy" /> : undefined}
                onPress={() => router.push({ pathname: '/player/[id]', params: { id: pid } })}
              />
            );
          })}
        </List>
        <Txt v="caption">{live ? 'These numbers are on each player’s card now.' : 'These go onto each player’s card once both captains confirm.'}</Txt>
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
              title={<Txt>{describe(e, g, players)}</Txt>}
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
  const players = useLineUp((s) => s.players);
  const turf = useLineUp((s) => s.turfs[g.turfId]);
  const now = useNow(1000, g.status === 'live' && g.runningSince != null);
  const s = score(g);
  const base = (g.period - 1) * periodMs(g.mode);
  return (
    <Screen back title={turf?.name ?? "Live game"} subtitle={modeLabel(g.mode)}>
      <View style={styles.board}>
        <View style={styles.scoreLine}>
          <Txt v="headline" tint={color.onBoardDim}>
            {sideName(g, 'A')}
          </Txt>
          <Txt v="score" tint={color.onBoard}>
            {s.A} – {s.B}
          </Txt>
          <Txt v="headline" tint={color.onBoardDim}>
            {sideName(g, 'B')}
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
            title={<Txt>{describe(e, g, players)}</Txt>}
            chevron={false}
          />
        ))}
      </List>
    </Screen>
  );
}

export default function GameScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const g = useLineUp((s) => s.games[id]);
  const me = useLineUp(currentUserId);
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

const styles = themed(() =>
  StyleSheet.create({
    ref: { flex: 1, backgroundColor: color.board, paddingHorizontal: space.lg, gap: space.md },
    refTop: { flexDirection: 'row', alignItems: 'center', marginHorizontal: -space.sm },
    clockBlock: { alignItems: 'center', gap: 2 },
    playPause: {
      alignSelf: 'center',
      width: 72,
      height: 72,
      borderRadius: 36,
      backgroundColor: color.boardRaised,
      borderWidth: 1,
      borderColor: color.boardLine,
      alignItems: 'center',
      justifyContent: 'center',
    },
    tiles: { flexDirection: 'row', gap: space.md, flex: 1, maxHeight: 240 },
    tile: {
      flex: 1,
      borderRadius: radius.card,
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
    tool: {
      flex: 1,
      minHeight: 60,
      alignItems: 'center',
      justifyContent: 'center',
      gap: 2,
      borderRadius: radius.md,
      backgroundColor: color.boardRaised,
      borderWidth: 1,
      borderColor: color.boardLine,
    },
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
    board: { backgroundColor: color.board, borderRadius: radius.card, padding: space.lg, gap: space.sm },
    scoreLine: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  }),
);
