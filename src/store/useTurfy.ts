import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import { DAY } from '@/data/business';
import type { LatLng } from '@/data/dhaka';
import { clockMs, periods } from '@/data/game';
import { formatSize, spotsLeft } from '@/data/nearby';
import * as seed from '@/data/seed';
import type {
  Booking,
  Chat,
  ChatMessage,
  Format,
  Game,
  GameEvent,
  GameMode,
  Lobby,
  Match,
  MatchEvent,
  Member,
  Payment,
  PayMethod,
  Plan,
  Player,
  Position,
  Role,
  Session,
  Side,
  Team,
  Tournament,
  Turf,
  WalletMethod,
  WalletTxn,
} from '@/data/types';

export const ME_ID = seed.ME_ID;

export interface Toast {
  id: number;
  text: string;
}

interface State {
  players: Record<string, Player>;
  teams: Record<string, Team>;
  turfs: Record<string, Turf>;
  matches: Record<string, Match>;
  tournaments: Record<string, Tournament>;
  lobbies: Lobby[];
  chats: Record<string, Chat>;
  /** Player ids already shown in the matchmaking stack. */
  seen: string[];
  /** Player ids you asked to connect with, and whether they accepted. */
  connections: Record<string, 'pending' | 'connected'>;
  registeredTournaments: string[];
  /** Who is signed in on this phone, or null. */
  session: Session | null;
  bookings: Record<string, Booking>;
  plans: Record<string, Plan>;
  members: Record<string, Member>;
  payments: Record<string, Payment>;
  /** Games refereed in the app. Saved on the device and fed into player stats. */
  games: Record<string, Game>;
  /** Teams you asked to join. */
  teamRequests: string[];
  /** Your last GPS fix, when you've allowed location. Not saved. */
  here: { coords: LatLng; accuracy?: number } | null;
  /** Turfy wallet history. The balance is the sum. */
  walletTxns: WalletTxn[];
  toast: Toast | null;

  // actions
  bookSlot: (turfId: string, hour: number) => void;
  joinLobby: (lobbyId: string) => void;
  leaveLobby: (lobbyId: string) => void;
  connect: (playerId: string) => void;
  acceptConnection: (playerId: string) => void;
  pass: (playerId: string) => void;
  sendMessage: (chatId: string, text: string, fromId?: string) => void;
  openChatWith: (playerId: string) => string;
  markRead: (chatId: string) => void;
  registerTeam: (tournamentId: string) => void;
  applyMatchEvent: (matchId: string, event: MatchEvent) => void;
  tickMatch: (matchId: string) => void;
  lobbyJoinedBy: (lobbyId: string, playerId: string) => void;
  showToast: (text: string) => void;

  // nearby: open games, slots and teams
  setHere: (here: State['here']) => void;
  hostLobby: (g: { turfId: string; hour: number; format: Format; level: Lobby['level']; wants: Position[]; note: string }) => string;
  cancelLobby: (lobbyId: string) => void;
  /** Book the slot for an open game you host. Happens by itself when it fills. */
  confirmLobby: (lobbyId: string) => void;
  inviteToLobby: (lobbyId: string, playerId: string) => void;
  lobbyOpened: (lobby: Lobby) => void;
  slotTaken: (turfId: string, hour: number, teamId: string) => void;
  slotFreed: (turfId: string, hour: number) => void;
  requestTeam: (teamId: string) => void;

  // wallet, memberships, profile
  topUp: (amount: number, method: WalletMethod, ref?: string) => void;
  /** Pays from the wallet. Returns false when the balance is too low. */
  spend: (amount: number, title: string, kind: WalletTxn['kind'], method?: WalletMethod) => boolean;
  updateProfile: (p: Partial<Pick<Player, 'kit' | 'number' | 'area' | 'position' | 'availability'>>) => void;
  /** Removes everything this phone saved about you and signs out. */
  deleteAccount: () => void;

  // accounts
  signIn: (phone: string) => void;
  finishOnboarding: (
    choice: { role: 'player'; name: string; profile: NonNullable<Session['profile']> } | { role: 'owner'; name: string; turfId: string },
  ) => void;
  signOut: () => void;

  // turf business
  registerMember: (r: { turfId: string; planId: string; name: string; phone: string; method: PayMethod; playerId?: string }) => string;
  recordPayment: (memberId: string, method: PayMethod) => void;
  markBookingPaid: (bookingId: string, method: PayMethod) => void;

