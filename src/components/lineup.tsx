/**
 * Manage your team: both sides on a pitch, laid out by position. LineUp deals
 * out positions, numbers and kits; the organiser rearranges anyone on their
 * side, and every player can change their own position and number. Works the
 * same on a draft before booking and on a real game after.
 */
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { formation, kitInk, kitName, type LineupGame } from '@/booking/rules';
import type { Position, Side, Spot } from '@/data/types';
import { positionName } from '@/data/rating';
import { useLineUp } from '@/store/useLineUp';
import { themed } from '@/theme/scheme';
import { color, font, KITS, look, radius, space } from '@/theme/tokens';

import { frosted } from './glass';
import { Button, Icon, Sheet, tap, Txt } from './ui';

const ROWS: Position[] = ['FWD', 'MID', 'DEF', 'GK'];
const SHORT: Record<Position, string> = { GK: 'GK', DEF: 'DEF', MID: 'MID', FWD: 'FWD' };

type Patch = { position?: Position; shirt?: number; side?: Side };
type Outcome = string | null | void;

export type LineupProps = {
  game: LineupGame;
  me: string;
  sideName: (s: Side) => string;
  /** Whether you arrange this side. */
  canLead: (s: Side) => boolean;
  onSpot: (playerId: string, patch: Patch) => Outcome | Promise<Outcome>;
  onKit: (side: Side, hex: string) => Outcome | Promise<Outcome>;
  onShuffle: () => Outcome | Promise<Outcome>;
};

function Token({ spot, kit, selected, me, onPress }: { spot: Spot; kit: string; selected: boolean; me: boolean; onPress: () => void }) {
  const p = useLineUp((s) => s.players[spot.playerId]);
  const name = me ? 'You' : (p?.name.split(' ')[0] ?? 'Player');
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      accessibilityLabel={`${me ? 'You' : (p?.name ?? 'Player')}, ${positionName[spot.position ?? 'MID']}, number ${spot.shirt ?? ''}`}
      onPress={() => {
        tap();
        onPress();
      }}
      style={({ pressed }) => [styles.token, pressed && { transform: [{ scale: 0.95 }] }]}>
      <View style={[styles.shirt, { backgroundColor: kit }, selected && styles.shirtOn, me && !selected && styles.shirtMe]}>
        <Txt style={[styles.num, { color: kitInk(kit) }]}>{spot.shirt ?? ''}</Txt>
      </View>
      <Txt v="caption" tint={color.onBoard} numberOfLines={1} style={styles.tokenName}>
        {name}
      </Txt>
    </Pressable>
  );
}

function Open({ position }: { position: Position }) {
  return (
    <View style={styles.token} accessible accessibilityLabel={`Open ${positionName[position]} spot`}>
      <View style={[styles.shirt, styles.shirtOpen]}>
        <Icon name="plus" size={16} tint={color.onBoardDim} />
      </View>
      <Txt v="caption" tint={color.onBoardDim} style={styles.tokenName}>
        {SHORT[position]}
      </Txt>
    </View>
  );
}

/** One half of the pitch. Side A plays up from the bottom, side B down from the top. */
function Half({ game, side, me, selected, onSelect, name }: { game: LineupGame; side: Side; me: string; selected: string | null; onSelect: (id: string) => void; name: string }) {
  const kit = game.kits?.[side] ?? KITS[0].hex;
  const spots = game.spots.filter((s) => s.side === side);
  // Formation slots nobody fills yet show as open spots in their row.
  const open = [...formation(game.perSide)];
  for (const s of spots) {
    const i = open.indexOf(s.position ?? 'MID');
    if (i >= 0) open.splice(i, 1);
  }
  const rows = side === 'A' ? ROWS : [...ROWS].reverse();
  const label = (
    <View style={styles.halfLabel}>
      <View style={[styles.kitDot, { backgroundColor: kit }]} />
      <Txt v="label" tint={color.onBoard} style={{ fontFamily: font.bodySemi }} numberOfLines={1}>
        {name}
      </Txt>
      <Txt v="caption" tint={color.onBoardDim}>
        {spots.length}/{game.perSide}
      </Txt>
    </View>
  );
  return (
    <View style={styles.half}>
      {side === 'B' ? label : null}
      {rows.map((pos) => {
        const here = spots.filter((s) => (s.position ?? 'MID') === pos).sort((a, b) => (a.shirt ?? 0) - (b.shirt ?? 0));
        const gaps = open.filter((p) => p === pos);
        if (!here.length && !gaps.length) return null;
        return (
          <View key={pos} style={styles.row}>
            {here.map((s) => (
              <Token key={s.playerId} spot={s} kit={kit} me={s.playerId === me} selected={selected === s.playerId} onPress={() => onSelect(s.playerId)} />
            ))}
            {gaps.map((p, i) => (
              <Open key={`${p}-${i}`} position={p} />
            ))}
          </View>
        );
      })}
      {side === 'A' ? label : null}
    </View>
  );
}

