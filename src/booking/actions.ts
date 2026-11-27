/**
 * What screens call to book. With a backend, each one runs the database
 * function and reloads your games; without one, the on-phone engine in
 * useBook plays it out.
 */
import { backendEnabled, problem, rpc, rows, supabase } from '@/backend/client';
import { myUid, toLocal, toRemote } from '@/backend/ids';
import { useSync } from '@/backend/sync';
import type { BookKind, Credit, Position, Side, SlotGame, SoloRequest, Spot } from '@/data/types';
import { areaCoords } from '@/data/nearby';
import { ME_ID, useLineUp } from '@/store/useLineUp';

import type { CancelOutcome, CancelTerms } from './rules';
import { cancelTermsFor } from './rules';
import { useBook } from './useBook';

type Result<T = string> = { ok: T } | { error: string };

const live = () => backendEnabled && !!supabase;

async function attempt<T>(fn: () => Promise<T>): Promise<Result<T>> {
  try {
    const ok = await fn();
    await loadBook();
    return { ok };
  } catch (e) {
    return { error: problem(e) };
  }
}

/* ---------- Loading from the server ---------- */

type BookingRow = {
  id: string;
  turf_id: string;
  night: string;
  hour: number;
  minutes: 60 | 90;
  per_side: number;
  kind: BookKind;
  demo: boolean;
  status: SlotGame['status'];
  price: number;
  share: number;
  booked_by: string | null;
  team_id: string | null;
  team_b: string | null;
  hold_until: string | null;
  kit_a: string | null;
  kit_b: string | null;
  created_at: string;
};
type PlayerRow = { booking_id: string; profile_id: string; side: Side | null; via: Spot['via']; team_id: string | null; paid_at: string | null; credit: number; pay_by: string | null; position: Position | null; shirt: number | null };
type BoardRow = { booking_id: string; turf_id: string; night: string; hour: number; minutes: 60 | 90; per_side: number; share: number; team_id: string | null; team_b: string | null; players: number };

const ms = (t: string | null) => (t ? Date.parse(t) : undefined);

let lastBookError: string | null = null;

/**
 * Your games, open Kickoffs nearby, your credit, friends and solo requests.
 * Never throws: if the server can't be reached the error banner says so, and
 * nothing on screen is replaced with demo data.
 */
export async function loadBook(): Promise<boolean> {
  if (!live() || !supabase) return false;
  try {
    await loadBookOnce();
    if (useSync.getState().error === lastBookError) useSync.setState({ error: null });
    lastBookError = null;
    return true;
  } catch (e) {
    lastBookError = `Couldn’t load your games. ${problem(e)}`;
    useSync.setState({ error: lastBookError });
    return false;
  }
}