  // check-in and referee mode
  checkIn: (bookingId: string, playerId: string) => void;
  addWalkIn: (bookingId: string, playerId: string) => void;
  startGame: (bookingId: string, setup: { format: Format; mode: GameMode; sides: Record<Side, string[]> }) => string;
  toggleClock: (gameId: string) => void;
  logEvent: (gameId: string, event: Pick<GameEvent, 'type' | 'side' | 'playerId' | 'assistId'>) => void;
  undoEvent: (gameId: string) => void;
  endPeriod: (gameId: string) => void;
  startNextPeriod: (gameId: string) => void;
  endGame: (gameId: string) => void;
  pickBest: (gameId: string, playerId: string) => void;
}

const byId = <T extends { id: string }>(list: T[]) =>
  Object.fromEntries(list.map((x) => [x.id, x])) as Record<string, T>;

let toastSeq = 0;
let msgSeq = 0;
let evSeq = 0;
let paySeq = 0;

/** The id games and check-ins are recorded under. */
export const currentUserId = (s: Pick<State, 'session'>) => s.session?.userId ?? ME_ID;
export const roleOf = (s: Pick<State, 'session'>): Role | null => s.session?.role ?? null;
export const walletBalance = (s: Pick<State, 'walletTxns'>) => s.walletTxns.reduce((n, t) => n + t.amount, 0);

/** Apply what a player told us at sign-up to their profile. */
const withProfile = (players: Record<string, Player>, session: Session | null) => {
  if (!session || session.role !== 'player') return players;
  const me = players[ME_ID];
  return { ...players, [ME_ID]: { ...me, name: session.name || me.name, ...session.profile } };
};

export const bookingId = (turfId: string, hour: number) => `b-${turfId}-${hour}`;

/** Changes one game, leaving the rest of the store alone. */
const patchGame = (s: State, id: string, fn: (g: Game) => Partial<Game> | null) => {
  const g = s.games[id];
  const next = g ? fn(g) : null;
  return next ? { games: { ...s.games, [id]: { ...g, ...next } } } : s;
};

const newEvent = (g: Game, e: Pick<GameEvent, 'type' | 'side' | 'playerId' | 'assistId'>, now = Date.now()): GameEvent => ({
  ...e,
  id: `ge${now}-${evSeq++}`,
  period: g.period,
  clockMs: clockMs(g, now),
});