function Swatches({ value, other, onPick }: { value: string; other: string; onPick: (hex: string) => void }) {
  return (
    <View style={styles.swatches} accessibilityRole="radiogroup">
      {KITS.map((k) => {
        const on = k.hex.toLowerCase() === value.toLowerCase();
        const taken = k.hex.toLowerCase() === other.toLowerCase();
        return (
          <Pressable
            key={k.id}
            disabled={taken}
            accessibilityRole="radio"
            accessibilityState={{ selected: on, disabled: taken }}
            accessibilityLabel={`${k.name}${taken ? ', the other side wears it' : ''}`}
            onPress={() => {
              tap();
              onPick(k.hex);
            }}
            hitSlop={4}
            style={[styles.swatch, { backgroundColor: k.hex }, on && styles.swatchOn, taken && { opacity: 0.25 }]}>
            {on ? <Icon name="check" size={16} tint={kitInk(k.hex)} /> : null}
          </Pressable>
        );
      })}
    </View>
  );
}

function Editor({ game, spot, me, canLead, onSpot, sideName }: { game: LineupGame; spot: Spot; me: string; canLead: (s: Side) => boolean; onSpot: LineupProps['onSpot']; sideName: (s: Side) => string }) {
  const p = useLineUp((s) => s.players[spot.playerId]);
  const toast = useLineUp((s) => s.showToast);
  const lead = canLead(spot.side);
  const mine = spot.playerId === me;
  const edit = lead || mine;
  const other: Side = spot.side === 'A' ? 'B' : 'A';
  const canMove = game.kind === 'squad' && lead && canLead(other);
  const run = async (patch: Patch) => {
    const err = await onSpot(spot.playerId, patch);
    if (err) toast(err);
  };
  const shirt = spot.shirt ?? 0;
  return (
    <View style={[styles.editor, frosted()]}>
      <View style={styles.editorHead}>
        <View style={[styles.shirt, { backgroundColor: game.kits?.[spot.side] ?? KITS[0].hex }]}>
          <Txt style={[styles.num, { color: kitInk(game.kits?.[spot.side] ?? KITS[0].hex) }]}>{spot.shirt}</Txt>
        </View>
        <View style={{ flex: 1 }}>
          <Txt v="headline">{mine ? 'You' : (p?.name ?? 'Player')}</Txt>
          <Txt v="caption">
            {sideName(spot.side)}
            {p?.position ? `, usually ${positionName[p.position].toLowerCase()}` : ''}
          </Txt>
        </View>
      </View>
      {edit ? (
        <>
          <View style={styles.posRow} accessibilityRole="radiogroup" accessibilityLabel="Position">
            {(['GK', 'DEF', 'MID', 'FWD'] as Position[]).map((pos) => {
              const on = spot.position === pos;
              return (
                <Pressable
                  key={pos}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: on }}
                  accessibilityLabel={positionName[pos]}
                  onPress={() => {
                    tap();
                    void run({ position: pos });
                  }}
                  style={[styles.pos, frosted(), on && { backgroundColor: look.pick, borderColor: look.pick }]}>
                  <Txt v="label" tint={on ? look.onPick : color.ink} style={{ fontFamily: font.bodySemi }}>
                    {positionName[pos]}
                  </Txt>
                </Pressable>
              );
            })}
          </View>
          <View style={styles.numRow}>
            <Txt v="label" tint={color.ink} style={{ flex: 1, fontFamily: font.bodySemi }}>
              Shirt number
            </Txt>
            <Pressable accessibilityRole="button" accessibilityLabel="Lower number" disabled={shirt <= 1} onPress={() => void run({ shirt: Math.max(1, shirt - 1) })} style={[styles.step, frosted()]}>
              <Icon name="minus" size={18} tint={color.ink} />
            </Pressable>
            <Txt style={styles.bigNum} accessibilityLiveRegion="polite">
              {shirt}
            </Txt>
            <Pressable accessibilityRole="button" accessibilityLabel="Higher number" disabled={shirt >= 99} onPress={() => void run({ shirt: Math.min(99, shirt + 1) })} style={[styles.step, frosted()]}>
              <Icon name="plus" size={18} tint={color.ink} />
            </Pressable>
          </View>
          <Txt v="caption">A number someone else on the side wears is swapped with them.</Txt>
          {canMove ? <Button compact kind="secondary" icon="swap-horizontal" label={`Move to ${sideName(other)}`} onPress={() => void run({ side: other })} /> : null}
        </>
      ) : (
        <Txt v="label">The organiser arranges this side. {mine ? '' : 'Each player can change their own position and number.'}</Txt>
      )}
    </View>
  );
}

