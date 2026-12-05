/**
 * Shared slots and solo play, in the store: holding a slot by paying a
 * share, asking to join and approving, paying, leaving, and the clock rules
 * (deadlines, pay windows, points back at kick-off).
 *
 * These are the demo versions. They run the same money rules the server
 * keeps in SQL (src/data/solo.ts has the rules); with a backend, sync.ts
 * replaces each action with one that calls the API and reloads.
 */
import { nightKey } from '@/data/game';
import { ME_ID } from '@/data/seed';
import {
  ASK_WINDOW_MS,
  autoJoinMatch,
  CONFIRM_THRESHOLD,
  deadlineFrom,
  HOLD_WINDOW_MS,
  holdsSeat,
  LATE_JOIN_AFTER_MS,
  lateJoinShare,
  MAX_EXTRA,
  MAX_OPEN_ASKS,
  MAX_PARTY,
  minPlayers,
  nextWorkingDay,
  openSeats,
  PAY_WINDOW_MS,
  rebates,
  shareOf,
  slotKickoff,
  slotLane,
  slotShares,
  slotWords,
  SPLIT_LEAD_MS,
} from '@/data/solo';
import { soloSeed } from '@/data/soloSeed';
import type { AutoJoin, Booking, Format, Payout, Position, Refund, SeatRequest, Share, SharedSlot, WalletMethod, WalletTxn } from '@/data/types';

import type { State } from './useLineUp';

export type Outcome<T = object> = ({ ok: true } & T) | { ok: false; error: string };

export interface SoloState {
  /** Shared slots, by booking id. */
  slots: Record<string, SharedSlot>;
  shares: Record<string, Share>;
  seatRequests: Record<string, SeatRequest>;
  /** Money on its way back the way it was paid (yours only). */
  refunds: Record<string, Refund>;
  /** What LineUp owes turfs (an owner sees their own). */
  payouts: Record<string, Payout>;
  /** Cards you swiped away in the deck, for that night only. */
  skipped: { night: string; ids: string[] };
  /** Your saved searches (auto-join). */
  autoJoins: Record<string, AutoJoin>;

  /** Holds a slot by paying your share. Returns the slot and the share to pay now (it's held once that's paid). */
  holdSlot: (g: { turfId: string; night?: string; hour: number; format: Format; level: SharedSlot['level']; wants: Position[]; note: string }) => Outcome<{ slotId: string; shareId: string }>;
  /** Asks the booker for a seat. */
  requestSeat: (slotId: string, note?: string) => Outcome<{ requestId: string }>;
  withdrawSeatRequest: (requestId: string) => void;
  /** The booker says yes (you get 30 minutes to pay) or no. */
  answerSeatRequest: (requestId: string, approve: boolean) => void;
  /** The booker asks someone straight away: it's pre-approved. */
  inviteToSlot: (slotId: string, playerId: string) => Outcome<{ requestId: string }>;
  /** Your share was paid (the pay sheet already took the money). */
  payShare: (shareId: string, method: WalletMethod) => void;
  /** An extra seat in your name for a friend who isn't on LineUp. Returns the share to pay. */
  payForFriend: (slotId: string, guestName: string) => Outcome<{ shareId: string }>;
  /** The booker, 15+ minutes after kick-off: a half-price seat for the player to pay. */
  openLateSeat: (slotId: string, playerId: string) => Outcome<{ shareId: string }>;
  setMaxPlayers: (slotId: string, n: number) => void;
  /** Before it's confirmed: out, with your money back the way you paid. */
  leaveSlot: (slotId: string) => void;
  /** After it's confirmed: your seat goes to someone else; your share comes back when they pay. */
  giveUpSeat: (slotId: string) => void;
  /** The booker calls it off before it's confirmed. Everyone gets their money back. */
  cancelSlot: (slotId: string) => void;
  /** Turf staff, as an exception (closed, maintenance). Everyone gets their money back. */
  declineHold: (slotId: string, reason: string) => void;
  /** Saves a search: a game that fits now is asked straight away, later ones as they appear. Friends (up to 5, a half-squad) get seats when the booker says yes. */
  saveAutoJoin: (a: { night: string; format?: Format; radiusKm: number; party: string[]; at: { lat: number; lng: number } }) => Outcome<{ id: string; requestId?: string }>;
  cancelAutoJoin: (id: string) => void;
  /** Swiped away in the deck (tonight only), or brought back with Undo. */
  skipSlot: (slotId: string, undo?: boolean) => void;
  /** Deadlines, pay windows, expiries and points back at kick-off. The server runs these itself. */
  soloTick: () => void;
  /** The demo city: other people asking, answering and paying. */
  soloEvent: (e: SoloEvent) => void;
}

export type SoloEvent =
  | { kind: 'slot.answered'; requestId: string; approve: boolean }
  | { kind: 'slot.asked'; slotId: string; playerId: string; note: string }
  | { kind: 'slot.paid'; slotId: string; playerId: string; shareId?: string };

type SetState = (p: Partial<State> | ((s: State) => Partial<State>)) => void;
type GetState = () => State;

/** The records an action may change, copied so it can change them freely. */
type Draft = Pick<State, 'slots' | 'shares' | 'seatRequests' | 'refunds' | 'payouts' | 'walletTxns' | 'bookings' | 'turfs'> & { toasts: string[] };