async function loadBookOnce() {
  if (!supabase) return;
  const sb = supabase;
  const here = useLineUp.getState().here?.coords ?? { lat: 23.7806, lng: 90.4 };
  const [bookings, players, credits, friends, refs, solos, board, passes] = await Promise.all([
    sb.from('bookings').select('id, turf_id, night, hour, minutes, per_side, kind, demo, status, price, share, booked_by, team_id, team_b, hold_until, kit_a, kit_b, created_at').in('kind', ['squad', 'kickoff']).neq('status', 'cancelled').then(rows<BookingRow>),
    sb.from('booking_players').select('booking_id, profile_id, side, via, team_id, paid_at, credit, pay_by, position, shirt').then(rows<PlayerRow>),
    sb.from('credits').select('id, amount, kind, title, booking_id, turf_id, created_at').order('created_at', { ascending: false }).then(rows<{ id: string; amount: number; kind: Credit['kind']; title: string; booking_id: string | null; turf_id: string | null; created_at: string }>),
    rpc<{ profile_id: string; handle: string }[]>('my_friends'),
    rpc<{ joined: number; goal: number; rewarded: boolean }[]>('my_referrals'),
    sb.from('solo_requests').select('id, night, hour_from, hour_to, position, status, booking_id, created_at').then(rows<{ id: string; night: string; hour_from: number; hour_to: number; position: Position | null; status: SoloRequest['status']; booking_id: string | null; created_at: string }>),
    rpc<BoardRow[]>('kickoff_board', { here_lat: here.lat, here_lng: here.lng }),
    rpc<{ turf_id: string; expires_at: string }[]>('my_passes').catch(() => []),
  ]);
  const verified = await rpc<boolean>('am_i_verified').catch(() => false);
  const myInvites = useBook.getState().myInvites;
  const games: Record<string, SlotGame> = {};
  for (const b of bookings) {
    games[b.id] = {
      id: b.id,
      turfId: b.turf_id,
      date: b.night,
      hour: b.hour,
      minutes: b.minutes,
      perSide: b.per_side,
      kind: b.kind,
      status: b.status,
      price: b.price,
      share: b.share,
      hostId: toLocal(b.booked_by) ?? '',
      teamId: b.team_id ?? undefined,
      teamB: b.team_b ?? undefined,
      holdUntil: ms(b.hold_until),
      kits: b.kit_a && b.kit_b ? { A: b.kit_a, B: b.kit_b } : undefined,
      invites: myInvites[b.id] ?? [],
      demo: b.demo || undefined,
      spots: players
        .filter((p) => p.booking_id === b.id)
        .map((p) => ({ playerId: toLocal(p.profile_id)!, side: p.side ?? 'A', via: p.via, teamId: p.team_id ?? undefined, paidAt: ms(p.paid_at), credit: p.credit, payBy: ms(p.pay_by), position: p.position ?? undefined, shirt: p.shirt ?? undefined })),
      createdAt: Date.parse(b.created_at),
    };
  }
  // Kickoffs you aren't in yet: only their outline is public.
  for (const r of board) {
    if (games[r.booking_id]) continue;
    games[r.booking_id] = {
      id: r.booking_id,
      turfId: r.turf_id,
      date: r.night,
      hour: r.hour,
      minutes: r.minutes,
      perSide: r.per_side,
      kind: 'kickoff',
      status: 'forming',
      price: r.share * 2 * r.per_side,
      share: r.share,
      hostId: '',
      teamId: r.team_id ?? undefined,
      teamB: r.team_b ?? undefined,
      invites: [],
      spots: [],
      playerCount: r.players,
      createdAt: 0,
    };
  }
  const goal = refs[0]?.goal ?? 10;
  useBook.setState({
    verified,
    games,
    credits: credits.map((c) => ({ id: c.id, amount: c.amount, kind: c.kind, title: c.title, at: Date.parse(c.created_at), gameId: c.booking_id ?? undefined, turfId: c.turf_id ?? undefined })),
    passes: passes.map((p) => ({ turfId: p.turf_id, until: Date.parse(p.expires_at) })),
    friends: friends.map((f) => toLocal(f.profile_id)!),
    // Only the count comes back: the list stands in for it.
    referrals: Array.from({ length: Math.min(refs[0]?.joined ?? 0, goal * 10) }, (_, i) => `ref-${i}`),
    solos: solos.map((r) => ({ id: r.id, date: r.night, hourFrom: r.hour_from, hourTo: r.hour_to, position: r.position ?? undefined, status: r.status, gameId: r.booking_id ?? undefined, at: Date.parse(r.created_at) })),
  });
}

/** Hours on a night at a turf, from the server (it knows every other booking and calendar block). */
export async function serverAvailability(turfId: string, date: string) {
  return rpc<{ hour: number; state: 'free' | 'held' | 'booked' | 'blocked' | 'past'; minutes_free: number }[]>('turf_availability', { t: turfId, n: date });
}

/* ---------- Actions ---------- */

export function holdSlot(g: { turfId: string; date: string; hour: number; minutes: 60 | 90; perSide: number; kind: BookKind; teamId?: string }): Promise<Result> {
  if (!live()) return Promise.resolve(useBook.getState().holdSlot(g));
  return attempt(async () => {
    const r = await rpc<{ booking_id: string; invite_code: string }[]>('hold_slot', { t: g.turfId, n: g.date, h: g.hour, minutes: g.minutes, per_side: g.perSide, kind: g.kind, team: g.teamId ?? null });
    useBook.getState().saveInvite(r[0].booking_id, r[0].invite_code, g.kind === 'kickoff' ? 'A' : undefined);
    return r[0].booking_id;
  });
}

export function addPlayers(gameId: string, ids: string[]): Promise<Result<number>> {
  if (!live()) return Promise.resolve(useBook.getState().addPlayers(gameId, ids));
  return attempt(async () => {
    await rpc('add_teammates', { b: gameId, players: ids.map((id) => toRemote(id)) });
    return ids.length;
  });
}

