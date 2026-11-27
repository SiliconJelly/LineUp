/**
 * Booking in shares, credit, referrals, Kickoff and turf calendars.
 *
 * Without a backend everything runs here on the phone, with friends and other
 * teams playing along on a timer so the whole flow can be tried. With one,
 * each action calls the database (src/backend/book.ts) and reloads.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import { distanceM, nightKey } from '@/data/game';
import { ME_ID } from '@/data/seed';
import type { BookKind, Credit, Position, ReschedulePass, Side, SlotGame, SoloRequest, Spot, TurfBlock, TurfCalendar } from '@/data/types';

import { areaCoords } from '@/data/nearby';
import { backendEnabled } from '@/backend/client';
import { useLineUp } from '@/store/useLineUp';

import {
  cancelTermsFor,
  PASS_DAYS,
  type CancelOutcome,
  fillLineup,
  moveSpot,
  organises,
  pickKits,
  shuffleLineup,
  availability,
  coreOn,
  HOLD_MIN,
  KICKOFF_CREDIT,
  newCode,
  nextNights,
  onSide,
  priceFor,
  REFERRAL_BONUS,
  REFERRAL_GOAL,
  seats,
  shareOf,
  slotStart,
  SOLO_PAY_MIN,
  teamCore,
  WELCOME_CREDIT,
} from './rules';

type Result<T = string> = { ok: T } | { error: string };

export type BookState = {
  /** Your username, without the @. */
  username: string | null;
  /** Who invited you, by username. */
  referredBy: string | null;
  /** Friends who joined LineUp from your link. */
  referrals: string[];
  /** Signed in with, or connected, Facebook. */
  facebook: boolean;
  /** Facebook connected and phone confirmed: inviting friends is open. */
  verified: boolean;
  /** LineUp friends, by player id: from Facebook, referrals and games. */
  friends: string[];
  credits: Credit[];
  /** Priority and reschedule credit at turfs where your team cancelled a booked game. */
  passes: ReschedulePass[];
  games: Record<string, SlotGame>;
  solos: SoloRequest[];
  blocks: TurfBlock[];
  calendars: Record<string, TurfCalendar>;
  /** An invite link opened before signing in, joined once you're in. */
  pendingInvite: string | null;
  /** Invite codes you made, by game. The server keeps only their digest, so this is the only copy. */
  myInvites: Record<string, { code: string; side?: Side }[]>;
  saveInvite: (gameId: string, code: string, side?: Side) => void;

  setPending: (p: { invite?: string | null; referredBy?: string | null }) => void;
  setVerified: (v: boolean) => void;
  /** Move a player, or change their position or number. Organisers arrange their side; anyone arranges themself. */
  setSpot: (gameId: string, playerId: string, patch: { position?: Position; shirt?: number; side?: Side }) => Result<null>;
  setKit: (gameId: string, side: Side, hex: string) => Result<null>;
  shuffle: (gameId: string) => Result<null>;
  /** The lineup arranged before booking, applied to the game once it's held. */
  applyDraft: (gameId: string, draft: { kits: { A: string; B: string }; spots: Spot[] }) => void;
  /** Kickoff, organised by LineUp: a nearby team waiting for opponents, or the nearest free pitch. */
  findKickoff: (k: { teamId: string; date: string; hourFrom: number; hourTo: number; perSide: number; minutes: 60 | 90; km: number }) => Result;
  claimUsername: (name: string, referral?: string | null) => void;
  connectFacebook: () => void;
  holdSlot: (g: { turfId: string; date: string; hour: number; minutes: 60 | 90; perSide: number; kind: BookKind; teamId?: string }) => Result;
  addPlayers: (gameId: string, ids: string[]) => Result<number>;
  payShare: (gameId: string, method: string) => Result<{ credit: number }>;
  leave: (gameId: string) => void;
  /** What the cancelling team got: everything back, a refund less the fee, or credit at the turf. */
  cancel: (gameId: string) => CancelOutcome | null;
  takeOn: (gameId: string, teamId: string) => Result;
  joinByCode: (code: string) => Result;
  requestSolo: (r: { date: string; hourFrom: number; hourTo: number; position?: Position; km: number }) => SoloRequest;
  cancelSolo: (id: string) => void;
  /** Demo: friends who got the link join and pay over the next few seconds. */
  demoFriendsJoin: (gameId: string) => void;
  /** Adds the turf's own block or walk-in; returns its id. */
  addBlock: (b: Omit<TurfBlock, 'id' | 'source'> & { id?: string }) => string;
  /** Moves, resizes or renames one of the turf's own blocks. */
  updateBlock: (id: string, patch: Partial<Pick<TurfBlock, 'startsAt' | 'endsAt' | 'title' | 'kind' | 'price'>>) => void;
  removeBlock: (id: string) => void;
  connectCalendar: (turfId: string, email: string) => void;
  syncCalendar: (turfId: string) => void;
  expire: () => void;
};

