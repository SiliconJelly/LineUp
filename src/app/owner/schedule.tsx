import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';

import { connectCalendar, syncCalendar } from '@/booking/calendar';
import { minutesLabel, nextNights } from '@/booking/rules';
import { clock, endOf, type Entry, lengthsFor, nightEntries, nightWindow, overlaps, timeRange, walkinPrice } from '@/booking/timeline';
import { addTurfBlock, changeTurfBlock, deleteTurfBlock, useTurfLive } from '@/booking/turfBlocks';
import { useBook } from '@/booking/useBook';
import { frosted } from '@/components/glass';
import { NightPicker, Timeline, type NightSummary } from '@/components/timeline';
import { Button, Card, Chip, Field, Icon, IconButton, LiveTag, Screen, Segmented, taka, tap, Txt } from '@/components/ui';
import { nightKey } from '@/data/game';
import type { Turf } from '@/data/types';
import { useNow } from '@/hooks/useNow';
import { useOwner } from '@/hooks/useOwner';
import { useLineUp } from '@/store/useLineUp';
import { themed } from '@/theme/scheme';
import { color, font, look, radius, space } from '@/theme/tokens';

const ago = (t: number, now: number) => {
  const m = Math.round((now - t) / 60_000);
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`;
};

/** Google Calendar: LineUp keeps a calendar for the turf and shares it with you. */
function CalendarCard({ turfId, turfName }: { turfId: string; turfName: string }) {
  const cal = useBook((s) => s.calendars[turfId]);
  const toast = useLineUp((s) => s.showToast);
  const now = useNow(30_000);
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (cal) {
    return (
      <Card style={{ gap: space.md }}>
        <View style={styles.row}>
          <View style={[styles.gIcon, { backgroundColor: color.goSoft }]}>
            <Icon name="calendar-sync-outline" tint={color.go} />
          </View>
          <View style={{ flex: 1 }}>
            <Txt v="headline">Synced with Google Calendar</Txt>
            <Txt v="label">
              Shared with {cal.shareWith}. {cal.syncedAt ? `Last synced ${ago(cal.syncedAt, now)}.` : 'Syncing…'}
            </Txt>
          </View>
        </View>
        <Txt v="label">Every booking shows up there. Anything you add in Google Calendar blocks that time here, so nobody can book it.</Txt>
        <View style={{ flexDirection: 'row', gap: space.sm }}>
          <Button
            compact
            kind="secondary"
            icon="refresh"
            label={busy ? 'Syncing…' : 'Sync now'}
            disabled={busy}
            style={{ flex: 1 }}
            onPress={async () => {
              setBusy(true);
              const r = await syncCalendar(turfId);
              setBusy(false);
              toast('error' in r ? r.error : 'Calendar synced');
            }}
          />
          <Button compact kind="secondary" icon="open-in-app" label="Open" style={{ flex: 1 }} onPress={() => void Linking.openURL(`https://calendar.google.com/calendar/r?cid=${encodeURIComponent(cal.calendarId)}`)} />
        </View>
      </Card>
    );
  }

  return (
    <Card style={{ gap: space.md }}>
      <View style={styles.row}>
        <View style={styles.gIcon}>
          <Icon name="google" tint={color.ink} />
        </View>
        <View style={{ flex: 1 }}>
          <Txt v="headline">Run your schedule in Google Calendar</Txt>
          <Txt v="label">LineUp makes a “{turfName}” calendar and shares it with you. Bookings appear there; block time there and players can’t book it.</Txt>
        </View>
      </View>
      <Field
        label="Your Google email"
        value={email}
        onChangeText={(t) => {
          setEmail(t.trim());
          setError(null);
        }}
        keyboardType="email-address"
        autoCapitalize="none"
        autoComplete="email"
        placeholder="you@gmail.com"
        error={error ?? undefined}
      />
      <Button
        icon="calendar-sync-outline"
        label={busy ? 'Connecting…' : 'Connect Google Calendar'}
        disabled={busy}
        onPress={async () => {
          if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return setError('Enter the Google account email you use for Calendar.');
          setBusy(true);
          const r = await connectCalendar(turfId, email);
          setBusy(false);
          if ('error' in r) return setError(r.error);
          tap('success');
          toast('Calendar shared. Check your Google Calendar');
        }}
      />
    </Card>
  );
}

const MIN = 60_000;
type Draft = { start: number; minutes: number; kind: 'walkin' | 'block'; title: string };
type Place = { start: number; minutes: number };

/** Lengths offered as buttons: a walk-in's slot lengths, or common block lengths. */
const chipsFor = (e: Entry) => (e.source === 'walkin' ? lengthsFor('walkin') : [60, 90, 120, 180]);