const draft = (s: State): Draft => ({
  slots: { ...s.slots },
  shares: { ...s.shares },
  seatRequests: { ...s.seatRequests },
  refunds: { ...s.refunds },
  payouts: { ...s.payouts },
  walletTxns: [...s.walletTxns],
  bookings: { ...s.bookings },
  turfs: { ...s.turfs },
  toasts: [],
});

let seq = 0;
const newId = (p: string) => `${p}-${Date.now().toString(36)}${(seq++).toString(36)}`;
const fail = (error: string) => ({ ok: false as const, error });

const via = (m?: WalletMethod): Refund['via'] => (m === 'bKash' ? 'bkash' : m === 'Bangla QR' ? 'manual' : 'sslcommerz');

/** The turf's tonight grid follows a held slot like any booking. */
function markTurf(d: Draft, slot: SharedSlot, status: 'open' | 'booked' | 'mine') {
  if (slot.night !== nightKey()) return;
  const t = d.turfs[slot.turfId];
  if (t) d.turfs[slot.turfId] = { ...t, slots: t.slots.map((x) => (x.hour === slot.hour ? { ...x, status } : x)) };
}

function syncBooking(d: Draft, slot: SharedSlot) {
  const b = d.bookings[slot.id];
  if (!b) return;
  const roster = slotShares(slot, d.shares)
    .filter((x) => holdsSeat(x) && x.playerId && !x.guestName)
    .map((x) => x.playerId);
  d.bookings[slot.id] = { ...b, rosterIds: [...new Set(roster)], paid: slot.status === 'confirmed' || !!slot.settledAt };
}

/** Gives a share's money back the way it came. Only your own refunds are on this phone. */
function refundShare(d: Draft, shareId: string, reason: Refund['reason']) {
  const sh = d.shares[shareId];
  if (!sh || !(holdsSeat(sh) || sh.status === 'pending')) return;
  const slot = d.slots[sh.slotId];
  const where = slot ? slotWords(slot, d.turfs[slot.turfId]?.name) : 'a shared slot';
  if (sh.playerId !== ME_ID) {
    d.shares[shareId] = { ...sh, status: 'refunded', refundReason: reason };
    return;
  }
  if (!sh.method || sh.method === 'Wallet') {
    d.walletTxns.unshift({ id: newId('w'), amount: sh.amount, title: `Refund: ${where}`, kind: 'refund', method: 'Wallet', at: Date.now() });
    d.shares[shareId] = { ...sh, status: 'refunded', refundReason: reason };
    return;
  }
  const id = newId('rf');
  d.refunds[id] = { id, shareId, amount: sh.amount, reason, via: via(sh.method), status: 'queued', method: sh.method, createdAt: Date.now() };
  d.shares[shareId] = { ...sh, status: 'refunding', refundReason: reason };
}

/** Ends a hold: back on sale at the turf, everyone refunded the way they paid. */
function release(d: Draft, slotId: string, reason: NonNullable<SharedSlot['releaseReason']>, note?: string) {
  const slot = d.slots[slotId];
  if (!slot || slot.status === 'released') return;
  const refundReason: Refund['reason'] = reason === 'unpaid' ? 'late' : reason;
  for (const sh of slotShares(slot, d.shares)) {
    if (holdsSeat(sh)) refundShare(d, sh.id, refundReason);
    else if (sh.status === 'pending') d.shares[sh.id] = { ...sh, status: 'lapsed' };
  }
  for (const r of Object.values(d.seatRequests))
    if (r.slotId === slotId && (r.status === 'pending' || r.status === 'approved')) d.seatRequests[r.id] = { ...r, status: 'expired', decidedAt: Date.now() };
  for (const p of Object.values(d.payouts))
    if (p.slotId === slotId && p.status !== 'cancelled' && p.status !== 'clawed_back') d.payouts[p.id] = { ...p, status: p.status === 'sent' ? 'clawed_back' : 'cancelled' };
  d.slots[slotId] = { ...slot, status: 'released', releasedAt: Date.now(), releaseReason: reason, releaseNote: note };
  delete d.bookings[slotId];
  markTurf(d, slot, 'open');
}

/** Confirms the slot once paid_count >= threshold, and books LineUp's payout to the turf. */
function confirmIfCovered(d: Draft, slotId: string, kycVerified: (turfId: string) => boolean) {
  const slot = d.slots[slotId];
  if (!slot || slot.status !== 'held') return;
  const paidCount = slotShares(slot, d.shares).filter(holdsSeat).length;
  if (paidCount < slot.confirmThreshold) return;
  const now = Date.now();
  d.slots[slotId] = { ...slot, status: 'confirmed', confirmedAt: now };
  const id = newId('po');
  d.payouts[id] = { id, turfId: slot.turfId, slotId, amount: slot.price, dueOn: nextWorkingDay(now), status: kycVerified(slot.turfId) ? 'due' : 'held' };
  if (slot.bookerId === ME_ID || slotShares(slot, d.shares).some((x) => x.playerId === ME_ID && holdsSeat(x))) d.toasts.push(`Confirmed: ${slotWords(slot, d.turfs[slot.turfId]?.name)} has ${paidCount} players`);
}