/** Credit you can spend anywhere. Reschedule credit is counted per turf (turfCredit). */
export const creditBalance = (s: Pick<BookState, 'credits'>) => s.credits.reduce((n, c) => n + (c.turfId ? 0 : c.amount), 0);
/** Your pass at a turf, while it lasts. */
export const passAt = (s: Pick<BookState, 'passes'>, turfId?: string, now = Date.now()) =>
  turfId ? s.passes.filter((p) => p.turfId === turfId && p.until > now).sort((a, b) => b.until - a.until)[0] : undefined;
/** Reschedule credit you can spend at this turf, while your pass there lasts. */
export const turfCredit = (s: Pick<BookState, 'credits' | 'passes'>, turfId?: string) =>
  passAt(s, turfId) ? Math.max(0, s.credits.reduce((n, c) => n + (c.turfId === turfId ? c.amount : 0), 0)) : 0;
/** Everything that comes off a share at this turf. */
export const creditFor = (s: Pick<BookState, 'credits' | 'passes'>, turfId?: string) => turfCredit(s, turfId) + Math.max(creditBalance(s), 0);
export const referralProgress = (s: Pick<BookState, 'referrals'>) => ({ joined: s.referrals.length, goal: REFERRAL_GOAL, done: s.referrals.length >= REFERRAL_GOAL });

/** Who captains a team, for who-arranges-which-side. */
const captainOf = (teamId?: string) => (teamId ? useLineUp.getState().teams[teamId]?.captainId : undefined);
/** A player's own position, which LineUp tries first when it deals out spots. */
const prefOf = (id: string) => useLineUp.getState().players[id]?.position;