function draftEntry(d: Draft, turf: Turf): Entry {
  const walkin = d.kind === 'walkin';
  return {
    id: 'draft',
    source: walkin ? 'walkin' : 'block',
    state: walkin ? 'booked' : 'blocked',
    start: d.start,
    minutes: d.minutes,
    title: d.title.trim() || (walkin ? 'New walk-in' : 'New block'),
    editable: true,
    price: walkin ? walkinPrice(turf, d.minutes) : 0,
  };
}

/** What the owner sees about the slot they tapped: who's on now, what it made, or what's coming. */
function Status({ e, now, onPaid }: { e: Entry; now: number; onPaid: (bookingId: string) => void }) {
  const end = endOf(e);
  if (e.id === 'draft') return null;
  if (e.state === 'blocked') {
    return <Txt v="label">{e.source === 'calendar' ? 'From your Google Calendar. Change it there and it moves here.' : 'Not for sale. Players can’t book this time.'}</Txt>;
  }
  if (e.start <= now && now < end) {
    const left = Math.max(1, Math.round((end - now) / MIN));
    const who =
      e.source === 'walkin'
        ? 'Walk-in on the pitch'
        : e.checkedIn
          ? `${e.checkedIn} ${e.checkedIn === 1 ? 'player' : 'players'} on the pitch`
          : e.players
            ? // Nobody has checked in yet: say who's booked in, not who's on the pitch.
              `${e.players} players booked in${e.seats ? ` of ${e.seats}` : ''}`
            : 'On the pitch now';
    return (
      <View style={{ gap: space.xs }}>
        <View style={styles.row}>
          <LiveTag />
          <Txt v="headline" style={{ flex: 1 }}>
            {who}
          </Txt>
        </View>
        <Txt v="caption">
          Ends at {clock(end)}, {left} min to go{e.checkedIn && e.players ? `. ${e.players - e.checkedIn} on the team sheet not checked in.` : ''}
        </Txt>
      </View>
    );
  }
  if (end <= now) {
    if (e.earned == null) return <Txt v="label">Booked at the desk. Its payment wasn’t taken through LineUp.</Txt>;
    const owed = e.price - e.earned;
    return (
      <View style={{ gap: space.sm }}>
        <View style={styles.earnRow}>
          <Txt style={styles.earned}>{taka(e.earned)}</Txt>
          <Txt v="label">earned</Txt>
        </View>
        {owed > 0 && e.bookingId ? (
          <View style={styles.row}>
            <Txt v="label" tint={color.live} style={{ flex: 1 }}>
              {taka(owed)} still unpaid
            </Txt>
            <Button compact kind="secondary" label="Paid in cash" onPress={() => onPaid(e.bookingId!)} />
          </View>
        ) : null}
      </View>
    );
  }
  const line =
    e.source === 'game' && e.state === 'held'
      ? `${e.players ?? 0} of ${e.seats} players in. ${taka(e.earned ?? 0)} of ${taka(e.price)} paid so far.`
      : e.source === 'game'
        ? `Fully paid in the app: ${taka(e.price)}.`
        : e.source === 'lobby'
          ? `${e.players} of ${e.seats} joined. It books itself when it fills.`
          : e.source === 'walkin'
            ? `${taka(e.price)} at the desk.`
            : e.source === 'desk'
              ? e.earned
                ? `Paid: ${taka(e.price)}.`
                : `${taka(e.price)} due at the desk.`
              : 'Booked at the desk.';
  return <Txt v="label">{line}</Txt>;
}

/**
 * The turf's nights on a timeline. Bookings land as they happen; the owner
 * adds walk-ins and blocks with a tap, and moves or stretches them by hand.
 */