/** When the seats run out, approvals still waiting to pay are told it filled up. */
function closeIfFull(d: Draft, slotId: string) {
  const slot = d.slots[slotId];
  if (!slot || openSeats(slot, d.shares) > 0) return;
  for (const sh of slotShares(slot, d.shares)) {
    if (sh.status !== 'pending') continue;
    d.shares[sh.id] = { ...sh, status: 'lapsed' };
    const r = sh.requestId ? d.seatRequests[sh.requestId] : undefined;
    if (r && r.status === 'approved') d.seatRequests[r.id] = { ...r, status: 'filled', decidedAt: Date.now() };
  }
}

/**
 * A share's money arrived. It takes a seat if there's one (a seat someone
 * gave up goes first, and they get their money back); otherwise it goes back
 * the way it came.
 */
function takePayment(d: Draft, shareId: string, method: WalletMethod | undefined, kycVerified: (t: string) => boolean): 'paid' | 'refunded' {
  const sh = d.shares[shareId];
  const slot = sh ? d.slots[sh.slotId] : undefined;
  if (!sh || !slot) return 'refunded';
  const now = Date.now();
  const paid = { ...sh, status: 'paid' as const, paidAt: now, method };
  if (sh.lateJoin) {
    if (sh.status !== 'pending') return sh.status === 'paid' ? 'paid' : 'refunded';
    d.shares[shareId] = paid;
    if (slot.status !== 'confirmed' || !slot.settledAt) {
      refundShare(d, shareId, 'late');
      return 'refunded';
    }
    syncBooking(d, slot);
    return 'paid';
  }
  const late =slot.status === 'released' || now >= slotKickoff(slot) || (slot.status === 'held' && !!slot.payBy && now > slot.payBy);
  const replace = slotShares(slot, d.shares).filter((x) => x.status === 'given_up' && x.id !== shareId).sort((a, b) => (a.paidAt ?? 0) - (b.paidAt ?? 0))[0];
  const full = openSeats(slot, d.shares) <= 0 && !replace;
  if (sh.status !== 'pending' && sh.status !== 'lapsed') return sh.status === 'paid' ? 'paid' : 'refunded';
  if (late || full) {
    d.shares[shareId] = paid;
    refundShare(d, shareId, late ? 'late' : 'filled');
    const r = sh.requestId ? d.seatRequests[sh.requestId] : undefined;
    if (r) d.seatRequests[r.id] = { ...r, status: 'filled', decidedAt: now };
    return 'refunded';
  }
  d.shares[shareId] = paid;
  if (slot.status === 'pending') {
    // The booker's own share: the hold starts now, and so does the 48-hour clock.
    d.slots[slot.id] = { ...slot, status: 'held', heldAt: now, payBy: deadlineFrom(now, slotKickoff(slot)) };
  }
  if (replace) refundShare(d, replace.id, 'replaced');
  confirmIfCovered(d, slot.id, kycVerified);
  closeIfFull(d, slot.id);
  syncBooking(d, d.slots[slot.id]);
  return 'paid';
}

/** Settlement at kick-off: non-subs get cash back, subs' surplus goes 75/25. */
function settle(d: Draft, slotId: string) {
  const slot = d.slots[slotId];
  if (!slot || slot.status !== 'confirmed' || slot.settledAt) return;
  const paid = slotShares(slot, d.shares).filter(holdsSeat);
  const back = rebates(slot, paid);
  const turfName = d.turfs[slot.turfId]?.name ?? 'the turf';
  for (const sh of paid) {
    const r = back[sh.id];
    if (!r) { d.shares[sh.id] = { ...sh, status: 'paid' }; continue; }
    d.shares[sh.id] = { ...sh, status: 'paid', rebate: r.cash, pendingSubPoints: r.subPoints };
    if (sh.playerId === ME_ID && r.cash > 0)
      d.walletTxns.unshift({ id: newId('w'), amount: r.cash, title: `Settlement: ${paid.length} played at ${turfName}`, kind: 'refund', method: sh.method ?? 'Wallet', at: Date.now() });
    // In demo mode, release sub points immediately (no QR check-in gating).
    if (r.subPoints > 0) {
      const others = paid.filter((x) => x.id !== sh.id && x.playerId);
      const each = others.length ? Math.floor(r.subPoints / others.length) : 0;
      for (const o of others) {
        if (each > 0 && o.playerId === ME_ID)
          d.walletTxns.unshift({ id: newId('w'), amount: each, title: `Substitute joined at ${turfName}`, kind: 'sub_split', method: 'Wallet', at: Date.now() });
      }
      d.shares[sh.id] = { ...d.shares[sh.id], pendingSubPoints: 0 };
    }
  }
  const mine = paid.filter((x) => x.playerId === ME_ID).reduce((n, x) => n + (back[x.id]?.cash ?? 0), 0);
  if (mine > 0) d.toasts.push(`${paid.length} played, ৳${mine} coming back to you`);
  for (const sh of slotShares(slot, d.shares)) if (sh.status === 'pending') d.shares[sh.id] = { ...sh, status: 'lapsed' };
  d.slots[slotId] = { ...slot, settledAt: Date.now() };
}

/** The open asks a player has right now. */
const openAsks = (s: Pick<State, 'seatRequests'>, playerId: string) => Object.values(s.seatRequests).filter((r) => r.playerId === playerId && r.kind === 'ask' && r.status === 'pending');

/** When an approval's 30 minutes end. */
const payWindow = (slot: SharedSlot, now: number) => Math.min(now + PAY_WINDOW_MS, slot.status === 'held' && slot.payBy ? slot.payBy : Infinity, slotKickoff(slot));