export function joinByCode(code: string): Promise<Result> {
  if (!live()) return Promise.resolve(useBook.getState().joinByCode(code));
  return attempt(() => rpc<string>('join_booking', { code }));
}

export function takeOn(gameId: string, teamId: string): Promise<Result> {
  if (!live()) return Promise.resolve(useBook.getState().takeOn(gameId, teamId));
  return attempt(async () => {
    useBook.getState().saveInvite(gameId, await rpc<string>('take_on_kickoff', { b: gameId, team: teamId }), 'B');
    return gameId;
  });
}

/** A link to send, made on the server when this phone has none for the game (the server keeps only its digest). */
export async function ensureInvite(gameId: string, side?: Side): Promise<Result> {
  if (!live()) return { error: 'No server' };
  try {
    const code = await rpc<string>('share_invite', { b: gameId });
    useBook.getState().saveInvite(gameId, code, side);
    return { ok: code };
  } catch (e) {
    return { error: problem(e) };
  }
}

/** Staging only: whether booking without payment is switched on. */
export async function demoReservationsOn(): Promise<boolean> {
  if (!live()) return false;
  return rpc<boolean>('demo_reservations_on').catch(() => false);
}

/** Staging only: confirm a held game with no payment. It never counts as revenue. */
export function confirmDemo(gameId: string): Promise<Result> {
  return attempt(async () => {
    await rpc('confirm_demo', { b: gameId });
    return gameId;
  });
}

/** Where distances start: your GPS, or the middle of your area. */
const hereNow = () => {
  const s = useLineUp.getState();
  return s.here?.coords ?? areaCoords(s.players[ME_ID]?.area ?? 'Dhanmondi');
};

export function requestSolo(r: { date: string; hourFrom: number; hourTo: number; position?: Position; km: number }): Promise<Result<string>> {
  if (!live()) return Promise.resolve({ ok: useBook.getState().requestSolo(r).id });
  const here = hereNow();
  return attempt(() => rpc<string>('request_solo', { n: r.date, hour_from: r.hourFrom, hour_to: r.hourTo, lat: here.lat, lng: here.lng, pos: r.position ?? null, km: r.km }));
}

/** Kickoff, organised by LineUp: the captain says when and how far, LineUp finds opponents or a pitch. */
export function findKickoff(k: { teamId: string; date: string; hourFrom: number; hourTo: number; perSide: number; minutes: 60 | 90; km: number }): Promise<Result> {
  if (!live()) return Promise.resolve(useBook.getState().findKickoff(k));
  const here = hereNow();
  return attempt(() =>
    rpc<string>('find_kickoff', { team: k.teamId, n: k.date, from_hour: k.hourFrom, to_hour: k.hourTo, side_size: k.perSide, game_minutes: k.minutes, here_lat: here.lat, here_lng: here.lng, km: k.km }),
  );
}

/** After Facebook is connected and the number confirmed: inviting opens up. */
export function verifyIdentity(): Promise<Result<null>> {
  if (!live()) {
    useBook.getState().setVerified(true);
    return Promise.resolve({ ok: null });
  }
  return attempt(async () => {
    await rpc('verify_identity');
    useBook.getState().setVerified(true);
    return null;
  });
}

export function cancelSolo(id: string): Promise<Result<null>> {
  if (!live()) {
    useBook.getState().cancelSolo(id);
    return Promise.resolve({ ok: null });
  }
  return attempt(async () => (await rpc('cancel_solo', { r: id }), null));
}

export function leave(gameId: string): Promise<Result<null>> {
  if (!live()) {
    useBook.getState().leave(gameId);
    return Promise.resolve({ ok: null });
  }
  return attempt(async () => (await rpc('leave_booking', { b: gameId }), null));
}

/** Cancels a game. Says what the cancelling team got: everything back, a refund less the fee, or credit at the turf. */
export function cancel(gameId: string): Promise<Result<CancelOutcome>> {
  if (!live()) {
    const r = useBook.getState().cancel(gameId);
    return Promise.resolve(r ? { ok: r } : { error: 'That game isn’t on.' });
  }
  return attempt(() => rpc<CancelOutcome>('cancel_booking', { b: gameId }));
}