const uid = (p: string) => `${p}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const credit = (amount: number, kind: Credit['kind'], title: string, gameId?: string, turfId?: string): Credit => ({ id: uid('cr'), amount, kind, title, at: Date.now(), gameId, turfId });

/** Credit you spent on a game, given back to where it came from, less `keep` (from credit you can spend anywhere first). */
function giveBack(credits: Credit[], gameId: string, title: string, keep = 0): Credit[] {
  const spent = new Map<string, number>();
  for (const c of credits) if (c.gameId === gameId && c.kind === 'spent') spent.set(c.turfId ?? '', (spent.get(c.turfId ?? '') ?? 0) - c.amount);
  const out: Credit[] = [];
  for (const [turf, amt] of [...spent].sort(([a], [b]) => (a ? 1 : 0) - (b ? 1 : 0))) {
    const take = Math.min(Math.max(keep, 0), amt);
    keep -= take;
    if (amt - take > 0) out.push(credit(amt - take, 'returned', title, gameId, turf || undefined));
  }
  return out;
}

/** Demo players who aren't in a game yet, people from nearby filling solo spots. */
function strangers(g: SlotGame, n: number) {
  const players = useLineUp.getState().players;
  const taken = new Set(g.spots.map((s) => s.playerId));
  return Object.keys(players)
    .filter((id) => id !== ME_ID && !taken.has(id))
    .sort(() => Math.random() - 0.5)
    .slice(0, n);
}

const timers = new Set<ReturnType<typeof setTimeout>>();
const later = (ms: number, fn: () => void) => {
  const t = setTimeout(() => {
    timers.delete(t);
    fn();
  }, ms);
  timers.add(t);
};

/** Marks a spot paid; books the pitch once every share is in, and pays captains for solo players. */
function settle(g: SlotGame, playerId: string, used: number): { game: SlotGame; earned: Credit[] } {
  const now = Date.now();
  const first = !g.spots.some((s) => s.paidAt);
  const spots = g.spots.map((s) => (s.playerId === playerId && !s.paidAt ? { ...s, paidAt: now, credit: used, payBy: undefined } : s));
  let game: SlotGame = { ...g, spots };
  if (first && playerId === g.hostId) game.holdUntil = Math.max(now + HOLD_MIN * 60_000, slotStart(g.date, g.hour) - 3 * 3600_000);
  const earned: Credit[] = [];
  if (spots.filter((s) => s.paidAt).length >= seats(g)) {
    game = { ...game, status: 'confirmed', holdUntil: undefined };
    if (g.kind === 'kickoff') {
      const solosA = onSide(game, 'A').filter((s) => s.via === 'solo').length;
      if (g.hostId === ME_ID && solosA) earned.push(credit(solosA * KICKOFF_CREDIT, 'kickoff', `Kickoff: ${solosA} solo players joined your side`, g.id));
      const hostB = game.spots.find((s) => s.side === 'B' && s.via === 'host');
      const solosB = onSide(game, 'B').filter((s) => s.via === 'solo').length;
      if (hostB?.playerId === ME_ID && solosB) earned.push(credit(solosB * KICKOFF_CREDIT, 'kickoff', `Kickoff: ${solosB} solo players joined your side`, g.id));
    }
  }
  return { game, earned };
}

/** Seed: a Kickoff another team started, waiting for a team to take it on, and a night blocked on a calendar. */
function seedGames(): Record<string, SlotGame> {
  const nights = nextNights(4);
  const date = nights[2].key;
  const g: SlotGame = {
    id: 'ko-mirpur',
    turfId: 'f-mirpur',
    date,
    hour: 21,
    minutes: 60,
    perSide: 5,
    kind: 'kickoff',
    status: 'forming',
    price: 2200,
    share: 220,
    hostId: 'p-jisan',
    teamId: 't-mirpur',
    holdUntil: slotStart(date, 21) - 3 * 3600_000,
    invites: [{ code: 'mirpur10', side: 'A' }],
    spots: [
      { playerId: 'p-jisan', side: 'A', via: 'host', teamId: 't-mirpur', paidAt: Date.now() - 3600_000 },
      { playerId: 'p-sakib', side: 'A', via: 'team', teamId: 't-mirpur', paidAt: Date.now() - 3000_000 },
      { playerId: 'p-tahmid', side: 'A', via: 'team', teamId: 't-mirpur' },
    ],
    createdAt: Date.now() - 4000_000,
  };
  const h: SlotGame = {
    id: 'ko-bash',
    turfId: 'f-bash',
    date: nights[1].key,
    hour: 20,
    minutes: 90,
    perSide: 5,
    kind: 'kickoff',
    status: 'forming',
    price: 3600,
    share: 360,
    hostId: 'p-mahin',
    teamId: 't-bash',
    holdUntil: slotStart(nights[1].key, 20) - 3 * 3600_000,
    invites: [{ code: 'bashblk1', side: 'A' }],
    spots: [
      { playerId: 'p-mahin', side: 'A', via: 'host', teamId: 't-bash', paidAt: Date.now() - 7200_000 },
      { playerId: 'p-ridwan', side: 'A', via: 'team', teamId: 't-bash', paidAt: Date.now() - 7000_000 },
      { playerId: 'p-nafisa', side: 'A', via: 'team', teamId: 't-bash', paidAt: Date.now() - 6000_000 },
    ],
    createdAt: Date.now() - 8000_000,
  };
  return { [g.id]: g, [h.id]: h };
}

const seedBlocks = (): TurfBlock[] => {
  const date = nextNights(3)[1].key;
  return [{ id: 'blk-seed', turfId: 'f-kala', startsAt: slotStart(date, 22), endsAt: slotStart(date, 23), title: 'Academy training', source: 'calendar' }];
};

export const useBook = create<BookState>()(
  persist(
    (set, get) => ({
      username: null,
      referredBy: null,
      // A live build starts empty and fills in from the server; only the offline demo has example games.
      referrals: backendEnabled ? [] : ['p-nafisa', 'p-zarif', 'p-ishrat', 'p-ridwan', 'p-fahim', 'p-imran', 'p-arif'],
      facebook: false,
      verified: false,
      friends: backendEnabled ? [] : ['p-tasnia', 'p-nabil', 'p-rakin', 'p-labiba', 'p-rumana'],
      credits: backendEnabled ? [] : [credit(WELCOME_CREDIT, 'welcome', `Sign-up bonus: ৳${WELCOME_CREDIT} off your first booking`)],
      passes: [],
      games: backendEnabled ? {} : seedGames(),
      solos: [],
      blocks: backendEnabled ? [] : seedBlocks(),
      calendars: {},
      pendingInvite: null,
      myInvites: {},
      saveInvite: (gameId, code, side) =>
        set((s) => {
          const list = (s.myInvites[gameId] ?? []).filter((i) => i.side !== side);
          const next = [{ code, side }, ...list];
          const g = s.games[gameId];
          return { myInvites: { ...s.myInvites, [gameId]: next }, games: g ? { ...s.games, [gameId]: { ...g, invites: next } } : s.games };
        }),

      setVerified: (verified) => set({ verified }),

      setSpot: (gameId, playerId, patch) => {
        const g = get().games[gameId];
        if (!g || g.status === 'cancelled') return { error: 'That game isn’t on.' };
        const spot = g.spots.find((x) => x.playerId === playerId);
        if (!spot) return { error: 'They aren’t in this game.' };
        const lead = (side: Side) => organises(g, ME_ID, side, captainOf);
        if (!(lead(spot.side) || playerId === ME_ID)) return { error: 'Only the organiser arranges other players.' };
        const side = patch.side ?? spot.side;
        if (side !== spot.side && (g.kind !== 'squad' || !lead(side))) return { error: 'Only the host moves players between sides.' };
        const r = moveSpot(g, playerId, patch, prefOf);
        if ('error' in r) return r;
        set((s) => ({ games: { ...s.games, [gameId]: r.ok } }));
        return { ok: null };
      },

      setKit: (gameId, side, hex) => {
        const g = get().games[gameId];
        if (!g || !organises(g, ME_ID, side, captainOf)) return { error: 'Only the organiser picks the kit.' };
        const kits = g.kits ?? pickKits();
        if ((side === 'A' ? kits.B : kits.A).toLowerCase() === hex.toLowerCase()) return { error: 'The other side wears that. Pick another.' };
        set((s) => ({ games: { ...s.games, [gameId]: { ...g, kits: { ...kits, [side]: hex } } } }));
        return { ok: null };
      },

      shuffle: (gameId) => {
        const g = get().games[gameId];
        if (!g) return { error: 'That game isn’t on.' };
        const sides = (['A', 'B'] as Side[]).filter((sd) => organises(g, ME_ID, sd, captainOf));
        if (!sides.length) return { error: 'Only the organiser shuffles the lineup.' };
        set((s) => ({ games: { ...s.games, [gameId]: shuffleLineup(g, sides, prefOf) } }));
        return { ok: null };
      },

      applyDraft: (gameId, draft) =>
        set((s) => {
          const g = s.games[gameId];
          if (!g) return s;
          const placed = g.spots.map((x) => {
            const d = draft.spots.find((y) => y.playerId === x.playerId);
            return d ? { ...x, side: d.side, position: d.position, shirt: d.shirt } : x;
          });
          return { games: { ...s.games, [gameId]: fillLineup({ ...g, kits: draft.kits, spots: placed }, prefOf) } };
        }),

      findKickoff: ({ teamId, date, hourFrom, hourTo, perSide, minutes, km }) => {
        get().expire();
        const lu = useLineUp.getState();
        if (lu.teams[teamId]?.captainId !== ME_ID) return { error: 'Kickoff is for captains: pick your team.' };
        const here = lu.here?.coords ?? areaCoords(lu.players[ME_ID]?.area ?? 'Dhanmondi');
        const within = (turfId: string) => {
          const t = lu.turfs[turfId];
          return !!t && distanceM(here, t.coords) <= km * 1000;
        };
        // A team nearby is already waiting for opponents: take them on.
        const waiting = openKickoffs(get().games)
          .filter((g) => g.date === date && g.hour >= hourFrom && g.hour <= hourTo && g.perSide === perSide && g.minutes === minutes && g.teamId !== teamId && within(g.turfId))
          .sort((a, b) => distanceM(here, lu.turfs[a.turfId].coords) - distanceM(here, lu.turfs[b.turfId].coords))[0];
        if (waiting) return get().takeOn(waiting.id, teamId);
        // Otherwise hold the nearest free pitch in those hours.
        const format = `${perSide}-a-side` as const;
        const turfs = Object.values(lu.turfs)
          .filter((t) => t.formats.includes(format as never) && within(t.id))
          .sort((a, b) => distanceM(here, a.coords) - distanceM(here, b.coords));
        for (const t of turfs) {
          const slot = availability(t, date, Object.values(get().games), get().blocks).find((x) => x.hour >= hourFrom && x.hour <= hourTo && x.state === 'free' && x.minutesFree >= minutes);
          if (slot) return get().holdSlot({ turfId: t.id, date, hour: slot.hour, minutes, perSide, kind: 'kickoff', teamId });
        }
        return { error: `No pitch is free within ${km} km then. Try a wider distance or another night.` };
      },

      setPending: ({ invite, referredBy }) =>
        set((s) => ({ pendingInvite: invite === undefined ? s.pendingInvite : invite, referredBy: referredBy === undefined ? s.referredBy : (s.referredBy ?? referredBy) })),

      claimUsername: (name, referral) =>
        set((s) => {
          const credits = s.credits.some((c) => c.kind === 'welcome') ? s.credits : [...s.credits, credit(WELCOME_CREDIT, 'welcome', `Sign-up bonus: ৳${WELCOME_CREDIT} off your first booking`)];
          return { username: name.trim().toLowerCase(), referredBy: referral?.trim().toLowerCase() || s.referredBy, credits };
        }),

      connectFacebook: () =>
        set((s) => {
          // Facebook tells an app only about friends who also use it.
          const fb = ['p-sakib', 'p-mahin', 'p-nafisa', 'p-fahim'];
          return { facebook: true, friends: [...new Set([...s.friends, ...fb])] };
        }),

      holdSlot: ({ turfId, date, hour, minutes, perSide, kind, teamId }) => {
        get().expire();
        const lu = useLineUp.getState();
        const turf = lu.turfs[turfId];
        if (!turf) return { error: 'That turf isn’t on LineUp.' };
        const slot = availability(turf, date, Object.values(get().games), get().blocks).find((x) => x.hour === hour);
        if (!slot || slot.state !== 'free' || slot.minutesFree < minutes) return { error: `That slot isn’t free for ${minutes} minutes. Pick another.` };
        if (kind === 'kickoff' && (!teamId || lu.teams[teamId]?.captainId !== ME_ID)) return { error: 'Kickoff is for captains: pick your team.' };
        const price = priceFor(turf, minutes);
        const id = uid('sg');
        const game: SlotGame = {
          id,
          turfId,
          date,
          hour,
          minutes,
          perSide,
          kind,
          status: 'forming',
          price,
          share: shareOf(price, perSide),
          hostId: ME_ID,
          teamId,
          holdUntil: Date.now() + HOLD_MIN * 60_000,
          invites: [{ code: newCode(), side: kind === 'kickoff' ? 'A' : undefined }],
          spots: [{ playerId: ME_ID, side: 'A', via: 'host', teamId }],
          createdAt: Date.now(),
        };
        set((s) => ({ games: { ...s.games, [id]: game } }));
        return { ok: id };
      },

      addPlayers: (gameId, ids) => {
        const g = get().games[gameId];
        if (!g || g.status !== 'forming') return { error: 'That game isn’t taking players.' };
        const lu = useLineUp.getState();
        const fresh = ids.filter((id) => !g.spots.some((s) => s.playerId === id));
        let spots: Spot[] = g.spots;
        if (g.kind === 'kickoff') {
          const side: Side = g.teamB && lu.teams[g.teamB]?.captainId === ME_ID ? 'B' : 'A';
          const teamId = side === 'A' ? g.teamId : g.teamB;
          const room = teamCore(g.perSide) - coreOn(g, side);
          if (fresh.length > room) return { error: `Your side brings ${teamCore(g.perSide)}. There’s room for ${Math.max(room, 0)} more: LineUp adds the last two.` };
          spots = [...g.spots, ...fresh.map((playerId) => ({ playerId, side, via: 'team' as const, teamId }))];
        } else {
          const room = seats(g) - g.spots.length;
          if (fresh.length > room) return { error: `There’s room for ${room} more.` };
          for (const playerId of fresh) {
            const a = spots.filter((s) => s.side === 'A').length;
            const b = spots.filter((s) => s.side === 'B').length;
            spots = [...spots, { playerId, side: a <= b ? 'A' : 'B', via: 'friend' }];
          }
        }
        const next = { ...g, spots };
        set((s) => ({ games: { ...s.games, [gameId]: next }, friends: [...new Set([...s.friends, ...fresh])] }));
        if (g.kind === 'kickoff') fillKickoff(gameId);
        // Demo: the friends you added pay their shares over the next few seconds.
        fresh.forEach((id, i) => later(2500 + i * 1400, () => payAs(gameId, id)));
        return { ok: fresh.length };
      },

      payShare: (gameId) => {
        const s = get();
        const g = s.games[gameId];
        if (!g || g.status !== 'forming') return { error: 'That game is settled.' };
        const spot = g.spots.find((x) => x.playerId === ME_ID);
        if (!spot) return { error: 'You’re not in this game.' };
        if (spot.paidAt) return { error: 'You’ve paid your share.' };
        // Reschedule credit at this turf goes first, then credit you can spend anywhere.
        const fromTurf = Math.min(turfCredit(s, g.turfId), g.share);
        const fromAny = Math.min(Math.max(creditBalance(s), 0), g.share - fromTurf);
        const used = fromTurf + fromAny;
        const title = `${useLineUp.getState().turfs[g.turfId]?.name ?? 'Pitch'} share`;
        const { game, earned } = settle(g, ME_ID, used);
        set((st) => ({
          games: { ...st.games, [gameId]: game },
          credits: [
            ...st.credits,
            ...(fromTurf ? [credit(-fromTurf, 'spent', title, gameId, g.turfId)] : []),
            ...(fromAny ? [credit(-fromAny, 'spent', title, gameId)] : []),
            ...earned,
          ],
        }));
        return { ok: { credit: used } };
      },

      leave: (gameId) =>
        set((s) => {
          const g = s.games[gameId];
          if (!g) return s;
          return { games: { ...s.games, [gameId]: { ...g, spots: g.spots.filter((x) => x.playerId !== ME_ID || x.paidAt) } }, solos: s.solos.map((r) => (r.gameId === gameId ? { ...r, status: 'cancelled' as const } : r)) };
        }),

      cancel: (gameId) => {
        const s = get();
        const g = s.games[gameId];
        if (!g || g.status === 'cancelled') return null;
        const spot = g.spots.find((x) => x.playerId === ME_ID);
        const terms = spot?.paidAt ? cancelTermsFor(g, spot, spot.side) : null;
        const outcome = g.status === 'forming' ? 'full' : (terms?.outcome ?? 'full');
        let credits = s.credits;
        let passes = s.passes;
        if (terms?.outcome === 'full') credits = [...credits, ...giveBack(credits, gameId, 'Back from a cancelled game')];
        else if (terms?.outcome === 'refund') credits = [...credits, ...giveBack(credits, gameId, 'Back from a cancelled game', (spot?.credit ?? 0) - terms.creditBack)];
        else if (terms?.outcome === 'credit' && terms.turfCredit > 0) credits = [...credits, credit(terms.turfCredit, 'reschedule', 'Reschedule credit: rebook within 30 days', gameId, g.turfId)];
        if (terms && terms.outcome !== 'full') passes = [...passes, { turfId: g.turfId, until: Date.now() + PASS_DAYS * 86_400_000 }];
        set({ games: { ...s.games, [gameId]: { ...g, status: 'cancelled', holdUntil: undefined } }, credits, passes });
        return outcome;
      },

      takeOn: (gameId, teamId) => {
        const g = get().games[gameId];
        const lu = useLineUp.getState();
        if (!g || g.kind !== 'kickoff' || g.status !== 'forming') return { error: 'That Kickoff isn’t open.' };
        if (g.teamB) return { error: 'Another team got there first.' };
        if (lu.teams[teamId]?.captainId !== ME_ID || teamId === g.teamId) return { error: 'Pick a team you captain.' };
        const next: SlotGame = {
          ...g,
          teamB: teamId,
          invites: [...g.invites, { code: newCode(), side: 'B' }],
          spots: [...g.spots.filter((s) => s.playerId !== ME_ID), { playerId: ME_ID, side: 'B', via: 'host', teamId }],
        };
        set((s) => ({ games: { ...s.games, [gameId]: next } }));
        // Demo: the other side finishes filling and paying.
        demoSideA(gameId);
        return { ok: gameId };
      },

      joinByCode: (code) => {
        const c = code.trim().toLowerCase();
        const g = Object.values(get().games).find((x) => x.invites.some((i) => i.code === c));
        if (!g) return { error: 'That invite link doesn’t work any more.' };
        if (g.status !== 'forming') return { error: 'That game isn’t taking players.' };
        if (g.spots.some((s) => s.playerId === ME_ID)) return { ok: g.id };
        const inv = g.invites.find((i) => i.code === c)!;
        let side: Side;
        if (g.kind === 'kickoff') {
          side = inv.side ?? 'A';
          if (coreOn(g, side) >= teamCore(g.perSide)) return { error: `That side has its ${teamCore(g.perSide)} players. LineUp adds the last two.` };
        } else {
          if (g.spots.length >= seats(g)) return { error: 'That game is full.' };
          side = onSide(g, 'A').length <= onSide(g, 'B').length ? 'A' : 'B';
        }
        const spot: Spot = { playerId: ME_ID, side, via: g.kind === 'kickoff' ? 'team' : 'friend', teamId: side === 'A' ? g.teamId : g.teamB };
        set((s) => ({ games: { ...s.games, [g.id]: { ...g, spots: [...g.spots, spot] } }, friends: [...new Set([...s.friends, g.hostId])] }));
        return { ok: g.id };
      },

      requestSolo: ({ date, hourFrom, hourTo, position, km }) => {
        const r: SoloRequest = { id: uid('solo'), date, hourFrom, hourTo, position, km, status: 'waiting', at: Date.now() };
        set((s) => ({ solos: [...s.solos.filter((x) => !(x.date === date && x.status === 'waiting')), r] }));
        // LineUp looks for a Kickoff side with room in those hours.
        later(1800, () => matchMe(r.id));
        return r;
      },

      cancelSolo: (id) => set((s) => ({ solos: s.solos.map((r) => (r.id === id && r.status === 'waiting' ? { ...r, status: 'cancelled' } : r)) })),

      demoFriendsJoin: (gameId) => {
        const g = get().games[gameId];
        if (!g || g.status !== 'forming' || g.kind !== 'squad') return;
        const pool = [...new Set([...get().friends, ...strangers(g, 12)])].filter((id) => id !== ME_ID && !g.spots.some((s) => s.playerId === id));
        const room = seats(g) - g.spots.length;
        pool.slice(0, room).forEach((id, i) =>
          later(1500 + i * 1100, () => {
            const cur = get().games[gameId];
            if (!cur || cur.status !== 'forming' || cur.spots.length >= seats(cur) || cur.spots.some((s) => s.playerId === id)) return;
            const a = onSide(cur, 'A').length;
            const b = onSide(cur, 'B').length;
            set((s) => ({ games: { ...s.games, [gameId]: { ...cur, spots: [...cur.spots, { playerId: id, side: a <= b ? 'A' : 'B', via: 'friend' }] } } }));
            later(1600, () => payAs(gameId, id));
          }),
        );
      },

      addBlock: (b) => {
        const id = b.id ?? uid('blk');
        set((s) => ({ blocks: [...s.blocks, { ...b, id, source: 'owner' }] }));
        return id;
      },
      updateBlock: (id, patch) => set((s) => ({ blocks: s.blocks.map((b) => (b.id === id && b.source === 'owner' ? { ...b, ...patch } : b)) })),
      removeBlock: (id) => set((s) => ({ blocks: s.blocks.filter((b) => b.id !== id || b.source === 'calendar') })),

      connectCalendar: (turfId, email) => {
        set((s) => ({ calendars: { ...s.calendars, [turfId]: { turfId, shareWith: email.trim(), calendarId: `lineup-${turfId}@group.calendar.google.com` } } }));
        later(1200, () => get().syncCalendar(turfId));
      },

      syncCalendar: (turfId) =>
        set((s) => {
          const cal = s.calendars[turfId];
          if (!cal) return s;
          // Demo: an event the owner added in Google Calendar comes back as a block.
          const date = nextNights(4)[3].key;
          const pulled: TurfBlock = { id: `gcal-${turfId}`, turfId, startsAt: slotStart(date, 18), endsAt: slotStart(date, 20), title: 'Corporate booking (Google Calendar)', source: 'calendar' };
          return { calendars: { ...s.calendars, [turfId]: { ...cal, syncedAt: Date.now() } }, blocks: [...s.blocks.filter((b) => b.id !== pulled.id), pulled] };
        }),

      expire: () =>
        set((s) => {
          const now = Date.now();
          let changed = false;
          const games = { ...s.games };
          const credits = [...s.credits];
          for (const g of Object.values(games)) {
            if (g.status !== 'forming') continue;
            // Solo players who didn't pay in time lose the spot.
            const spots = g.spots.filter((x) => !(x.via === 'solo' && !x.paidAt && x.payBy && x.payBy < now && x.playerId !== ME_ID));
            if (spots.length !== g.spots.length) {
              games[g.id] = { ...g, spots };
              changed = true;
            }
            if (g.holdUntil && g.holdUntil < now) {
              games[g.id] = { ...games[g.id], status: 'cancelled', holdUntil: undefined };
              if (g.spots.some((x) => x.playerId === ME_ID && x.paidAt)) credits.push(...giveBack(credits, g.id, 'Back: the game didn’t fill in time'));
              changed = true;
            }
          }
          return changed ? { games, credits } : s;
        }),
    }),
    {
      name: backendEnabled ? 'lineup-book-live' : 'lineup-book',
      version: 1,
      storage: createJSONStorage(() => AsyncStorage),
      partialize: (s) => ({
        username: s.username,
        referredBy: s.referredBy,
        referrals: s.referrals,
        facebook: s.facebook,
        verified: s.verified,
        friends: s.friends,
        credits: s.credits,
        passes: s.passes,
        games: s.games,
        solos: s.solos,
        blocks: s.blocks,
        calendars: s.calendars,
        pendingInvite: s.pendingInvite,
        myInvites: s.myInvites,
      }),
    },
  ),
);

/** Demo: someone else pays their share. */
function payAs(gameId: string, playerId: string) {
  const s = useBook.getState();
  const g = s.games[gameId];
  if (!g || g.status !== 'forming' || !g.spots.some((x) => x.playerId === playerId && !x.paidAt)) return;
  const { game, earned } = settle(g, playerId, 0);
  useBook.setState((st) => ({ games: { ...st.games, [gameId]: game }, credits: [...st.credits, ...earned] }));
  if (game.status === 'confirmed' && game.spots.some((x) => x.playerId === ME_ID)) {
    useLineUp.getState().showToast(`Booked: everyone paid. ${game.kind === 'kickoff' ? 'Kickoff' : 'Your game'} is on`);
  }
}

/** Puts solo players into a Kickoff side once its team has its core, as the server's matcher does. */
function fillKickoff(gameId: string) {
  const g = useBook.getState().games[gameId];
  if (!g || g.kind !== 'kickoff' || g.status !== 'forming') return;
  for (const side of ['A', 'B'] as Side[]) {
    if (side === 'B' && !g.teamB) continue;
    if (coreOn(g, side) < teamCore(g.perSide)) continue;
    const need = g.perSide - onSide(g, side).length;
    if (need <= 0) continue;
    later(2200, () => {
      const cur = useBook.getState().games[gameId];
      if (!cur || cur.status !== 'forming') return;
      const still = cur.perSide - onSide(cur, side).length;
      const added = strangers(cur, still).map((playerId) => ({ playerId, side, via: 'solo' as const, payBy: Date.now() + SOLO_PAY_MIN * 60_000 }));
      if (!added.length) return;
      useBook.setState((st) => ({ games: { ...st.games, [gameId]: { ...cur, spots: [...cur.spots, ...added] } } }));
      if (cur.spots.some((x) => x.playerId === ME_ID)) useLineUp.getState().showToast(`LineUp added ${added.length} solo players to your side`);
      added.forEach((a, i) => later(2000 + i * 1200, () => payAs(gameId, a.playerId)));
    });
  }
  // Demo: a nearby team takes on your Kickoff.
  if (!g.teamB && g.hostId === ME_ID && coreOn(g, 'A') >= teamCore(g.perSide)) {
    later(4200, () => {
      const cur = useBook.getState().games[gameId];
      if (!cur || cur.teamB || cur.status !== 'forming') return;
      const lu = useLineUp.getState();
      const team = Object.values(lu.teams).find((t) => t.captainId !== ME_ID && t.memberIds.length >= teamCore(cur.perSide));
      if (!team) return;
      const core = team.memberIds.filter((id) => !cur.spots.some((s) => s.playerId === id)).slice(0, teamCore(cur.perSide));
      const spots: Spot[] = core.map((playerId, i) => ({ playerId, side: 'B', via: i === 0 ? 'host' : 'team', teamId: team.id }));
      useBook.setState((st) => ({ games: { ...st.games, [gameId]: { ...cur, teamB: team.id, invites: [...cur.invites, { code: newCode(), side: 'B' }], spots: [...cur.spots, ...spots] } } }));
      lu.showToast(`${team.name} took on your Kickoff`);
      core.forEach((id, i) => later(1500 + i * 900, () => payAs(gameId, id)));
      fillKickoff(gameId);
    });
  }
}

/** Demo: after you take on a Kickoff, its first side finishes and solo players arrive. */
function demoSideA(gameId: string) {
  const g = useBook.getState().games[gameId];
  if (!g) return;
  g.spots.filter((s) => s.side === 'A' && !s.paidAt).forEach((s, i) => later(1500 + i * 800, () => payAs(gameId, s.playerId)));
  fillKickoff(gameId);
}

/** Demo: the matcher finds a side for a waiting solo request. */
function matchMe(requestId: string) {
  const s = useBook.getState();
  const r = s.solos.find((x) => x.id === requestId);
  if (!r || r.status !== 'waiting') return;
  const g = Object.values(s.games).find(
    (x) =>
      x.kind === 'kickoff' &&
      x.status === 'forming' &&
      x.date === r.date &&
      x.hour >= r.hourFrom &&
      x.hour <= r.hourTo &&
      !x.spots.some((p) => p.playerId === ME_ID) &&
      (['A', 'B'] as Side[]).some((side) => (side === 'A' || x.teamB) && coreOn(x, side) >= teamCore(x.perSide) && onSide(x, side).length < x.perSide),
  );
  if (!g) return;
  const side = (['A', 'B'] as Side[]).find((sd) => (sd === 'A' || g.teamB) && coreOn(g, sd) >= teamCore(g.perSide) && onSide(g, sd).length < g.perSide)!;
  const spot: Spot = { playerId: ME_ID, side, via: 'solo', payBy: Date.now() + SOLO_PAY_MIN * 60_000 };
  useBook.setState((st) => ({
    games: { ...st.games, [g.id]: { ...g, spots: [...g.spots, spot] } },
    solos: st.solos.map((x) => (x.id === requestId ? { ...x, status: 'matched', gameId: g.id } : x)),
  }));
  useLineUp.getState().showToast(`You’re in a Kickoff. Pay your share within ${SOLO_PAY_MIN} minutes`);
}


/** Games you're in, next first. */
export const myGames = (games: Record<string, SlotGame>) =>
  Object.values(games)
    .filter((g) => g.spots.some((s) => s.playerId === ME_ID) && g.status !== 'cancelled' && slotStart(g.date, g.hour) + g.minutes * 60_000 > Date.now())
    .sort((a, b) => slotStart(a.date, a.hour) - slotStart(b.date, b.hour));

/** Kickoffs a team could take on: forming, no opponent yet, not yours. */
export const openKickoffs = (games: Record<string, SlotGame>) =>
  Object.values(games)
    .filter((g) => g.kind === 'kickoff' && g.status === 'forming' && !g.teamB && g.hostId !== ME_ID && slotStart(g.date, g.hour) > Date.now())
    .sort((a, b) => slotStart(a.date, a.hour) - slotStart(b.date, b.hour));

/** The referral bonus, once 10 friends have joined. */
export function checkReferralBonus() {
  const s = useBook.getState();
  if (s.referrals.length >= REFERRAL_GOAL && !s.credits.some((c) => c.kind === 'referral')) {
    useBook.setState({ credits: [...s.credits, credit(REFERRAL_BONUS, 'referral', `${REFERRAL_GOAL} friends joined: ৳${REFERRAL_BONUS} more off`)] });
  }
}

/** Tonight's key, re-exported for screens. */
export const tonight = () => nightKey();

/**
 * Everyone who joins a game gets a position and a number straight away, and
 * every game gets its kits, wherever they joined from: like the server's
 * trigger. Runs after any change, and once on launch.
 */
function dealOut() {
  const { games } = useBook.getState();
  let next: Record<string, SlotGame> | null = null;
  for (const g of Object.values(games)) {
    if (g.status === 'cancelled') continue;
    const teams = useLineUp.getState().teams;
    const withTeamKit = g.kits ? g : { ...g, kits: pickKits(g.teamId ? teams[g.teamId]?.kit : undefined, g.teamB ? teams[g.teamB]?.kit : undefined) };
    const filled = fillLineup(withTeamKit, prefOf);
    if (filled !== g) (next ??= { ...games })[g.id] = filled;
  }
  if (next) useBook.setState({ games: next });
}
useBook.subscribe((s, prev) => {
  if (s.games !== prev.games) dealOut();
});
useBook.persist.onFinishHydration(dealOut);
// Not while the web server renders the page: there's no storage there.
if (typeof window !== 'undefined') setTimeout(dealOut, 0);