/** The booker's yes to an ask with friends: each gets a pre-approved seat to pay (the server's seat_party). */
function seatParty(d: Draft, slot: SharedSlot, r: SeatRequest, now: number) {
  for (const p of r.party ?? []) {
    if (Object.values(d.seatRequests).some((q) => q.slotId === slot.id && q.playerId === p && (q.status === 'pending' || q.status === 'approved'))) continue;
    if (slotShares(slot, d.shares).some((x) => x.playerId === p && !x.guestName && (x.status === 'pending' || holdsSeat(x)))) continue;
    const id = newId('rq');
    const until = payWindow(slot, now);
    d.seatRequests[id] = { id, lobbyId: slot.lobbyId, slotId: slot.id, playerId: p, kind: 'invite', status: 'approved', note: 'With your squad', createdAt: now, expiresAt: until, decidedAt: now };
    const sid = newId('sh');
    d.shares[sid] = { id: sid, slotId: slot.id, playerId: p, requestId: id, amount: slot.share, status: 'pending', payUntil: until, rebate: 0, pendingSubPoints: 0 };
  }
}

const SEED_NOW = Date.now();
export const SOLO_SEED = soloSeed(ME_ID, SEED_NOW);

export function soloSlice(set: SetState, get: GetState): SoloState {
  const kycVerified = (turfId: string) => {
    const k = get().kyc[turfId];
    return !k || k.status === 'verified';
  };
  /** Runs a change on a copy of the records and saves it, with any toasts it raised. */
  const apply = <T>(fn: (d: Draft, s: State) => T): T => {
    const s = get();
    const d = draft(s);
    const out = fn(d, s);
    const { toasts, ...patch } = d;
    set(patch);
    if (toasts.length) get().showToast(toasts[toasts.length - 1]);
    return out;
  };
  /** Asks for a saved search once a game fits (the server's fire_auto_join). Returns the ask. */
  const fireAutoJoin = (id: string) => {
    const s = get();
    const a = s.autoJoins[id];
    if (!a || a.status !== 'waiting') return undefined;
    const now = Date.now();
    if (slotKickoff({ night: a.night, hour: 5 }) <= now) {
      set((st) => ({ autoJoins: { ...st.autoJoins, [id]: { ...a, status: 'expired' } } }));
      return undefined;
    }
    const slot = autoJoinMatch(a, { slots: s.slots, shares: s.shares, requests: s.seatRequests, turfs: s.turfs, blocked: s.blocked, me: ME_ID, now });
    if (!slot) return undefined;
    const r = s.requestSeat(slot.id, a.party.length ? `Auto-join: me and ${a.party.length} friends` : 'Auto-join');
    if (!r.ok) return undefined;
    set((st) => ({
      seatRequests: { ...st.seatRequests, [r.requestId]: { ...st.seatRequests[r.requestId], party: a.party } },
      autoJoins: { ...st.autoJoins, [id]: { ...a, status: 'fired', requestId: r.requestId } },
    }));
    s.showToast(`Found a game: asked to join ${slotWords(slot, s.turfs[slot.turfId]?.name)}`);
    return r.requestId;
  };

  return {
    slots: SOLO_SEED.slots,
    shares: SOLO_SEED.shares,
    seatRequests: SOLO_SEED.seatRequests,
    refunds: SOLO_SEED.refunds,
    payouts: SOLO_SEED.payouts,
    skipped: { night: nightKey(SEED_NOW), ids: [] },
    autoJoins: {},

    holdSlot: ({ turfId, night, hour, format, level, wants, note }) => {
      const s = get();
      const turf = s.turfs[turfId];
      if (!turf) return fail('That turf isn’t on LineUp.');
      const n = night ?? nightKey();
      const kick = slotKickoff({ night: n, hour });
      const now = Date.now();
      if (kick - now < SPLIT_LEAD_MS) return fail('Splitting needs at least 3 hours to fill. Pay the whole slot instead.');
      // Same rule as hold_slot(): one unpaid hold at a time.
      if (Object.values(s.slots).some((x) => x.bookerId === ME_ID && x.status === 'pending')) return fail('Pay for the slot you’re holding first, or let it lapse (15 minutes).');
      const taken =
        Object.values(s.slots).some((x) => x.turfId === turfId && x.night === n && x.hour === hour && x.status !== 'released') ||
        Object.values(s.bookings).some((b) => b.turfId === turfId && b.date === n && b.hour === hour) ||
        (n === nightKey() && turf.slots.find((x) => x.hour === hour)?.status !== 'open');
      if (taken) return fail('Someone just booked that slot.');
      const min = minPlayers(format);
      const id = newId('slot');
      const lane = slotLane(now, kick);
      const slot: SharedSlot = {
        id,
        lobbyId: `${id}-l`,
        turfId,
        night: n,
        hour,
        format,
        bookerId: ME_ID,
        level,
        wants,
        note,
        price: turf.pricePerHour,
        share: shareOf(turf.pricePerHour, min),
        minPlayers: min,
        maxPlayers: min,
        status: 'pending',
        createdAt: now,
        known: true,
        paidSeats: 0,
        lane,
        confirmThreshold: CONFIRM_THRESHOLD,
      };
      const shareId = newId('sh');
      const share: Share = { id: shareId, slotId: id, playerId: ME_ID, amount: slot.share, status: 'pending', payUntil: now + HOLD_WINDOW_MS, rebate: 0, pendingSubPoints: 0 };
      const booking: Booking = { id, turfId, date: n, price: turf.pricePerHour, hour, bookedById: ME_ID, label: `${s.players[ME_ID]?.name ?? 'Your'}’s game`, paid: false, shared: true, rosterIds: [], checkedInIds: [], gameIds: [] };
      apply((d) => {
        d.slots[id] = slot;
        d.shares[shareId] = share;
        d.bookings[id] = booking;
        markTurf(d, slot, 'mine');
      });
      return { ok: true, slotId: id, shareId };
    },

    requestSeat: (slotId, note = '') => {
      const s = get();
      const slot = s.slots[slotId];
      const now = Date.now();
      if (!slot || (slot.status !== 'held' && slot.status !== 'confirmed')) return fail('That game isn’t taking players any more.');
      if (slot.bookerId === ME_ID) return fail('That’s your slot.');
      if (s.blocked.includes(slot.bookerId)) return fail('You can’t join this game.');
      if (slotShares(slot, s.shares).some((x) => x.playerId === ME_ID && holdsSeat(x))) return fail('You’re already in.');
      if (openSeats(slot, s.shares) <= 0) return fail('That game just filled up.');
      if ((slot.status === 'held' && slot.payBy && slot.payBy <= now) || slotKickoff(slot) <= now) return fail('That game isn’t taking players any more.');
      const same = Object.values(s.seatRequests).find((r) => r.slotId === slotId && r.playerId === ME_ID && (r.status === 'pending' || r.status === 'approved'));
      if (same) return { ok: true, requestId: same.id };
      if (openAsks(s, ME_ID).length >= MAX_OPEN_ASKS) return fail(`You’re waiting on ${MAX_OPEN_ASKS} answers already. The first yes wins.`);
      const id = newId('rq');
      const r: SeatRequest = {
        id,
        lobbyId: slot.lobbyId,
        slotId,
        playerId: ME_ID,
        kind: 'ask',
        status: 'pending',
        note: note.slice(0, 140),
        createdAt: now,
        expiresAt: Math.min(now + ASK_WINDOW_MS, slot.status === 'held' && slot.payBy ? slot.payBy : Infinity, slotKickoff(slot)),
      };
      set((st) => ({ seatRequests: { ...st.seatRequests, [id]: r } }));
      return { ok: true, requestId: id };
    },

    withdrawSeatRequest: (requestId) =>
      apply((d) => {
        const r = d.seatRequests[requestId];
        if (!r || r.playerId !== ME_ID || (r.status !== 'pending' && r.status !== 'approved')) return;
        d.seatRequests[requestId] = { ...r, status: 'withdrawn', decidedAt: Date.now() };
        for (const sh of Object.values(d.shares)) if (sh.requestId === requestId && sh.status === 'pending') d.shares[sh.id] = { ...sh, status: 'lapsed' };
      }),

    answerSeatRequest: (requestId, approve) =>
      apply((d, s) => {
        const r = d.seatRequests[requestId];
        const slot = r ? d.slots[r.slotId] : undefined;
        if (!r || !slot || slot.bookerId !== ME_ID) return;
        const now = Date.now();
        // Undo puts an answer back: an approval's unpaid seat goes too.
        if (r.status !== 'pending') {
          if (r.status !== 'approved' && r.status !== 'declined') return;
          const unpaid = Object.values(d.shares).find((x) => x.requestId === requestId);
          if (unpaid && unpaid.status !== 'pending') return;
          if (unpaid) delete d.shares[unpaid.id];
          d.seatRequests[requestId] = { ...r, status: 'pending', decidedAt: undefined };
          if (!approve) return;
        }
        if (!approve) {
          d.seatRequests[requestId] = { ...r, status: 'declined', decidedAt: now };
          return;
        }
        if (s.blocked.includes(r.playerId)) return;
        d.seatRequests[requestId] = { ...r, status: 'approved', decidedAt: now };
        const id = newId('sh');
        d.shares[id] = { id, slotId: slot.id, playerId: r.playerId, requestId, amount: slot.share, status: 'pending', payUntil: payWindow(slot, now), rebate: 0, pendingSubPoints: 0 };
        seatParty(d, slot, r, now);
        // The first yes wins: their other asks for that night are withdrawn.
        for (const o of Object.values(d.seatRequests))
          if (o.id !== requestId && o.playerId === r.playerId && o.status === 'pending' && d.slots[o.slotId]?.night === slot.night) d.seatRequests[o.id] = { ...o, status: 'withdrawn', decidedAt: now };
      }),

    inviteToSlot: (slotId, playerId) => {
      const s = get();
      const slot = s.slots[slotId];
      if (!slot || slot.bookerId !== ME_ID || (slot.status !== 'held' && slot.status !== 'confirmed')) return fail('Only the booker invites people.');
      if (openSeats(slot, s.shares) <= 0) return fail('The game is full. Raise the maximum first.');
      const open = Object.values(s.seatRequests).find((r) => r.slotId === slotId && r.playerId === playerId && (r.status === 'pending' || r.status === 'approved'));
      if (open) {
        if (open.status === 'pending') s.answerSeatRequest(open.id, true);
        return { ok: true, requestId: open.id };
      }
      const now = Date.now();
      const id = newId('rq');
      const until = payWindow(slot, now);
      apply((d) => {
        d.seatRequests[id] = { id, lobbyId: slot.lobbyId, slotId, playerId, kind: 'invite', status: 'approved', note: '', createdAt: now, expiresAt: until, decidedAt: now };
        const sid = newId('sh');
        d.shares[sid] = { id: sid, slotId, playerId, requestId: id, amount: slot.share, status: 'pending', payUntil: until, rebate: 0, pendingSubPoints: 0 };
      });
      return { ok: true, requestId: id };
    },

    payShare: (shareId, method) => {
      const result = apply((d) => takePayment(d, shareId, method, kycVerified));
      const s = get();
      const sh = s.shares[shareId];
      const slot = sh ? s.slots[sh.slotId] : undefined;
      if (!slot) return;
      if (result === 'refunded') s.showToast('That game filled up before your money arrived. It’s on its way back to you.');
      else if (slot.status === 'held' && slot.bookerId === ME_ID && slotShares(slot, s.shares).filter(holdsSeat).length === 1) s.showToast('It’s held. Invite people: it has 48 hours to fill.');
      else if (slot.status !== 'confirmed') s.showToast(`You’re in. ${slotWords(slot, s.turfs[slot.turfId]?.name)}`);
    },

    payForFriend: (slotId, guestName) => {
      const s = get();
      const slot = s.slots[slotId];
      const name = guestName.trim();
      if (!slot || (slot.status !== 'held' && slot.status !== 'confirmed')) return fail('That game isn’t taking players any more.');
      const inIt = slot.bookerId === ME_ID || slotShares(slot, s.shares).some((x) => x.playerId === ME_ID && holdsSeat(x));
      if (!inIt) return fail('Join the game first, then you can pay for a friend.');
      if (!name) return fail('Add your friend’s name, so the booker knows who’s coming.');
      if (openSeats(slot, s.shares) <= 0) return fail('The game is full.');
      const id = newId('sh');
      const now = Date.now();
      set((st) => ({ shares: { ...st.shares, [id]: { id, slotId, playerId: ME_ID, guestName: name.slice(0, 40), amount: slot.share, status: 'pending', payUntil: payWindow(slot, now), rebate: 0, pendingSubPoints: 0 } } }));
      return { ok: true, shareId: id };
    },

    openLateSeat: (slotId, playerId) => {
      const s = get();
      const slot = s.slots[slotId];
      const now = Date.now();
      if (!slot || slot.bookerId !== ME_ID) return fail('Only the booker opens late seats.');
      if (slot.status !== 'confirmed' || !slot.settledAt) return fail('The game hasn’t started yet. Invite them normally.');
      if (now < slotKickoff(slot) + LATE_JOIN_AFTER_MS) return fail('Late joins open 15 minutes after kick-off.');
      if (playerId === ME_ID) return fail('You’re already in.');
      const paid = slotShares(slot, s.shares).filter(holdsSeat);
      if (paid.some((x) => x.playerId === playerId && !x.guestName)) return fail('They’re already in this game.');
      if (paid.length >= slot.maxPlayers) return fail('The game is full.');
      const id = newId('sh');
      const share: Share = { id, slotId, playerId, amount: lateJoinShare(slot.price, paid.length), status: 'pending', payUntil: now + PAY_WINDOW_MS, rebate: 0, pendingSubPoints: 0, lateJoin: true };
      set((st) => ({ shares: { ...st.shares, [id]: share } }));
      return { ok: true, shareId: id };
    },

    setMaxPlayers: (slotId, n) =>
      apply((d) => {
        const slot = d.slots[slotId];
        if (!slot || slot.bookerId !== ME_ID || slot.status === 'released') return;
        const taken = slotShares(slot, d.shares).filter(holdsSeat).length;
        const max = Math.max(slot.minPlayers, taken, Math.min(slot.minPlayers + MAX_EXTRA, 22, Math.round(n)));
        d.slots[slotId] = { ...slot, maxPlayers: max };
        closeIfFull(d, slotId);
      }),

    leaveSlot: (slotId) =>
      apply((d) => {
        const slot = d.slots[slotId];
        if (!slot || slot.status !== 'held' || slot.bookerId === ME_ID) return;
        for (const sh of slotShares(slot, d.shares)) {
          if (sh.playerId !== ME_ID) continue;
          if (holdsSeat(sh)) refundShare(d, sh.id, 'left');
          else if (sh.status === 'pending') d.shares[sh.id] = { ...sh, status: 'lapsed' };
        }
        for (const r of Object.values(d.seatRequests))
          if (r.slotId === slotId && r.playerId === ME_ID && (r.status === 'pending' || r.status === 'approved')) d.seatRequests[r.id] = { ...r, status: 'withdrawn', decidedAt: Date.now() };
        syncBooking(d, slot);
      }),

    giveUpSeat: (slotId) =>
      apply((d) => {
        const slot = d.slots[slotId];
        if (!slot || slot.status !== 'confirmed') return;
        const mine = slotShares(slot, d.shares).find((x) => x.playerId === ME_ID && !x.guestName && x.status === 'paid');
        if (mine) d.shares[mine.id] = { ...mine, status: 'given_up' };
      }),

    cancelSlot: (slotId) =>
      apply((d) => {
        const slot = d.slots[slotId];
        if (!slot || slot.bookerId !== ME_ID || (slot.status !== 'pending' && slot.status !== 'held')) return;
        release(d, slotId, 'cancelled');
      }),

    declineHold: (slotId, reason) =>
      apply((d, s) => {
        const slot = d.slots[slotId];
        if (!slot || s.session?.role !== 'owner' || s.session.turfId !== slot.turfId || slot.status === 'released' || slotKickoff(slot) <= Date.now()) return;
        // A late cancel drops the turf in search (players' bonus points are server-side only).
        const t = d.turfs[slot.turfId];
        if (slot.status === 'confirmed' && t) d.turfs[slot.turfId] = { ...t, demoted: true };
        release(d, slotId, 'declined', reason.slice(0, 200));
      }),

    skipSlot: (slotId, undo) =>
      set((s) => {
        const night = nightKey();
        const ids = s.skipped.night === night ? s.skipped.ids : [];
        return { skipped: { night, ids: undo ? ids.filter((x) => x !== slotId) : [...new Set([...ids, slotId])] } };
      }),

    saveAutoJoin: ({ night, format, radiusKm, party, at }) => {
      const s = get();
      const friends = [...new Set(party)].filter((p) => p !== ME_ID);
      if (friends.length > MAX_PARTY) return fail(`Up to ${MAX_PARTY} friends: that’s a half-squad with you.`);
      if (friends.some((p) => s.connections[p] !== 'connected')) return fail('You can only bring players you’re connected with.');
      if (night < nightKey()) return fail('Pick a night in the next two weeks.');
      if (Object.values(s.autoJoins).filter((a) => a.status === 'waiting').length >= 3) return fail('You’re already looking for 3 games. Cancel one first.');
      const id = newId('aj');
      set((st) => ({ autoJoins: { ...st.autoJoins, [id]: { id, night, format, radiusKm, party: friends, at, status: 'waiting', createdAt: Date.now() } } }));
      return { ok: true, id, requestId: fireAutoJoin(id) };
    },

    cancelAutoJoin: (id) =>
      set((st) => {
        const a = st.autoJoins[id];
        return a?.status === 'waiting' ? { autoJoins: { ...st.autoJoins, [id]: { ...a, status: 'cancelled' } } } : {};
      }),

    soloTick: () => {
      for (const id of Object.keys(get().autoJoins)) fireAutoJoin(id);
      const s = get();
      const now = Date.now();
      const dirty =
        Object.values(s.slots).some(
          (x) =>
            (x.status === 'pending' && now - x.createdAt > HOLD_WINDOW_MS) ||
            (x.status === 'held' && !!x.payBy && now > x.payBy) ||
            (x.status === 'confirmed' && !x.settledAt && now >= slotKickoff(x)),
        ) ||
        Object.values(s.shares).some((x) => x.status === 'pending' && now > x.payUntil) ||
        Object.values(s.seatRequests).some((r) => r.status === 'pending' && now > r.expiresAt) ||
        Object.values(s.refunds).some((r) => r.status !== 'done' && now - r.createdAt > 8000) ||
        Object.values(s.payouts).some((p) => p.status === 'held' && kycVerified(p.turfId));
      if (!dirty) return;
      apply((d) => {
        for (const x of Object.values(d.slots)) {
          if (x.status === 'pending' && now - x.createdAt > HOLD_WINDOW_MS) {
            release(d, x.id, 'unpaid');
            if (x.bookerId === ME_ID) d.toasts.push(`Your hold on ${slotWords(x, d.turfs[x.turfId]?.name)} let go: the first share wasn’t paid`);
          } else if (x.status === 'held' && x.payBy && now > x.payBy) {
            const mine = x.bookerId === ME_ID || slotShares(x, d.shares).some((y) => y.playerId === ME_ID && holdsSeat(y));
            release(d, x.id, 'deadline');
            if (mine) d.toasts.push(`${slotWords(x, d.turfs[x.turfId]?.name)} didn’t fill in time. Your ৳${x.share} is on its way back`);
          } else if (x.status === 'confirmed' && !x.settledAt && now >= slotKickoff(x)) settle(d, x.id);
        }
        for (const sh of Object.values(d.shares)) {
          if (sh.status !== 'pending' || now <= sh.payUntil) continue;
          d.shares[sh.id] = { ...sh, status: 'lapsed' };
          const r = sh.requestId ? d.seatRequests[sh.requestId] : undefined;
          if (r && r.status === 'approved') d.seatRequests[r.id] = { ...r, status: 'expired', decidedAt: now };
        }
        for (const r of Object.values(d.seatRequests)) if (r.status === 'pending' && now > r.expiresAt) d.seatRequests[r.id] = { ...r, status: 'expired', decidedAt: now };
        // The demo's gateways answer in a few seconds.
        for (const r of Object.values(d.refunds)) {
          if (r.status === 'done' || now - r.createdAt <= 8000) continue;
          d.refunds[r.id] = { ...r, status: 'done', doneAt: now };
          const sh = r.shareId ? d.shares[r.shareId] : undefined;
          if (sh && sh.status === 'refunding') d.shares[sh.id] = { ...sh, status: 'refunded' };
          d.toasts.push(`Refunded: ৳${r.amount} is back ${r.method ? `in your ${r.method === 'Card' ? 'card account' : r.method}` : 'where you paid from'}`);
        }
        for (const p of Object.values(d.payouts)) if (p.status === 'held' && kycVerified(p.turfId)) d.payouts[p.id] = { ...p, status: 'due' };
      });
    },

    soloEvent: (e) => {
      const s = get();
      if (e.kind === 'slot.answered') {
        const r = s.seatRequests[e.requestId];
        if (!r || r.status !== 'pending' || r.playerId !== ME_ID) return;
        const slot = s.slots[r.slotId];
        if (!slot) return;
        const now = Date.now();
        if (!e.approve || openSeats(slot, s.shares) <= 0) {
          set((st) => ({ seatRequests: { ...st.seatRequests, [r.id]: { ...r, status: openSeats(slot, s.shares) <= 0 ? 'filled' : 'declined', decidedAt: now } } }));
          s.showToast(`${slotWords(slot, s.turfs[slot.turfId]?.name)} filled up. Here are more near you`);
          return;
        }
        apply((d) => {
          d.seatRequests[r.id] = { ...r, status: 'approved', decidedAt: now };
          const id = newId('sh');
          d.shares[id] = { id, slotId: slot.id, playerId: ME_ID, requestId: r.id, amount: slot.share, status: 'pending', payUntil: payWindow(slot, now), rebate: 0, pendingSubPoints: 0 };
          seatParty(d, slot, r, now);
          for (const o of Object.values(d.seatRequests))
            if (o.id !== r.id && o.playerId === ME_ID && o.status === 'pending' && d.slots[o.slotId]?.night === slot.night) d.seatRequests[o.id] = { ...o, status: 'withdrawn', decidedAt: now };
        });
        s.showToast(`You’re approved for ${slotWords(slot, s.turfs[slot.turfId]?.name)}. Pay ৳${slot.share} in 30 min to keep your seat`);
        return;
      }
      if (e.kind === 'slot.asked') {
        const slot = s.slots[e.slotId];
        if (!slot || slot.bookerId !== ME_ID || slot.status === 'released' || slot.status === 'pending' || s.blocked.includes(e.playerId)) return;
        if (Object.values(s.seatRequests).some((r) => r.slotId === slot.id && r.playerId === e.playerId)) return;
        if (slotShares(slot, s.shares).some((x) => x.playerId === e.playerId)) return;
        const now = Date.now();
        const id = newId('rq');
        set((st) => ({
          seatRequests: {
            ...st.seatRequests,
            [id]: { id, lobbyId: slot.lobbyId, slotId: slot.id, playerId: e.playerId, kind: 'ask', status: 'pending', note: e.note, createdAt: now, expiresAt: Math.min(now + ASK_WINDOW_MS, slot.payBy ?? Infinity, slotKickoff(slot)) },
          },
        }));
        s.showToast(`${s.players[e.playerId]?.name.split(' ')[0] ?? 'Someone'} asked to join your ${slotWords(slot)} game`);
        return;
      }
      // slot.paid: someone paid their share, in your slot or anyone's.
      const slot = s.slots[e.slotId];
      if (!slot || (slot.status !== 'held' && slot.status !== 'confirmed')) return;
      let shareId = e.shareId;
      if (!shareId) {
        if (openSeats(slot, s.shares) <= 0 || slotShares(slot, s.shares).some((x) => x.playerId === e.playerId)) return;
        shareId = newId('sh');
        const id = shareId;
        set((st) => ({ shares: { ...st.shares, [id]: { id, slotId: slot.id, playerId: e.playerId, amount: slot.share, status: 'pending', payUntil: Date.now() + PAY_WINDOW_MS, rebate: 0, pendingSubPoints: 0 } } }));
      }
      const r = apply((d) => takePayment(d, shareId!, Math.random() < 0.5 ? 'bKash' : 'Nagad', kycVerified));
      if (r === 'paid' && slot.bookerId === ME_ID && get().slots[slot.id]?.status !== 'confirmed') s.showToast(`${s.players[e.playerId]?.name.split(' ')[0] ?? 'Someone'} paid their share`);
    },
  };
}