export default function Schedule() {
  const { turf } = useOwner();
  const games = useBook((s) => s.games);
  const blocks = useBook((s) => s.blocks);
  const bookings = useLineUp((s) => s.bookings);
  const lobbies = useLineUp((s) => s.lobbies);
  const teams = useLineUp((s) => s.teams);
  const players = useLineUp((s) => s.players);
  const markPaid = useLineUp((s) => s.markBookingPaid);
  const toast = useLineUp((s) => s.showToast);
  const now = useNow(30_000);
  const [date, setDate] = useState(() => nightKey());
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [dragging, setDragging] = useState(false);
  useTurfLive(turf?.id);

  const tonight = nightKey(now);
  const week = useMemo(() => {
    if (!turf) return [];
    const g = Object.values(games);
    const b = Object.values(bookings);
    return nextNights(7, now).map((n) => ({ ...n, entries: nightEntries({ turf, date: n.key, games: g, bookings: b, blocks, lobbies, teams, players, now }) }));
  }, [turf, games, bookings, blocks, lobbies, teams, players, now]);
  if (!turf) return null;

  const night = week.find((n) => n.key === date) ?? week[0];
  const saved = night.entries;
  const entries = draft ? [...saved, draftEntry(draft, turf)] : saved;
  const { from, to } = nightWindow(turf, night.key, entries);
  const selected = entries.find((e) => e.id === selectedId) ?? null;

  const all = week.flatMap((n) => n.entries).filter((e) => e.state !== 'blocked');
  const summaries: NightSummary[] = week.map((n) => {
    const w = nightWindow(turf, n.key);
    const d = new Date(`${n.key}T12:00:00`);
    return {
      key: n.key,
      dow: d.toLocaleDateString('en-GB', { weekday: 'short' }),
      dom: d.getDate(),
      tonight: n.key === tonight,
      booked: n.entries.filter((e) => e.state !== 'blocked').reduce((m, e) => m + e.minutes, 0),
      open: (w.to - w.from) / MIN,
    };
  });

  const clash = (e: Entry, p: Place) => entries.find((x) => x.id !== e.id && overlaps(x, p))?.title ?? null;

  const place = (e: Entry, p: Place) => {
    if (p.start < from || p.start + p.minutes * MIN > to) return toast('That runs past the turf’s hours');
    const hit = clash(e, p);
    if (hit) return toast(`That runs into ${hit}`);
    if (e.id === 'draft') return setDraft((d) => (d ? { ...d, ...p } : d));
    if (!e.blockId) return;
    tap();
    void changeTurfBlock(e.blockId, { startsAt: p.start, endsAt: p.start + p.minutes * MIN, ...(e.source === 'walkin' ? { price: walkinPrice(turf, p.minutes) } : {}) });
  };

  const create = (start: number) => {
    const fit = [90, 60].map((m) => ({ start: Math.min(start, to - m * MIN), minutes: m })).find((p) => p.start >= from && !entries.some((x) => x.id !== 'draft' && overlaps(x, p)));
    if (!fit) return toast('There isn’t an hour free there');
    setDraft((d) => ({ kind: d?.kind ?? 'walkin', title: d?.title ?? '', ...fit }));
    setSelectedId('draft');
  };

  const save = async () => {
    if (!draft) return;
    const e = draftEntry(draft, turf);
    const id = await addTurfBlock({ turfId: turf.id, startsAt: draft.start, endsAt: draft.start + draft.minutes * MIN, title: e.title === 'New walk-in' ? 'Walk-in' : e.title === 'New block' ? 'Blocked' : e.title, kind: draft.kind, price: draft.kind === 'walkin' ? e.price : undefined });
    if (!id) return;
    tap('success');
    toast(draft.kind === 'walkin' ? `Walk-in added, ${timeRange(draft.start, draft.minutes)}, ${taka(e.price)}` : `Blocked ${timeRange(draft.start, draft.minutes)}`);
    setDraft(null);
    setSelectedId(`block:${id}`);
  };

  const pick = (id: string | null) => {
    if (id !== 'draft') setDraft(null);
    setSelectedId(id);
  };

  return (
    <Screen title="Schedule" subtitle={turf.name} scrollEnabled={!dragging}>
      <View style={styles.stats}>
        {[
          { n: String(all.filter((e) => e.state === 'booked').length), label: 'booked this week' },
          { n: String(all.filter((e) => e.state === 'held').length), label: 'filling up' },
          { n: taka(all.reduce((m, e) => m + (e.earned ?? 0), 0)), label: 'collected' },
        ].map((x) => (
          <View key={x.label} style={[styles.stat, frosted()]}>
            <Txt style={styles.statN}>{x.n}</Txt>
            <Txt v="caption">{x.label}</Txt>
          </View>
        ))}
      </View>

      <NightPicker
        nights={summaries}
        value={night.key}
        onChange={(k) => {
          setDate(k);
          pick(null);
        }}
      />

      <View style={{ gap: space.sm }}>
        <Txt v="headline" accessibilityRole="header">
          {night.key === tonight ? 'Tonight' : night.weekday}, {night.date}
        </Txt>
        <Txt v="caption">Tap an empty time to add a walk-in or block. Hold one of yours to move it.</Txt>
      </View>

      <Timeline
        entries={entries}
        from={from}
        to={to}
        now={now}
        selectedId={selectedId}
        onSelect={pick}
        onCreate={create}
        onMove={place}
        clash={clash}
        onDragging={setDragging}
        price={(e, m) => (e.source === 'walkin' ? walkinPrice(turf, m) : e.price || undefined)}
      />

      {selected ? (
        <Card style={{ gap: space.md }}>
          <View style={styles.row}>
            <View style={{ flex: 1, gap: 2 }}>
              <Txt v="headline" numberOfLines={1}>
                {selected.title}
              </Txt>
              <Txt v="label">
                {timeRange(selected.start, selected.minutes)} · {minutesLabel(selected.minutes)}
                {selected.source === 'walkin' ? ` · ${taka(walkinPrice(turf, selected.minutes))}` : ''}
              </Txt>
            </View>
            <IconButton icon="close" label="Close" onPress={() => pick(null)} />
          </View>

          <Status e={selected} now={now} onPaid={(id) => {
            markPaid(id, 'Cash');
            tap('success');
            toast('Marked paid in cash');
          }} />

          {selected.id === 'draft' && draft ? (
            <>
              <Segmented
                options={[
                  { value: 'walkin', label: 'Walk-in' },
                  { value: 'block', label: 'Block' },
                ]}
                value={draft.kind}
                onChange={(kind) => {
                  // Walk-ins come in the turf's slot lengths.
                  const minutes = kind === 'walkin' ? lengthsFor('walkin').reduce((a, b) => (Math.abs(b - draft.minutes) < Math.abs(a - draft.minutes) ? b : a)) : draft.minutes;
                  setDraft({ ...draft, kind, minutes });
                }}
              />
              <Field
                label={draft.kind === 'walkin' ? 'Who’s playing' : 'Why'}
                value={draft.title}
                onChangeText={(title) => setDraft({ ...draft, title })}
                placeholder={draft.kind === 'walkin' ? 'e.g. Rafi’s office team' : 'e.g. Academy training'}
              />
            </>
          ) : null}

          {selected.editable ? (
            <>
              <View style={styles.chips}>
                {chipsFor(selected).map((m) => (
                  <Chip
                    key={m}
                    label={selected.source === 'walkin' ? `${minutesLabel(m)} · ${taka(walkinPrice(turf, m))}` : minutesLabel(m)}
                    active={selected.minutes === m}
                    onPress={() => place(selected, { start: selected.start, minutes: m })}
                  />
                ))}
              </View>
              <View style={styles.row}>
                <IconButton icon="chevron-up" label="15 minutes earlier" filled onPress={() => place(selected, { start: selected.start - 15 * MIN, minutes: selected.minutes })} />
                <IconButton icon="chevron-down" label="15 minutes later" filled onPress={() => place(selected, { start: selected.start + 15 * MIN, minutes: selected.minutes })} />
                <Txt v="caption" style={{ flex: 1 }}>
                  Or hold and drag it. Drag the handle to change the length.
                </Txt>
              </View>
              {selected.id === 'draft' ? (
                <View style={styles.row}>
                  <Button kind="ghost" label="Cancel" style={{ flex: 1 }} onPress={() => pick(null)} />
                  <Button label={draft?.kind === 'walkin' ? `Add for ${taka(selected.price)}` : 'Block it'} style={{ flex: 2 }} onPress={() => void save()} />
                </View>
              ) : (
                <Button
                  kind="ghost"
                  icon="trash-can-outline"
                  label={selected.source === 'walkin' ? 'Remove walk-in' : 'Unblock'}
                  onPress={() => {
                    void deleteTurfBlock(selected.blockId!);
                    pick(null);
                  }}
                />
              )}
            </>
          ) : selected.bookingId ? (
            <Button compact kind="secondary" icon="open-in-new" label="Open booking" onPress={() => router.push({ pathname: '/booking/[id]', params: { id: selected.bookingId! } })} />
          ) : null}
        </Card>
      ) : null}

      <CalendarCard turfId={turf.id} turfName={turf.name} />
    </Screen>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    row: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
    gIcon: { width: 44, height: 44, borderRadius: 22, backgroundColor: color.surfaceAlt, alignItems: 'center', justifyContent: 'center' },
    stats: { flexDirection: 'row', gap: space.sm },
    stat: { flex: 1, padding: space.md, borderRadius: radius.card, backgroundColor: color.glass, borderWidth: 1, borderColor: look.edge, gap: 2 },
    statN: { fontFamily: font.display, fontSize: 26, lineHeight: 30, color: color.ink },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
    earnRow: { flexDirection: 'row', alignItems: 'baseline', gap: space.sm },
    earned: { fontFamily: font.display, fontSize: 40, lineHeight: 44, color: color.go, fontVariant: ['tabular-nums'] },
  }),
);