export const useTurfy = create<State>()(
  persist(
    (set, get) => ({
  players: byId(seed.players),
  teams: byId(seed.teams),
  turfs: byId(seed.turfs),
  matches: byId(seed.matches),
  tournaments: byId(seed.tournaments),
  lobbies: seed.lobbies,
  chats: byId(seed.chats),
  seen: [],
  connections: { 'p-tasnia': 'connected' },
  registeredTournaments: [],
  session: null,
  bookings: byId(seed.bookings),
  plans: byId(seed.plans),
  members: byId(seed.members),
  payments: byId(seed.payments),
  games: {},
  teamRequests: [],
  here: null,
  walletTxns: seed.walletTxns,
  toast: null,

  bookSlot: (turfId, hour) =>
    set((s) => {
      const turf = s.turfs[turfId];
      const me = s.players[ME_ID];
      const team = me.teamIds.flatMap((t) => s.teams[t]?.memberIds ?? []);
      const friends = Object.keys(s.connections).filter((id) => s.connections[id] === 'connected');
      const id = bookingId(turfId, hour);
      return {
        bookings: {
          ...s.bookings,
          [id]: {
            id,
            turfId,
            hour,
            bookedById: ME_ID,
            label: me.name,
            paid: false,
            rosterIds: [...new Set([ME_ID, ...team, ...friends])],
            checkedInIds: [],
            gameIds: [],
          },
        },
        turfs: {
          ...s.turfs,
          [turfId]: {
            ...turf,
            slots: turf.slots.map((sl) => (sl.hour === hour ? { ...sl, status: 'mine' } : sl)),
          },
        },
      };
    }),

  joinLobby: (lobbyId) => get().lobbyJoinedBy(lobbyId, ME_ID),

  leaveLobby: (lobbyId) =>
    set((s) => ({
      lobbies: s.lobbies.map((l) =>
        l.id === lobbyId && l.hostId !== ME_ID ? { ...l, joinedIds: l.joinedIds.filter((id) => id !== ME_ID) } : l,
      ),
    })),

  lobbyJoinedBy: (lobbyId, playerId) =>
    set((s) => {
      const l = s.lobbies.find((x) => x.id === lobbyId);
      if (!l || l.joinedIds.includes(playerId) || spotsLeft(l) <= 0) return s;
      const b = l.bookingId ? s.bookings[l.bookingId] : undefined;
      return {
        lobbies: s.lobbies.map((x) => (x.id === lobbyId ? { ...x, joinedIds: [...x.joinedIds, playerId] } : x)),
        // Once it's booked, late joiners go straight onto the roster.
        ...(b ? { bookings: { ...s.bookings, [b.id]: { ...b, rosterIds: [...new Set([...b.rosterIds, playerId])] } } } : null),
      };
    }),

  connect: (playerId) =>
    set((s) => ({
      seen: [...s.seen, playerId],
      connections: { ...s.connections, [playerId]: 'pending' },
    })),

  acceptConnection: (playerId) =>
    set((s) => ({ connections: { ...s.connections, [playerId]: 'connected' } })),

  pass: (playerId) => set((s) => ({ seen: [...s.seen, playerId] })),

  sendMessage: (chatId, text, fromId = ME_ID) =>
    set((s) => {
      const chat = s.chats[chatId];
      if (!chat) return s;
      const msg: ChatMessage = { id: `m${Date.now()}-${msgSeq++}`, fromId, text, at: Date.now() };
      return {
        chats: {
          ...s.chats,
          [chatId]: {
            ...chat,
            messages: [...chat.messages, msg],
            unread: fromId === ME_ID ? chat.unread : chat.unread + 1,
          },
        },
      };
    }),

  openChatWith: (playerId) => {
    const existing = Object.values(get().chats).find((c) => c.kind === 'dm' && c.withId === playerId);
    if (existing) return existing.id;
    const id = `c-${playerId}`;
    set((s) => ({ chats: { ...s.chats, [id]: { id, withId: playerId, kind: 'dm', messages: [], unread: 0 } } }));
    return id;
  },

  markRead: (chatId) =>
    set((s) => (s.chats[chatId] ? { chats: { ...s.chats, [chatId]: { ...s.chats[chatId], unread: 0 } } } : s)),

  registerTeam: (tournamentId) =>
    set((s) => {
      const t = s.tournaments[tournamentId];
      const myTeam = s.players[ME_ID].teamIds[0];
      return {
        registeredTournaments: [...s.registeredTournaments, tournamentId],
        tournaments: {
          ...s.tournaments,
          [tournamentId]: t.teamIds.includes(myTeam) ? t : { ...t, teamIds: [...t.teamIds, myTeam] },
        },
      };
    }),

  applyMatchEvent: (matchId, event) =>
    set((s) => {
      const m = s.matches[matchId];
      if (!m) return s;
      const isHome = event.teamId === m.homeId;
      const next: Match = {
        ...m,
        events: [...m.events, event],
        homeScore: m.homeScore + (event.type === 'goal' && isHome ? 1 : 0),
        awayScore: m.awayScore + (event.type === 'goal' && !isHome ? 1 : 0),
        status: event.type === 'fulltime' ? 'finished' : m.status,
      };
      return { matches: { ...s.matches, [matchId]: next } };
    }),

  tickMatch: (matchId) =>
    set((s) => {
      const m = s.matches[matchId];
      if (!m || m.status !== 'live') return s;
      return { matches: { ...s.matches, [matchId]: { ...m, minute: Math.min(m.minute + 1, m.durationMin) } } };
    }),

  showToast: (text) => set({ toast: { id: ++toastSeq, text } }),

  setHere: (here) => set({ here }),

  hostLobby: ({ turfId, hour, format, level, wants, note }) => {
    const turf = get().turfs[turfId];
    const size = formatSize(format);
    const now = Date.now();
    const id = `l-me-${now}`;
    const lobby: Lobby = {
      id,
      turfId,
      hostId: ME_ID,
      hour,
      format,
      size,
      needed: size - 1,
      joinedIds: [ME_ID],
      level,
      splitPerHead: Math.ceil(turf.pricePerHour / size / 10) * 10,
      note,
      wants,
      status: 'open',
      holdUntil: now + 30 * 60_000,
      invitedIds: [],
    };
    set((s) => ({ lobbies: [lobby, ...s.lobbies] }));
    return id;
  },

  cancelLobby: (lobbyId) =>
    set((s) => ({ lobbies: s.lobbies.filter((l) => !(l.id === lobbyId && l.hostId === ME_ID && l.status !== 'booked')) })),

  confirmLobby: (lobbyId) =>
    set((s) => {
      const l = s.lobbies.find((x) => x.id === lobbyId);
      if (!l || l.status === 'booked' || l.hostId !== ME_ID) return s;
      const turf = s.turfs[l.turfId];
      const id = bookingId(l.turfId, l.hour);
      const booking: Booking = {
        id,
        turfId: l.turfId,
        hour: l.hour,
        bookedById: ME_ID,
        label: `${s.players[ME_ID].name}’s open game`,
        paid: false,
        rosterIds: [...l.joinedIds],
        checkedInIds: [],
        gameIds: [],
      };
      return {
        lobbies: s.lobbies.map((x) => (x.id === lobbyId ? { ...x, status: 'booked', bookingId: id, holdUntil: undefined } : x)),
        bookings: { ...s.bookings, [id]: booking },
        turfs: { ...s.turfs, [l.turfId]: { ...turf, slots: turf.slots.map((sl) => (sl.hour === l.hour ? { ...sl, status: 'mine' } : sl)) } },
      };
    }),

  inviteToLobby: (lobbyId, playerId) =>
    set((s) => ({
      lobbies: s.lobbies.map((l) => (l.id === lobbyId ? { ...l, invitedIds: [...new Set([...(l.invitedIds ?? []), playerId])] } : l)),
    })),

  lobbyOpened: (lobby) =>
    set((s) => {
      const t = s.turfs[lobby.turfId];
      const taken = s.lobbies.some((l) => l.id === lobby.id || (l.turfId === lobby.turfId && l.hour === lobby.hour));
      if (!t || taken || t.slots.find((sl) => sl.hour === lobby.hour)?.status !== 'open') return s;
      return { lobbies: [...s.lobbies, lobby] };
    }),

  slotTaken: (turfId, hour, teamId) =>
    set((s) => {
      const t = s.turfs[turfId];
      const team = s.teams[teamId];
      const id = bookingId(turfId, hour);
      const held = s.lobbies.some((l) => l.turfId === turfId && l.hour === hour);
      if (!t || !team || held || s.bookings[id] || t.slots.find((sl) => sl.hour === hour)?.status !== 'open') return s;
      return {
        turfs: { ...s.turfs, [turfId]: { ...t, slots: t.slots.map((sl) => (sl.hour === hour ? { ...sl, status: 'booked' } : sl)) } },
        bookings: {
          ...s.bookings,
          [id]: {
            id,
            turfId,
            hour,
            bookedById: team.captainId,
            label: team.name,
            paid: false,
            rosterIds: [...new Set([team.captainId, ...team.memberIds])],
            checkedInIds: [],
            gameIds: [],
          },
        },
      };
    }),

  slotFreed: (turfId, hour) =>
    set((s) => {
      const t = s.turfs[turfId];
      const id = bookingId(turfId, hour);
      const b = s.bookings[id];
      const held = s.lobbies.some((l) => l.turfId === turfId && l.hour === hour);
      if (!t || held || t.slots.find((sl) => sl.hour === hour)?.status !== 'booked') return s;
      // Only unpaid bookings nobody has turned up for can fall through.
      if (b && (b.bookedById === ME_ID || b.paid || b.gameIds.length || b.checkedInIds.length)) return s;
      const { [id]: _cancelled, ...bookings } = s.bookings;
      return {
        turfs: { ...s.turfs, [turfId]: { ...t, slots: t.slots.map((sl) => (sl.hour === hour ? { ...sl, status: 'open' } : sl)) } },
        bookings,
      };
    }),

  requestTeam: (teamId) => set((s) => ({ teamRequests: [...new Set([...s.teamRequests, teamId])] })),

  topUp: (amount, method, ref) =>
    set((s) => ({ walletTxns: [{ id: `w${Date.now()}-${paySeq++}`, amount, title: 'Top up', kind: 'topup', method, at: Date.now(), ref }, ...s.walletTxns] })),

  spend: (amount, title, kind, method = 'Wallet') => {
    if (walletBalance(get()) < amount) return false;
    set((s) => ({ walletTxns: [{ id: `w${Date.now()}-${paySeq++}`, amount: -amount, title, kind, method, at: Date.now() }, ...s.walletTxns] }));
    return true;
  },

  updateProfile: (p) =>
    set((s) => {
      const session = s.session && s.session.role === 'player' ? { ...s.session, profile: { ...s.session.profile!, ...p } } : s.session;
      return { session, players: { ...s.players, [ME_ID]: { ...s.players[ME_ID], ...p } } };
    }),

  deleteAccount: () =>
    set({
      session: null,
      players: byId(seed.players),
      bookings: byId(seed.bookings),
      games: {},
      lobbies: seed.lobbies,
      chats: byId(seed.chats),
      connections: { 'p-tasnia': 'connected' },
      seen: [],
      teamRequests: [],
      registeredTournaments: [],
      walletTxns: [],
      members: byId(seed.members),
      payments: byId(seed.payments),
      here: null,
    }),

  signIn: (phone) => set({ session: { userId: '', role: 'player', phone, name: '' } }),

  finishOnboarding: (choice) =>
    set((s) => {
      const phone = s.session?.phone ?? '';
      if (choice.role === 'owner') {
        return { session: { userId: `owner-${choice.turfId}`, role: 'owner', phone, name: choice.name, turfId: choice.turfId } };
      }
      const session: Session = { userId: ME_ID, role: 'player', phone, name: choice.name, profile: choice.profile };
      return { session, players: withProfile(s.players, session) };
    }),

  signOut: () => set({ session: null }),

  registerMember: ({ turfId, planId, name, phone, method, playerId }) => {
    const now = Date.now();
    const plan = get().plans[planId];
    const id = `mem-${now}`;
    const member: Member = { id, turfId, name, phone, playerId, planId, joinedAt: now, paidUntil: now + 30 * DAY, gamesThisMonth: 0 };
    const pay: Payment = { id: `pay-${now}-${paySeq++}`, turfId, memberId: id, payer: name, amount: plan.price, method, purpose: plan.name, at: now };
    set((s) => ({ members: { ...s.members, [id]: member }, payments: { ...s.payments, [pay.id]: pay } }));
    return id;
  },

  recordPayment: (memberId, method) =>
    set((s) => {
      const m = s.members[memberId];
      if (!m) return s;
      const plan = s.plans[m.planId];
      const now = Date.now();
      const pay: Payment = { id: `pay-${now}-${paySeq++}`, turfId: m.turfId, memberId, payer: m.name, amount: plan.price, method, purpose: plan.name, at: now };
      return {
        members: { ...s.members, [memberId]: { ...m, paidUntil: Math.max(m.paidUntil, now) + 30 * DAY } },
        payments: { ...s.payments, [pay.id]: pay },
      };
    }),

  markBookingPaid: (bookingId, method) =>
    set((s) => {
      const b = s.bookings[bookingId];
      if (!b || b.paid) return s;
      const now = Date.now();
      const pay: Payment = {
        id: `pay-${now}-${paySeq++}`,
        turfId: b.turfId,
        payer: b.label,
        amount: s.turfs[b.turfId].pricePerHour,
        method,
        purpose: `Booking, ${b.hour % 12 || 12}${b.hour < 12 ? 'am' : 'pm'} tonight`,
        at: now,
      };
      return { bookings: { ...s.bookings, [bookingId]: { ...b, paid: true } }, payments: { ...s.payments, [pay.id]: pay } };
    }),

  checkIn: (bookingId, playerId) =>
    set((s) => {
      const b = s.bookings[bookingId];
      if (!b || b.checkedInIds.includes(playerId)) return s;
      return { bookings: { ...s.bookings, [bookingId]: { ...b, checkedInIds: [...b.checkedInIds, playerId] } } };
    }),

  addWalkIn: (bookingId, playerId) =>
    set((s) => {
      const b = s.bookings[bookingId];
      if (!b) return s;
      const add = (list: string[]) => (list.includes(playerId) ? list : [...list, playerId]);
      return { bookings: { ...s.bookings, [bookingId]: { ...b, rosterIds: add(b.rosterIds), checkedInIds: add(b.checkedInIds) } } };
    }),

  startGame: (bookingId, { format, mode, sides }) => {
    const b = get().bookings[bookingId];
    const now = Date.now();
    const id = `g${now}`;
    const game: Game = {
      id,
      bookingId,
      turfId: b.turfId,
      format,
      mode,
      sides,
      refereeId: currentUserId(get()),
      status: 'live',
      period: 1,
      bankedMs: 0,
      runningSince: now,
      events: [],
      startedAt: now,
    };
    game.events.push(newEvent(game, { type: 'kickoff' }, now));
    set((s) => ({
      games: { ...s.games, [id]: game },
      bookings: { ...s.bookings, [bookingId]: { ...b, gameIds: [...b.gameIds, id] } },
    }));
    return id;
  },

  toggleClock: (gameId) =>
    set((s) =>
      patchGame(s, gameId, (g) => {
        if (g.status !== 'live') return null;
        const now = Date.now();
        return g.runningSince != null ? { bankedMs: clockMs(g, now), runningSince: null } : { runningSince: now };
      }),
    ),

  logEvent: (gameId, e) =>
    set((s) => patchGame(s, gameId, (g) => (g.status === 'live' ? { events: [...g.events, newEvent(g, e)] } : null))),

  undoEvent: (gameId) =>
    set((s) =>
      patchGame(s, gameId, (g) => {
        const i = g.events.findLastIndex((e) => e.type === 'goal' || e.type === 'save' || e.type === 'yellow' || e.type === 'red');
        return i < 0 ? null : { events: g.events.filter((_, j) => j !== i) };
      }),
    ),

  endPeriod: (gameId) =>
    set((s) =>
      patchGame(s, gameId, (g) => {
        if (g.status !== 'live') return null;
        if (g.period >= periods(g.mode)) return null;
        const now = Date.now();
        return { status: 'break', bankedMs: clockMs(g, now), runningSince: null, events: [...g.events, newEvent(g, { type: 'halftime' }, now)] };
      }),
    ),

  startNextPeriod: (gameId) =>
    set((s) =>
      patchGame(s, gameId, (g) => {
        if (g.status !== 'break') return null;
        const next = { ...g, period: g.period + 1, bankedMs: 0, runningSince: Date.now() };
        return { status: 'live', period: next.period, bankedMs: 0, runningSince: next.runningSince, events: [...g.events, newEvent(next, { type: 'kickoff' })] };
      }),
    ),

  endGame: (gameId) =>
    set((s) =>
      patchGame(s, gameId, (g) => {
        if (g.status === 'finished') return null;
        const now = Date.now();
        return { status: 'finished', bankedMs: clockMs(g, now), runningSince: null, endedAt: now, events: [...g.events, newEvent(g, { type: 'fulltime' }, now)] };
      }),
    ),

  pickBest: (gameId, playerId) => set((s) => patchGame(s, gameId, () => ({ bestId: playerId }))),
    }),
    {
      name: 'turfy',
      version: 5,
      // Data saved by the first prototype doesn't fit the new model; start fresh.
      migrate: () => ({}),
      storage: createJSONStorage(() => AsyncStorage),
      // Only what people create on the device. Everything else is demo seed data.
      partialize: (s) => ({
        session: s.session,
        bookings: s.bookings,
        games: s.games,
        members: s.members,
        payments: s.payments,
        lobbies: s.lobbies,
        teamRequests: s.teamRequests,
        chats: s.chats,
        connections: s.connections,
        seen: s.seen,
        walletTxns: s.walletTxns,
        registeredTournaments: s.registeredTournaments,
      }),
      merge: (saved, current) => {
        const {
          session = null,
          bookings = {},
          games = {},
          members = {},
          payments = {},
          lobbies,
          teamRequests = [],
          chats = {},
          connections,
          seen = [],
          walletTxns,
          registeredTournaments = [],
        } = (saved ?? {}) as Partial<
          Pick<
            State,
            'session' | 'bookings' | 'games' | 'members' | 'payments' | 'lobbies' | 'teamRequests' | 'chats' | 'connections' | 'seen' | 'walletTxns' | 'registeredTournaments'
          >
        >;
        // Other people's bookings from the live feed are refreshed on launch; keep yours and the turf's edits.
        const kept = Object.fromEntries(Object.entries(bookings).filter(([id, b]) => current.bookings[id] || b.bookedById === ME_ID));
        const all = { ...current.bookings, ...kept };
        const turfs = { ...current.turfs };
        for (const b of Object.values(all)) {
          if (b.bookedById !== ME_ID) continue;
          const t = turfs[b.turfId];
          if (t) turfs[b.turfId] = { ...t, slots: t.slots.map((sl) => (sl.hour === b.hour ? { ...sl, status: 'mine' } : sl)) };
        }
        return {
          ...current,
          session,
          players: withProfile(current.players, session),
          bookings: all,
          games: { ...current.games, ...games },
          members: { ...current.members, ...members },
          payments: { ...current.payments, ...payments },
          lobbies: lobbies ?? current.lobbies,
          teamRequests,
          chats: { ...current.chats, ...chats },
          connections: connections ?? current.connections,
          seen,
          walletTxns: walletTxns ?? current.walletTxns,
          registeredTournaments,
          turfs,
        };
      },
    },
  ),
);