/** What cancelling would mean for you right now, from the server when there is one. Null if you haven't paid. */
export async function cancelTerms(gameId: string): Promise<CancelTerms | null> {
  const g = useBook.getState().games[gameId];
  const me = g?.spots.find((s) => s.playerId === ME_ID);
  if (!live()) return g && me?.paidAt ? cancelTermsFor(g, me, me.side) : null;
  type Row = { profile_id: string; outcome: CancelOutcome; cash_back: number; credit_back: number; fee: number; turf_credit: number };
  const rows_ = await rpc<Row[]>('cancel_terms', { b: gameId });
  const mine = rows_.find((r) => r.profile_id === myUid());
  return mine ? { outcome: mine.outcome, cashBack: mine.cash_back, creditBack: mine.credit_back, fee: mine.fee, turfCredit: mine.turf_credit } : null;
}

/** Your share, when credit covers all of it. Otherwise the pay sheet takes the rest through the gateway. */
export function payWithCredit(gameId: string): Promise<Result<null>> {
  if (!live()) {
    const r = useBook.getState().payShare(gameId, 'Credit');
    return Promise.resolve('error' in r ? r : { ok: null });
  }
  return attempt(async () => (await rpc('pay_share_with_credit', { b: gameId }), null));
}

/** After the gateway confirms: the server already recorded it; offline, the engine marks it. */
export function sharePaid(gameId: string, method: string) {
  if (!live()) return useBook.getState().payShare(gameId, method);
  void loadBook();
  return { ok: { credit: 0 } };
}

/* ---------- Lineups ---------- */

export function setSpot(gameId: string, playerId: string, patch: { position?: Position; shirt?: number; side?: Side }): Promise<Result<null>> {
  if (!live()) return Promise.resolve(useBook.getState().setSpot(gameId, playerId, patch));
  return attempt(async () => {
    await rpc('set_spot', { b: gameId, who: toRemote(playerId), pos: patch.position ?? null, num: patch.shirt ?? null, to_side: patch.side ?? null });
    return null;
  });
}

export function setKit(gameId: string, side: Side, hex: string): Promise<Result<null>> {
  if (!live()) return Promise.resolve(useBook.getState().setKit(gameId, side, hex));
  return attempt(async () => (await rpc('set_kit', { b: gameId, s: side, kit: hex }), null));
}

export function shuffleLineup(gameId: string): Promise<Result<null>> {
  if (!live()) return Promise.resolve(useBook.getState().shuffle(gameId));
  return attempt(async () => (await rpc('shuffle_lineup', { b: gameId }), null));
}

/**
 * The lineup arranged before booking, applied once the slot is held: the
 * kits, the players (they still each pay their own share), then everyone's
 * side, position and number. Anyone the server won't add yet just gets the link.
 */
export async function applyDraft(gameId: string, draft: { kits: { A: string; B: string }; spots: Spot[] }): Promise<{ skipped: number }> {
  const others = draft.spots.filter((s) => s.playerId !== ME_ID).map((s) => s.playerId);
  if (!live()) {
    if (others.length) useBook.getState().addPlayers(gameId, others);
    useBook.getState().applyDraft(gameId, draft);
    return { skipped: 0 };
  }
  let skipped = 0;
  await rpc('set_kit', { b: gameId, s: 'A', kit: draft.kits.A }).catch(() => {});
  await rpc('set_kit', { b: gameId, s: 'B', kit: draft.kits.B }).catch(() => {});
  if (others.length) await rpc('add_teammates', { b: gameId, players: others.map((id) => toRemote(id)) }).catch(() => (skipped = others.length));
  for (const sp of draft.spots) {
    await rpc('set_spot', { b: gameId, who: toRemote(sp.playerId), pos: sp.position ?? null, num: sp.shirt ?? null, to_side: sp.side }).catch(() => {});
  }
  await loadBook();
  return { skipped };
}

/** Live updates for one game: anyone changing their spot, paying or joining shows up for everyone. */
export function watchGame(gameId: string) {
  if (!live() || !supabase) return () => {};
  const sb = supabase;
  const ch = sb
    .channel(`game-${gameId}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'booking_players', filter: `booking_id=eq.${gameId}` }, () => void loadBook())
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'bookings', filter: `id=eq.${gameId}` }, () => void loadBook())
    .subscribe((status) => {
      // Reconnected after a drop: the lineup may have changed meanwhile.
      if (status === 'SUBSCRIBED') void loadBook();
    });
  return () => {
    void sb.removeChannel(ch);
  };
}
