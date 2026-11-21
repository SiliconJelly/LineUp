/**
 * The owner's night on a timeline, like a phone calendar. Tap an empty
 * stretch to add a walk-in or block there; hold one of your own and drag to
 * move it; drag the handle on its bottom edge to change how long it runs.
 * Bookings players made stay put, since that's the time they paid for.
 */
import { useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import { GestureDetector, useExclusiveGestures, usePanGesture, useTapGesture } from 'react-native-gesture-handler';

import { type Entry, lengthsFor, timeRange } from '@/booking/timeline';
import { frosted } from '@/components/glass';
import { Icon, tap, Txt, type IconName } from '@/components/ui';
import { themed } from '@/theme/scheme';
import { color, font, look, radius, space } from '@/theme/tokens';

const MIN = 60_000;
/** Points per minute: an hour and a half is about a thumb and a half tall. */
export const PX = 1.25;
const SNAP = 15;
const GUTTER = 44;
/**
 * Phones hold before dragging so a drag never fights the scroll. With a mouse
 * on the web there's nothing to fight: a picked slot drags straight away.
 */
const web = Platform.OS === 'web';
const hold = (selected: boolean, ms: number) => (web && selected ? undefined : ms);

const snap = (minutes: number) => Math.round(minutes / SNAP) * SNAP;
const nearest = (list: number[], v: number) => list.reduce((a, b) => (Math.abs(b - v) < Math.abs(a - v) ? b : a), list[0]);

const ICON: Partial<Record<Entry['source'], IconName>> = {
  walkin: 'walk',
  block: 'cancel',
  calendar: 'google',
  lobby: 'account-multiple-plus-outline',
};

type Place = { start: number; minutes: number };

function EntryBlock({
  e,
  from,
  to,
  now,
  selected,
  clash,
  onPick,
  onMove,
  onDragging,
  price,
}: {
  e: Entry;
  from: number;
  to: number;
  now: number;
  selected: boolean;
  clash: (p: Place) => string | null;
  onPick: () => void;
  onMove: (p: Place) => void;
  onDragging: (on: boolean) => void;
  price?: (minutes: number) => number | undefined;
}) {
  const [drag, setDrag] = useState<Place | null>(null);
  const latest = useRef<Place | null>(null);
  const origin = useRef<Place>({ start: e.start, minutes: e.minutes });
  const lengths = lengthsFor(e.id === 'draft' ? (e.source === 'walkin' ? 'draft-walkin' : 'draft-block') : e.source);

  const preview = (p: Place) => {
    if (latest.current && latest.current.start === p.start && latest.current.minutes === p.minutes) return;
    if (latest.current) tap();
    latest.current = p;
    setDrag(p);
  };
  const begin = () => {
    origin.current = { start: e.start, minutes: e.minutes };
    latest.current = null;
    tap('heavy');
    onPick();
    onDragging(true);
  };
  const finish = (commit: boolean) => {
    onDragging(false);
    const p = latest.current;
    latest.current = null;
    setDrag(null);
    if (commit && p && (p.start !== e.start || p.minutes !== e.minutes)) onMove(p);
  };

  const move = usePanGesture({
    enabled: e.editable,
    activateAfterLongPress: hold(selected, selected ? 120 : 320),
    minDistance: 4,
    runOnJS: true,
    disableReanimated: true,
    onActivate: begin,
    onUpdate: (ev) => {
      const o = origin.current;
      const start = Math.min(Math.max(o.start + snap(ev.translationY / PX) * MIN, from), to - o.minutes * MIN);
      preview({ start, minutes: o.minutes });
    },
    onDeactivate: (ev) => finish(!ev.canceled),
    onFinalize: () => (latest.current ? finish(false) : undefined),
  });
  const pick = useTapGesture({ runOnJS: true, disableReanimated: true, onActivate: onPick });
  const body = useExclusiveGestures(move, pick);

  const resize = usePanGesture({
    enabled: e.editable && selected,
    activateAfterLongPress: hold(true, 60),
    minDistance: 2,
    runOnJS: true,
    disableReanimated: true,
    onActivate: begin,
    onUpdate: (ev) => {
      const o = origin.current;
      const fits = lengths.filter((m) => o.start + m * MIN <= to);
      preview({ start: o.start, minutes: nearest(fits.length ? fits : lengths, o.minutes + ev.translationY / PX) });
    },
    onDeactivate: (ev) => finish(!ev.canceled),
    onFinalize: () => (latest.current ? finish(false) : undefined),
  });

  const at = drag ?? e;
  const top = ((at.start - from) / MIN) * PX;
  const height = at.minutes * PX;
  const past = at.start + at.minutes * MIN <= now;
  const blocked = drag ? clash(drag) : null;
  const draft = e.id === 'draft';
  const tone = draft ? styles.draft : e.state === 'booked' ? styles.booked : e.state === 'held' ? styles.held : styles.blocked;
  const ink = draft || e.state !== 'booked' ? color.ink : color.onAccent;
  const sub = color.inkDim;
  const cost = price?.(at.minutes);
  const icon = ICON[e.source];

  return (
    // The picked slot sits above its neighbours, so its handle is never under the next one.
    <View pointerEvents="box-none" style={[styles.slot, { top, height, zIndex: drag ? 3 : selected ? 2 : 1 }]}>
      <GestureDetector gesture={body}>
        <View
          accessible
          accessibilityRole="button"
          accessibilityState={{ selected }}
          accessibilityLabel={`${e.title}, ${timeRange(at.start, at.minutes)}${e.editable ? '. Hold and drag to move it' : ''}`}
          style={[styles.entry, tone, past && !drag && styles.past, selected && styles.selected, drag && styles.lifted, blocked && styles.clash]}>
          <View style={styles.entryTop}>
            {icon ? <Icon name={icon} size={14} tint={e.state === 'booked' && !draft ? color.onAccent : sub} /> : null}
            <Txt numberOfLines={1} style={[styles.title, { color: ink }]}>
              {e.title}
            </Txt>
          </View>
          {height >= 44 ? (
            <Txt numberOfLines={1} style={[styles.meta, { color: e.state === 'booked' && !draft ? color.onAccent : sub, opacity: e.state === 'booked' && !draft ? 0.75 : 1 }]}>
              {blocked ? `Clashes with ${blocked}` : `${timeRange(at.start, at.minutes)}${cost ? ` · ৳${cost.toLocaleString('en-IN')}` : ''}`}
            </Txt>
          ) : null}
        </View>
      </GestureDetector>
      {e.editable && selected ? (
        <GestureDetector gesture={resize}>
          <View style={styles.handleHit} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <View style={styles.handle} />
          </View>
        </GestureDetector>
      ) : null}
    </View>
  );
}

export function Timeline({
  entries,
  from,
  to,
  now,
  selectedId,
  onSelect,
  onCreate,
  onMove,
  clash,
  onDragging,
  price,
}: {
  entries: Entry[];
  from: number;
  to: number;
  now: number;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  /** A tap on empty time, snapped to the quarter hour. */
  onCreate: (start: number) => void;
  onMove: (e: Entry, p: Place) => void;
  /** The entry it would run into there, by name. */
  clash: (e: Entry, p: Place) => string | null;
  onDragging: (on: boolean) => void;
  price: (e: Entry, minutes: number) => number | undefined;
}) {
  const height = ((to - from) / MIN) * PX;
  const hours: number[] = [];
  for (let t = Math.ceil(from / 3600_000) * 3600_000; t <= to; t += 3600_000) hours.push(t);
  const pastH = Math.min(Math.max(((now - from) / MIN) * PX, 0), height);

  const empty = useTapGesture({
    runOnJS: true,
    disableReanimated: true,
    onActivate: (ev) => {
      const y = Math.max(0, ev.y - 6);
      // The new slot starts a little above the finger, so it lands under it.
      const start = from + snap(y / PX - 30) * MIN;
      const t = from + (y / PX) * MIN;
      const hit = entries.find((x) => x.start <= t && t < x.start + x.minutes * MIN);
      if (hit) return;
      tap();
      onCreate(Math.max(from, start));
    },
  });

  return (
    <View style={[styles.card, frosted()]}>
      <GestureDetector gesture={empty}>
        <View style={{ height: height + 12, paddingTop: 6 }}>
          <View style={[styles.pastWash, { top: 6, height: pastH }]} pointerEvents="none" />
          {hours.map((t) => {
            const y = ((t - from) / MIN) * PX + 6;
            const d = new Date(t);
            const h = d.getHours();
            return (
              <View key={t} pointerEvents="none" style={[styles.hourRow, { top: y }]}>
                <Txt style={styles.hourLabel}>{`${h % 12 === 0 ? 12 : h % 12}${h < 12 ? 'am' : 'pm'}`}</Txt>
                <View style={styles.hourLine} />
              </View>
            );
          })}
          {hours.slice(0, -1).map((t) => (
            <View key={`h${t}`} pointerEvents="none" style={[styles.halfLine, { top: ((t - from) / MIN + 30) * PX + 6 }]} />
          ))}
          <View pointerEvents="box-none" style={[StyleSheet.absoluteFill, { top: 6, left: GUTTER }]}>
            {entries.map((e) => (
              <EntryBlock
                key={e.id}
                e={e}
                from={from}
                to={to}
                now={now}
                selected={selectedId === e.id}
                clash={(p) => clash(e, p)}
                onPick={() => onSelect(e.id)}
                onMove={(p) => onMove(e, p)}
                onDragging={onDragging}
                price={(m) => price(e, m)}
              />
            ))}
          </View>
        </View>
      </GestureDetector>
    </View>
  );
}

export type NightSummary = { key: string; dow: string; dom: number; tonight: boolean; booked: number; open: number };

/** Seven nights across: pick one, and see how full each is at a glance. */
export function NightPicker({ nights, value, onChange }: { nights: NightSummary[]; value: string; onChange: (key: string) => void }) {
  return (
    <View style={styles.nights} accessibilityRole="radiogroup" accessibilityLabel="Night">
      {nights.map((n) => {
        const on = n.key === value;
        const full = Math.min(1, n.booked / Math.max(1, n.open));
        return (
          <Pressable
            key={n.key}
            onPress={() => {
              tap();
              onChange(n.key);
            }}
            accessibilityRole="radio"
            accessibilityState={{ selected: on }}
            accessibilityLabel={`${n.tonight ? 'Tonight' : n.dow} ${n.dom}, ${Math.round(full * 100)} percent booked`}
            style={({ pressed }) => [styles.night, frosted(), on && styles.nightOn, pressed && { transform: [{ scale: 0.96 }] }]}>
            <Txt style={[styles.dow, on && { color: look.onPick }]}>{n.tonight ? 'Tngt' : n.dow}</Txt>
            <Txt style={[styles.dom, on && { color: look.onPick }, !on && n.tonight && { color: color.accent }]}>{n.dom}</Txt>
            <View style={[styles.meter, on && { backgroundColor: 'rgba(127,127,127,0.3)' }]}>
              <View style={[styles.meterFill, { width: `${full * 100}%` }, on && { backgroundColor: look.onPick }]} />
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    card: { borderRadius: radius.card, backgroundColor: color.glass, borderWidth: 1, borderColor: look.edge, paddingHorizontal: space.md, paddingVertical: space.sm, overflow: 'hidden' },
    hourRow: { position: 'absolute', left: 0, right: 0, flexDirection: 'row', alignItems: 'center', height: 0 },
    hourLabel: { width: GUTTER, fontFamily: font.bodyMedium, fontSize: 11, lineHeight: 14, color: color.inkFaint, fontVariant: ['tabular-nums'] },
    hourLine: { flex: 1, height: 1, backgroundColor: color.line },
    halfLine: { position: 'absolute', left: GUTTER, right: 0, height: 1, backgroundColor: color.line, opacity: 0.45 },
    pastWash: { position: 'absolute', left: GUTTER, right: 0, backgroundColor: color.line, borderRadius: 6 },

    slot: { position: 'absolute', left: 0, right: 0, paddingVertical: 1.5 },
    entry: { flex: 1, borderRadius: 10, paddingHorizontal: space.sm, paddingVertical: 5, gap: 1, overflow: 'hidden' },
    entryTop: { flexDirection: 'row', alignItems: 'center', gap: 5 },
    title: { flex: 1, fontFamily: font.bodySemi, fontSize: 14, lineHeight: 18 },
    meta: { fontFamily: font.bodyMedium, fontSize: 12, lineHeight: 16, fontVariant: ['tabular-nums'] },
    booked: { backgroundColor: color.go },
    held: { backgroundColor: color.accentSoft, borderWidth: 1, borderColor: color.accent },
    blocked: { backgroundColor: color.surfaceAlt, borderWidth: 1, borderColor: color.lineStrong },
    draft: { backgroundColor: look.lozenge, borderWidth: 1.5, borderStyle: 'dashed', borderColor: look.pick },
    past: { opacity: 0.45 },
    selected: { borderWidth: 2, borderColor: look.pick },
    lifted: { opacity: 0.92, boxShadow: look.floatShadow },
    clash: { borderWidth: 2, borderColor: color.live },
    handleHit: { position: 'absolute', left: 0, right: 0, bottom: -12, height: 24, alignItems: 'center', justifyContent: 'center' },
    handle: { width: 36, height: 6, borderRadius: 3, backgroundColor: look.pick, borderWidth: 1.5, borderColor: color.bg },

    nights: { flexDirection: 'row', gap: 6 },
    night: { flex: 1, alignItems: 'center', paddingVertical: space.sm, borderRadius: radius.md, backgroundColor: color.glass, borderWidth: 1, borderColor: look.edge, gap: 1 },
    nightOn: { backgroundColor: look.pick, borderColor: look.pick },
    dow: { fontFamily: font.bodyMedium, fontSize: 11, lineHeight: 14, color: color.inkFaint, textTransform: 'uppercase', letterSpacing: 0.4 },
    dom: { fontFamily: font.display, fontSize: 20, lineHeight: 22, color: color.ink, fontVariant: ['tabular-nums'] },
    meter: { width: '60%', height: 3, borderRadius: 2, backgroundColor: color.line, overflow: 'hidden', marginTop: 4 },
    meterFill: { height: 3, borderRadius: 2, backgroundColor: color.go },
  }),
);