/** What to save on the phone: everything the demo seed didn't start with, or that changed since. */
export function soloSaved(s: State) {
  const changed = <T,>(now: Record<string, T>, base: Record<string, T>) => Object.fromEntries(Object.entries(now).filter(([id, v]) => base[id] !== v));
  return {
    slots: changed(s.slots, SOLO_SEED.slots),
    shares: changed(s.shares, SOLO_SEED.shares),
    seatRequests: changed(s.seatRequests, SOLO_SEED.seatRequests),
    refunds: changed(s.refunds, SOLO_SEED.refunds),
    payouts: changed(s.payouts, SOLO_SEED.payouts),
    skipped: s.skipped,
    autoJoins: s.autoJoins,
  };
}

export type SoloSaved = ReturnType<typeof soloSaved>;

/** Folds what was saved back over a fresh seed. */
export function soloMerge(saved: Partial<SoloSaved> | undefined, current: State): Partial<State> {
  return {
    slots: { ...current.slots, ...(saved?.slots ?? {}) },
    shares: { ...current.shares, ...(saved?.shares ?? {}) },
    seatRequests: { ...current.seatRequests, ...(saved?.seatRequests ?? {}) },
    refunds: { ...current.refunds, ...(saved?.refunds ?? {}) },
    payouts: { ...current.payouts, ...(saved?.payouts ?? {}) },
    skipped: saved?.skipped ?? current.skipped,
    autoJoins: saved?.autoJoins ?? current.autoJoins,
  };
}

/** Your own wallet history needs no help; this keeps the types honest for the ledger kinds shares add. */
export type ShareTxnKind = Extract<WalletTxn['kind'], 'share' | 'split' | 'refund'>;