/** The lineup itself, for a sheet or a screen. */
export function LineupBoard({ game, me, sideName, canLead, onSpot, onKit, onShuffle }: LineupProps) {
  const toast = useLineUp((s) => s.showToast);
  const [selected, setSelected] = useState<string | null>(null);
  const spot = game.spots.find((s) => s.playerId === selected);
  const kits = game.kits ?? { A: KITS[0].hex, B: KITS[5].hex };
  const leads = (['A', 'B'] as Side[]).filter(canLead);
  return (
    <View style={{ gap: space.md }}>
      <Txt v="dim">LineUp dealt out positions, numbers and kits. Tap a player to change theirs{leads.length ? '' : ', or your own'}.</Txt>
      <View style={styles.pitch} accessibilityLabel="The pitch">
        <View style={styles.box} pointerEvents="none" />
        <View style={[styles.box, styles.boxBottom]} pointerEvents="none" />
        <Half game={game} side="B" me={me} selected={selected} onSelect={setSelected} name={sideName('B')} />
        <View style={styles.halfway} pointerEvents="none">
          <View style={styles.circle} />
        </View>
        <Half game={game} side="A" me={me} selected={selected} onSelect={setSelected} name={sideName('A')} />
      </View>
      {spot ? <Editor game={game} spot={spot} me={me} canLead={canLead} onSpot={onSpot} sideName={sideName} /> : null}
      {leads.map((s) => (
        <View key={s} style={{ gap: space.sm }}>
          <Txt v="label" tint={color.ink} style={{ fontFamily: font.bodySemi }}>
            {sideName(s)} kit: {kitName(kits[s])}
          </Txt>
          <Swatches
            value={kits[s]}
            other={kits[s === 'A' ? 'B' : 'A']}
            onPick={async (hex) => {
              const err = await onKit(s, hex);
              if (err) toast(err);
            }}
          />
        </View>
      ))}
      {leads.length ? (
        <Button
          kind="secondary"
          icon="refresh"
          label="Shuffle the lineup"
          accessibilityHint={game.kind === 'squad' ? 'Deals out sides, positions and numbers again' : 'Deals out your side’s positions and numbers again'}
          onPress={async () => {
            setSelected(null);
            const err = await onShuffle();
            if (err) toast(err);
            else tap('success');
          }}
        />
      ) : null}
    </View>
  );
}

export function LineupSheet({ open, onClose, ...props }: LineupProps & { open: boolean; onClose: () => void }) {
  return (
    <Sheet open={open} title="Manage your team" onClose={onClose}>
      <View style={{ padding: space.lg }}>
        <LineupBoard {...props} />
      </View>
    </Sheet>
  );
}

/** A side's name: the team for a Kickoff, otherwise its kit colour. */
export const sideNameFor = (game: LineupGame, teamName: (id?: string) => string | undefined) => (s: Side) =>
  game.kind === 'kickoff' ? (teamName(s === 'A' ? game.teamId : game.teamB) ?? (s === 'B' ? 'Opponents' : 'Your side')) : `${kitName(game.kits?.[s])} side`;

const styles = themed(() =>
  StyleSheet.create({
    pitch: { borderRadius: radius.card, backgroundColor: color.board, borderWidth: 1.5, borderColor: 'rgba(198, 244, 50, 0.28)', paddingVertical: space.md, overflow: 'hidden' },
    box: { position: 'absolute', top: -1, left: '28%', right: '28%', height: 56, borderWidth: 1.5, borderColor: 'rgba(198, 244, 50, 0.22)', borderTopWidth: 0 },
    boxBottom: { top: undefined, bottom: -1, borderTopWidth: 1.5, borderBottomWidth: 0 },
    halfway: { height: 1.5, backgroundColor: 'rgba(198, 244, 50, 0.28)', marginVertical: space.md, alignItems: 'center', justifyContent: 'center' },
    circle: { width: 8, height: 8, borderRadius: 4, backgroundColor: 'rgba(198, 244, 50, 0.5)' },
    half: { gap: space.sm, paddingHorizontal: space.sm },
    halfLabel: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
    kitDot: { width: 12, height: 12, borderRadius: 6, borderWidth: 1, borderColor: 'rgba(255,255,255,0.4)' },
    row: { flexDirection: 'row', justifyContent: 'center', gap: space.sm },
    token: { width: 64, alignItems: 'center', gap: 2, minHeight: 64 },
    shirt: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: 'rgba(255,255,255,0.18)' },
    shirtOn: { borderColor: '#C6F432', borderWidth: 3, transform: [{ scale: 1.08 }] },
    shirtMe: { borderColor: '#FFFFFF' },
    shirtOpen: { backgroundColor: 'transparent', borderStyle: 'dashed', borderColor: 'rgba(255,255,255,0.3)' },
    num: { fontFamily: font.display, fontSize: 20, lineHeight: 24 },
    tokenName: { maxWidth: 64, textAlign: 'center' },
    editor: { gap: space.md, padding: space.md, borderRadius: radius.card, backgroundColor: color.glass, borderWidth: 1, borderColor: look.edge },
    editorHead: { flexDirection: 'row', alignItems: 'center', gap: space.md },
    posRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
    pos: { flexGrow: 1, minHeight: 44, paddingHorizontal: space.md, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill, backgroundColor: color.glass, borderWidth: 1, borderColor: look.edge },
    numRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
    step: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: color.glass, borderWidth: 1, borderColor: look.edge },
    bigNum: { minWidth: 40, textAlign: 'center', fontFamily: font.display, fontSize: 28, lineHeight: 32, color: color.ink, fontVariant: ['tabular-nums'] },
    swatches: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
    swatch: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: color.lineStrong },
    swatchOn: { borderWidth: 3, borderColor: color.accent },
  }),
);
