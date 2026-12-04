import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import { DAY } from '@/data/business';
import type { LatLng } from '@/data/dhaka';
import { clockMs, matchFromGame, nightKey, periods } from '@/data/game';
import { formatSize, spotsLeft } from '@/data/nearby';
import * as seed from '@/data/seed';
import type { ThemePref } from '@/theme/scheme';

import { soloMerge, soloSaved, soloSlice, type Outcome, type SoloSaved, type SoloState } from './solo';
import type {
  Booking,
  Chat,
  ChatMessage,
  Format,
  Game,
  GameEvent,
  Kyc,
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
  Referee,
  Session,
  ShopItem,
  ShopLine,
  ShopOrder,
  Side,
  Team,
  Tournament,
  Turf,
  VendingMachine,
  WalletApp,
  WalletMethod,
  WalletTxn,
} from '@/data/types';

export const ME_ID = seed.ME_ID;

/** A turf an owner lists at sign-up. */
export type NewTurf = Pick<Turf, 'name' | 'area' | 'address' | 'pricePerHour' | 'formats' | 'rooftop' | 'coords' | 'photo'>;
/** What an owner hands in for verification. */
export type KycInput = Omit<Kyc, 'status' | 'submittedAt' | 'turfId'>;

export interface Toast {
  id: number;
  text: string;
}

export interface State extends SoloState {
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
  /** LineUp wallet history. The balance is the sum. */
  walletTxns: WalletTxn[];
  /** Appearance: follow the phone, or always dark or light. */
  themePref: ThemePref;
  /** Moving light and floating objects. The phone's reduced-motion setting turns them off too. */
  motionPref: 'on' | 'off';
  /** When this phone agreed to the terms and privacy policy. */
  agreedAt: number | null;
  /** The handle of whoever invited you, once you've said this session. shortcut: not saved or loaded, so the row comes back after a restart; the server refuses a second answer. Load it with the profile if that confuses people. */
  referredBy: string | null;
  /** Who invited you to LineUp: they get points when you turn up for your first game. */
  setReferrer: (handle: string) => Outcome;
  /** Owner verification, by turf. */
  kyc: Record<string, Kyc>;
  /** Rentals and drinks at each turf, with stock. */
  shopItems: Record<string, ShopItem>;
  /** Rentals and drinks: bought with points, or from a machine with a wallet app. */
  orders: Record<string, ShopOrder>;
  /** Drinks machines, by id. */
  machines: Record<string, VendingMachine>;
  /** The wallet app this player pays machines with. bKash unless they pick another. */
  walletApp: WalletApp;
  /** Referees on turf staff. */
  referees: Record<string, Referee>;
  /** People you blocked: no messages, invites or suggestions from them. */
  blocked: string[];
  /** "I'm free tonight" toggle: makes you visible in the pool for nearby games. */
  freeNow: boolean;
  toast: Toast | null;

  // actions
  /** Books the whole slot. `night` defaults to tonight. */
  bookSlot: (turfId: string, hour: number, night?: string) => void;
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
  updateProfile: (p: Partial<Pick<Player, 'kit' | 'number' | 'area' | 'position' | 'availability' | 'photo'>>) => void;
  /** Removes everything this phone saved about you and signs out. */
  deleteAccount: () => void;
  setThemePref: (pref: ThemePref) => void;
  setMotionPref: (pref: 'on' | 'off') => void;
  /** Ticks or unticks the terms and privacy box at sign-up. */
  agreeTerms: (on?: boolean) => void;
  setFreeNow: (free: boolean) => void;
  blockPlayer: (playerId: string) => void;
  /** Sends a report to LineUp's review queue. */
  reportContent: (r: { kind: 'profile' | 'message' | 'team' | 'game'; refId: string; reason: string }) => void;

  // referees and the turf's own settings
  assignReferee: (bookingId: string, refereeId: string | null) => void;
  assignFixtureReferee: (matchId: string, refereeId: string | null) => void;
  addReferee: (r: { name: string; phone: string; fee: number }, turfId: string) => string;
  /** Takes a referee off this turf. Their other turfs keep them. */
  removeReferee: (refereeId: string, turfId: string) => void;
  /** Sends the owner's ID, licence and payout details for review. */
  submitKyc: (k: Omit<Kyc, 'status' | 'submittedAt'>) => void;

  // at the turf
  /** Pays for rentals and drinks with points. Returns the order id, or a reason it couldn't. */
  buyAtTurf: (turfId: string, lines: ShopLine[]) => { id: string } | { error: string };
  /** The machine dropped the drinks, or the desk handed the rentals over or got them back. */
  markOrder: (orderId: string, status: ShopOrder['status']) => void;
  setItemStock: (itemId: string, stock: number) => void;
  setWalletApp: (app: WalletApp) => void;
  /**
   * Buys one drink from a machine. Points pay on the spot; a wallet app leaves
   * the order waiting while the machine shows its Bangla QR. The drink is held
   * either way. Returns the order, or why it couldn't.
   */
  startVend: (machineId: string, itemId: string, pay: WalletApp | 'points') => { id: string } | { error: string };
  /** A vend moved on: paid, dropping, dropped, failed (money back as points) or cancelled (drink back on sale). */
  vendUpdate: (orderId: string, status: ShopOrder['status']) => void;
  /** An order as the server has it. */
  putOrder: (order: ShopOrder) => void;
  /** Pairs a new machine with the six digits on its screen. */
  claimMachine: (machineId: string, code: string, turfId: string, name?: string) => { error: string } | null;
  setTurfPrice: (turfId: string, price: number) => void;
  setPlanPrice: (planId: string, price: number) => void;
  /** A cup fixture, run by its referee. Sides come from the two squads. */
  startFixture: (matchId: string, mode: GameMode) => string;
  /** The referee hands in the result. It counts once both captains confirm. */
  submitResult: (gameId: string) => void;
  confirmResult: (gameId: string) => void;
  /** A captain signs off the referee's result for their side, or disputes it. */
  signOffResult: (gameId: string, verdict: 'confirm' | 'dispute') => void;
  /** A game someone else is running, as the server has it now. */
  receiveGame: (game: Game) => void;

  // accounts
  /** Signed in, not set up yet. A phone sign-in carries the number; email, Google and Apple the address. */
  signIn: (who: { phone?: string; email?: string }) => void;
  finishOnboarding: (
    choice:
      | { role: 'player'; name: string; profile: NonNullable<Session['profile']> }
      | {
          role: 'owner';
          name: string;
          turfId?: string;
          newTurf?: NewTurf;
          kyc?: KycInput;
          /** The full ID number goes to the server for review and is never kept on the phone. */
          nid?: string;
        }
      | { role: 'referee'; name: string; refereeId: string },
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
  logEvent: (gameId: string, event: EventInput) => void;
  undoEvent: (gameId: string) => void;
  endPeriod: (gameId: string) => void;
  startNextPeriod: (gameId: string) => void;
  endGame: (gameId: string) => void;
  pickBest: (gameId: string, playerId: string) => void;
}

/**
 * Where the store is saved on the phone. The app used to be called Turfy;
 * anything saved under that name is read once and carried over.
 */
const savedState = {
  getItem: async (name: string) => (await AsyncStorage.getItem(name)) ?? (await AsyncStorage.getItem('turfy')),
  setItem: (name: string, value: string) => AsyncStorage.setItem(name, value),
  removeItem: (name: string) => AsyncStorage.removeItem(name),
};

const byId = <T extends { id: string }>(list: T[]) =>
  Object.fromEntries(list.map((x) => [x.id, x])) as Record<string, T>;

let toastSeq = 0;
let msgSeq = 0;
let evSeq = 0;
let paySeq = 0;

/** The id games and check-ins are recorded under. */
export const currentUserId = (s: Pick<State, 'session'>) => s.session?.userId ?? ME_ID;
export const walletBalance = (s: Pick<State, 'walletTxns'>) => s.walletTxns.reduce((n, t) => n + t.amount, 0);

/** A handle as typed or stored, without the @ and in lower case. */
export const bareHandle = (h: string) => h.trim().replace(/^@/, '').toLowerCase();

const EARNED: WalletTxn['kind'][] = ['reward', 'bonus', 'sub_split'];

/**
 * Earned points that expire within a month (they last 12 months). Spending
 * uses earned points first; as points_expiring in migration 019.
 * shortcut: counts the loaded ledger only (the last 300 entries), like walletBalance.
 */
export function pointsExpiringSoon(s: Pick<State, 'walletTxns'>, now: number) {
  const d = new Date(now);
  d.setMonth(d.getMonth() - 11);
  let balance = 0;
  let left = 0;
  for (const t of s.walletTxns) {
    balance += t.amount;
    if (t.amount < 0) left += t.amount;
    else if (EARNED.includes(t.kind) && t.at < d.getTime()) left += t.amount;
  }
  return Math.max(0, Math.min(balance, left));
}

/** Apply what a player told us at sign-up to their profile. */
const withProfile = (players: Record<string, Player>, session: Session | null) => {
  if (!session || session.role !== 'player') return players;
  const me = players[ME_ID];
  return { ...players, [ME_ID]: { ...me, name: session.name || me.name, ...session.profile } };
};

export const bookingId = (turfId: string, hour: number) => `b-${turfId}-${hour}`;

type EventInput = Pick<GameEvent, 'type' | 'side' | 'playerId' | 'assistId' | 'detail' | 'victimId' | 'inId'>;

/** Changes one game, leaving the rest of the store alone. A cup fixture's score follows its game. */
const patchGame = (s: State, id: string, fn: (g: Game) => Partial<Game> | null) => {
  const g = s.games[id];
  const next = g ? fn(g) : null;
  if (!next) return s;
  const game = { ...g, ...next };
  const m = game.matchId ? s.matches[game.matchId] : undefined;
  return { games: { ...s.games, [id]: game }, ...(m ? { matches: { ...s.matches, [m.id]: matchFromGame(m, game) } } : null) };
};

/** Demo data the app starts from. Only records that differ from it are saved on the phone. */
const SEED = {
  bookings: byId([...seed.bookings, ...seed.pastBookings]),
  members: byId(seed.members),
  payments: byId(seed.payments),
};
const SEED_TURFS = new Set(seed.turfs.map((t) => t.id));
const changed = <T,>(now: Record<string, T>, base: Record<string, T>) => Object.fromEntries(Object.entries(now).filter(([id, v]) => base[id] !== v));

/** Made on the referee's phone, so it has to be unique across every phone, not just this one. */
const gameIdAt = (now: number) => `g${now}${Math.random().toString(36).slice(2, 7)}`;

const newEvent = (g: Game, e: EventInput, now = Date.now()): GameEvent => ({
  ...e,
  id: `ge${now}-${evSeq++}`,
  period: g.period,
  clockMs: clockMs(g, now),
});

const newTurfRecord = (id: string, t: NewTurf): Turf => ({
  ...t,
  id,
  rating: 0,
  amenities: ['Floodlights'],
  slots: [18, 19, 20, 21, 22, 23].map((hour) => ({ hour, status: 'open' as const })),
});

/** Demo: nobody reviews verification, so it's approved a few seconds after it's sent. */
function approveLater(turfId: string) {
  setTimeout(() => {
    const st = useLineUp.getState();
    const cur = st.kyc[turfId];
    if (cur?.status !== 'submitted') return;
    useLineUp.setState({ kyc: { ...st.kyc, [turfId]: { ...cur, status: 'verified', reviewedAt: Date.now() } } });
    st.showToast('Your turf is verified. Players can book it now');
  }, 9000);
}

export const useLineUp = create<State>()(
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
  bookings: SEED.bookings,
  plans: byId(seed.plans),
  members: SEED.members,
  payments: SEED.payments,
  games: {},
  referees: byId(seed.referees),
  teamRequests: [],
  here: null,
  walletTxns: seed.walletTxns,
  blocked: [],
  freeNow: false,
  themePref: 'system',
  motionPref: 'on',
  agreedAt: null,
  referredBy: null,
  kyc: {},
  shopItems: byId(seed.shopItems),
  orders: {},
  machines: byId(seed.machines),
  walletApp: 'bkash',
  toast: null,

  ...soloSlice(set, get),

  bookSlot: (turfId, hour, night) =>
    set((s) => {
      const turf = s.turfs[turfId];
      const me = s.players[ME_ID];
      const team = me.teamIds.flatMap((t) => s.teams[t]?.memberIds ?? []);
      const friends = Object.keys(s.connections).filter((id) => s.connections[id] === 'connected');
      const date = night ?? nightKey();
      const later = date !== nightKey();
      const id = later ? `b-${turfId}-${date}-${hour}` : bookingId(turfId, hour);
      return {
        bookings: {
          ...s.bookings,
          [id]: {
            id,
            turfId,
            date,
            price: turf.pricePerHour,
            teamId: me.teamIds[0],
            hour,
            bookedById: ME_ID,
            label: me.name,
            paid: false,
            rosterIds: [...new Set([ME_ID, ...team, ...friends])],
            checkedInIds: [],
            gameIds: [],
          },
        },
        turfs: later
          ? s.turfs
          : {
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
        date: nightKey(),
        price: turf.pricePerHour,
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
            date: nightKey(),
            price: t.pricePerHour,
            teamId: team.id,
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

  setThemePref: (themePref) => set({ themePref }),
  setMotionPref: (motionPref) => set({ motionPref }),
  agreeTerms: (on = true) => set({ agreedAt: on ? Date.now() : null }),

  setFreeNow: (free) => set({ freeNow: free }),

  setReferrer: (handle) => {
    const h = bareHandle(handle);
    const them = Object.values(get().players).find((p) => bareHandle(p.handle) === h);
    if (!them) return { ok: false, error: 'Nobody on LineUp has that handle' };
    if (them.id === ME_ID) return { ok: false, error: 'You can’t invite yourself' };
    if (get().referredBy) return { ok: false, error: 'You’ve already said who invited you' };
    set({ referredBy: h });
    return { ok: true };
  },

  blockPlayer: (playerId) =>
    set((s) => {
      const { [playerId]: _gone, ...connections } = s.connections;
      return { blocked: [...new Set([...s.blocked, playerId])], connections, seen: [...new Set([...s.seen, playerId])] };
    }),

  // Demo: nowhere to send it. With a backend it goes to the reports table.
  reportContent: () => {},

  deleteAccount: () =>
    set({
      session: null,
      players: byId(seed.players),
      bookings: SEED.bookings,
      games: {},
      lobbies: seed.lobbies,
      chats: byId(seed.chats),
      connections: { 'p-tasnia': 'connected' },
      seen: [],
      teamRequests: [],
      registeredTournaments: [],
      walletTxns: [],
      blocked: [],
      members: SEED.members,
      payments: SEED.payments,
      referees: byId(seed.referees),
      here: null,
      agreedAt: null,
      kyc: {},
      orders: {},
      shopItems: byId(seed.shopItems),
    }),

  signIn: ({ phone = '', email }) => set({ session: { userId: '', role: 'player', phone, email, name: '' } }),

  finishOnboarding: (choice) =>
    set((s) => {
      // How you signed in carries over to the account you set up.
      const phone = s.session?.phone ?? '';
      const email = s.session?.email;
      if (choice.role === 'owner') {
        let turfId = choice.turfId ?? '';
        let turfs = s.turfs;
        if (!turfId && choice.newTurf) {
          turfId = `t-${Date.now().toString(36)}`;
          turfs = { ...s.turfs, [turfId]: newTurfRecord(turfId, choice.newTurf) };
        }
        const kyc = choice.kyc ? { ...s.kyc, [turfId]: { ...choice.kyc, turfId, status: 'submitted' as const, submittedAt: Date.now() } } : s.kyc;
        if (choice.kyc) approveLater(turfId);
        return { session: { userId: `owner-${turfId}`, role: 'owner', phone, email, name: choice.name, turfId }, turfs, kyc };
      }
      if (choice.role === 'referee') {
        // The turf already added this number; signing in with it is the whole sign-up.
        const ref = s.referees[choice.refereeId];
        if (!ref) return s;
        return { session: { userId: ref.id, role: 'referee', phone, email, name: choice.name }, referees: { ...s.referees, [ref.id]: { ...ref, name: choice.name, linked: true } } };
      }
      const session: Session = { userId: ME_ID, role: 'player', phone, email, name: choice.name, profile: choice.profile };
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
        amount: b.price,
        method,
        purpose: `Booking, ${b.hour % 12 || 12}${b.hour < 12 ? 'am' : 'pm'} ${b.date === nightKey() ? 'tonight' : b.date}`,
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
    const id = gameIdAt(now);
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
    set((s) =>
      patchGame(s, gameId, (g) => {
        if (g.status !== 'live') return null;
        const now = Date.now();
        const events = [...g.events, newEvent(g, e, now)];
        // A second yellow is a red.
        if (e.type === 'yellow' && e.playerId && g.events.some((x) => x.type === 'yellow' && x.playerId === e.playerId)) {
          events.push(newEvent(g, { type: 'red', side: e.side, playerId: e.playerId, detail: 'second_yellow' }, now + 1));
        }
        // Whoever comes on joins that side's list, so their minutes count as a game played.
        const sides = e.type === 'sub' && e.side && e.inId && !g.sides[e.side].includes(e.inId) ? { ...g.sides, [e.side]: [...g.sides[e.side], e.inId] } : g.sides;
        return { events, sides };
      }),
    ),

  undoEvent: (gameId) =>
    set((s) =>
      patchGame(s, gameId, (g) => {
        const i = g.events.findLastIndex((e) => !['kickoff', 'halftime', 'fulltime'].includes(e.type));
        if (i < 0) return null;
        // A red from a second yellow goes with the yellow that caused it.
        const pair = g.events[i].detail === 'second_yellow' && g.events[i - 1]?.type === 'yellow' ? i - 1 : -1;
        return { events: g.events.filter((_, j) => j !== i && j !== pair) };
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
        return { status: 'finished', result: 'pending', bankedMs: clockMs(g, now), runningSince: null, endedAt: now, events: [...g.events, newEvent(g, { type: 'fulltime' }, now)] };
      }),
    ),

  pickBest: (gameId, playerId) => set((s) => patchGame(s, gameId, () => ({ bestId: playerId }))),

  submitResult: (gameId) => set((s) => patchGame(s, gameId, (g) => (g.status === 'finished' && g.result === 'pending' ? { result: 'submitted', submittedAt: Date.now() } : null))),

  confirmResult: (gameId) => set((s) => patchGame(s, gameId, (g) => (g.result === 'submitted' ? { result: 'confirmed', confirmedAt: Date.now() } : null))),

  // Demo: your sign-off is the one that was missing. With a backend, the server counts both sides.
  signOffResult: (gameId, verdict) =>
    verdict === 'confirm' ? get().confirmResult(gameId) : set((s) => patchGame(s, gameId, (g) => (g.result === 'submitted' ? { result: 'disputed' } : null))),

  receiveGame: (game) =>
    set((s) => {
      const have = s.games[game.id];
      // Never overwrite the console you're running; only the sign-off comes back from the server.
      const next = have && have.refereeId === currentUserId(s) ? { ...have, result: game.result, confirmedAt: game.confirmedAt, submittedAt: game.submittedAt ?? have.submittedAt } : game;
      const m = next.matchId ? s.matches[next.matchId] : undefined;
      const b = next.bookingId ? s.bookings[next.bookingId] : undefined;
      return {
        games: { ...s.games, [game.id]: next },
        ...(m ? { matches: { ...s.matches, [m.id]: matchFromGame(m, next) } } : null),
        ...(b && !b.gameIds.includes(game.id) ? { bookings: { ...s.bookings, [b.id]: { ...b, gameIds: [...b.gameIds, game.id] } } } : null),
      };
    }),

  startFixture: (matchId, mode) => {
    const s = get();
    const m = s.matches[matchId];
    const home = s.teams[m.homeId];
    const away = s.teams[m.awayId];
    const now = Date.now();
    const id = gameIdAt(now);
    const game: Game = {
      id,
      bookingId: '',
      matchId,
      turfId: m.turfId,
      format: s.tournaments[m.tournamentId ?? '']?.format ?? '5-a-side',
      mode,
      sides: { A: [...home.memberIds], B: [...away.memberIds] },
      teams: { A: { name: home.name, short: home.short, kit: home.kit }, B: { name: away.name, short: away.short, kit: away.kit } },
      refereeId: currentUserId(s),
      status: 'live',
      period: 1,
      bankedMs: 0,
      runningSince: now,
      events: [],
      startedAt: now,
    };
    game.events.push(newEvent(game, { type: 'kickoff' }, now));
    set((st) => ({ games: { ...st.games, [id]: game }, matches: { ...st.matches, [matchId]: matchFromGame(m, game, now) } }));
    return id;
  },

  assignReferee: (bookingId, refereeId) =>
    set((s) => (s.bookings[bookingId] ? { bookings: { ...s.bookings, [bookingId]: { ...s.bookings[bookingId], refereeId: refereeId ?? undefined } } } : s)),

  assignFixtureReferee: (matchId, refereeId) =>
    set((s) => (s.matches[matchId] ? { matches: { ...s.matches, [matchId]: { ...s.matches[matchId], refereeId: refereeId ?? undefined } } } : s)),

  addReferee: ({ name, phone, fee }, turfId) => {
    const same = Object.values(get().referees).find((r) => r.phone.replace(/\D/g, '').slice(-10) === phone.replace(/\D/g, '').slice(-10));
    if (same) {
      set((s) => ({ referees: { ...s.referees, [same.id]: { ...same, turfIds: [...new Set([...same.turfIds, turfId])] } } }));
      return same.id;
    }
    const id = `ref-${Date.now()}`;
    set((s) => ({ referees: { ...s.referees, [id]: { id, name, phone, fee, turfIds: [turfId], rating: 0, ratings: 0, linked: false } } }));
    return id;
  },

  removeReferee: (refereeId, turfId) =>
    set((s) => {
      const r = s.referees[refereeId];
      if (!r) return s;
      const bookings = Object.fromEntries(
        Object.entries(s.bookings).map(([id, b]) => [id, b.turfId === turfId && b.refereeId === refereeId && !b.gameIds.length ? { ...b, refereeId: undefined } : b]),
      );
      return { referees: { ...s.referees, [refereeId]: { ...r, turfIds: r.turfIds.filter((t) => t !== turfId) } }, bookings };
    }),

  submitKyc: (k) => {
    set((s) => ({ kyc: { ...s.kyc, [k.turfId]: { ...k, status: 'submitted', submittedAt: Date.now() } } }));
    approveLater(k.turfId);
  },

  buyAtTurf: (turfId, lines) => {
    const s = get();
    const items = lines.map((l) => ({ l, item: s.shopItems[l.itemId] }));
    for (const { l, item } of items) {
      if (!item || item.turfId !== turfId) return { error: 'That isn’t sold here.' };
      if (item.stock < l.qty) return { error: item.stock ? `Only ${item.stock} ${item.name.toLowerCase()} left.` : `${item.name} just ran out.` };
    }
    const total = items.reduce((n, { l, item }) => n + item.price * l.qty, 0);
    if (walletBalance(s) < total) return { error: `You need ${total - walletBalance(s)} more points.` };
    const now = Date.now();
    const id = `o${now}`;
    const code = String(1000 + Math.floor(Math.random() * 9000));
    const shopItems = { ...s.shopItems };
    for (const { l, item } of items) shopItems[item.id] = { ...item, stock: item.stock - l.qty };
    const title = `${s.turfs[turfId]?.name ?? 'Turf'}: ${items.map(({ l, item }) => `${l.qty > 1 ? `${l.qty} × ` : ''}${item.name}`).join(', ')}`;
    set({
      shopItems,
      orders: { ...s.orders, [id]: { id, turfId, playerId: ME_ID, lines, total, status: 'paid', code, at: now } },
      walletTxns: [{ id: `w${now}-${paySeq++}`, amount: -total, title, kind: 'shop', method: 'Wallet', at: now }, ...s.walletTxns],
    });
    return { id };
  },

  markOrder: (orderId, status) =>
    set((s) => {
      const o = s.orders[orderId];
      if (!o) return s;
      // Rentals coming back go back on the shelf.
      const shopItems = { ...s.shopItems };
      if (status === 'returned')
        for (const l of o.lines) {
          const it = shopItems[l.itemId];
          if (it?.kind === 'rental') shopItems[l.itemId] = { ...it, stock: it.stock + l.qty };
        }
      return { orders: { ...s.orders, [orderId]: { ...o, status } }, shopItems };
    }),

  setItemStock: (itemId, stock) => set((s) => (s.shopItems[itemId] ? { shopItems: { ...s.shopItems, [itemId]: { ...s.shopItems[itemId], stock: Math.max(0, stock) } } } : s)),

  setWalletApp: (walletApp) => set({ walletApp }),

  startVend: (machineId, itemId, pay) => {
    const s = get();
    const m = s.machines[machineId];
    const item = s.shopItems[itemId];
    if (!m) return { error: 'That machine isn’t on LineUp.' };
    if (m.fault) return { error: `This machine needs a look from the turf: ${m.fault}.` };
    if (!item || item.machineId !== machineId) return { error: 'That isn’t in this machine.' };
    if (item.stock < 1) return { error: `${item.name} just ran out.` };
    if (pay === 'points' && walletBalance(s) < item.price) return { error: `You need ${item.price - walletBalance(s)} more points.` };
    const now = Date.now();
    const id = `v${now}`;
    const code = String(1000 + Math.floor(Math.random() * 9000));
    const orders = { ...s.orders };
    const shopItems = { ...s.shopItems, [itemId]: { ...item, stock: item.stock - 1 } };
    // One customer at the screen: your earlier unpaid try on this machine gives way.
    for (const o of Object.values(orders))
      if (o.machineId === machineId && o.status === 'awaiting_payment') {
        orders[o.id] = { ...o, status: 'cancelled' };
        const back = shopItems[o.lines[0]?.itemId];
        if (back) shopItems[back.id] = { ...back, stock: back.stock + 1 };
      }
    const method: PayMethod = pay === 'points' ? 'LineUp wallet' : pay === 'bkash' ? 'bKash' : pay === 'nagad' ? 'Nagad' : pay === 'rocket' ? 'Rocket' : 'Bangla QR';
    orders[id] = {
      id,
      turfId: m.turfId,
      playerId: ME_ID,
      lines: [{ itemId, qty: 1 }],
      total: item.price,
      status: pay === 'points' ? 'paid' : 'awaiting_payment',
      code,
      at: now,
      machineId,
      paidWith: pay === 'points' ? 'points' : 'wallet',
      method,
      txn: `${new Date(now).toISOString().replace(/\D/g, '').slice(2, 14)}${String(now % 10000000).padStart(7, '0')}`,
    };
    const title = `${s.turfs[m.turfId]?.name ?? 'Turf'}: ${item.name}`;
    set({
      orders,
      shopItems,
      walletTxns: pay === 'points' ? [{ id: `w${now}-${paySeq++}`, amount: -item.price, title, kind: 'shop', method: 'Wallet', at: now }, ...s.walletTxns] : s.walletTxns,
    });
    return { id };
  },

  vendUpdate: (orderId, status) =>
    set((s) => {
      const o = s.orders[orderId];
      if (!o || o.status === status) return s;
      const done = o.status === 'dispensed' || o.status === 'failed' || o.status === 'cancelled';
      if (done) return s;
      const shopItems = { ...s.shopItems };
      let walletTxns = s.walletTxns;
      const now = Date.now();
      if (status === 'cancelled' && o.status === 'awaiting_payment') {
        const it = shopItems[o.lines[0]?.itemId];
        if (it) shopItems[it.id] = { ...it, stock: it.stock + 1 };
      }
      if (status === 'failed' && (o.status === 'paid' || o.status === 'dispensing'))
        walletTxns = [{ id: `w${now}-${paySeq++}`, amount: o.total, title: 'The machine couldn’t drop your drink', kind: 'refund', method: 'Wallet', at: now }, ...walletTxns];
      return { orders: { ...s.orders, [orderId]: { ...o, status } }, shopItems, walletTxns };
    }),

  putOrder: (order) => set((s) => ({ orders: { ...s.orders, [order.id]: { ...s.orders[order.id], ...order } } })),

  claimMachine: (machineId, code, turfId, name) => {
    const id = machineId.trim().toLowerCase();
    // In the demo, the machine fresh from the factory shows 246810.
    if (id !== 'vm-new-01' || code !== '246810') return { error: 'That machine id and code don’t match. Check the machine’s screen.' };
    if (get().machines[id]) return { error: 'That machine is already paired.' };
    set((s) => {
      // Loaded like the turf's other machine, empty until the owner counts what went in.
      const bySlot = new Map<string, ShopItem>();
      for (const it of Object.values(s.shopItems)) if (it.turfId === turfId && it.kind === 'drink' && it.slot && !bySlot.has(it.slot)) bySlot.set(it.slot, it);
      const shopItems = { ...s.shopItems };
      for (const [slot, it] of bySlot) shopItems[`${id}-${slot}`] = { ...it, id: `${id}-${slot}`, machineId: id, stock: 0 };
      return { machines: { ...s.machines, [id]: { id, turfId, name: name?.trim() || 'Drinks machine', firmware: '1.0.0', lastSeen: Date.now() } }, shopItems };
    });
    return null;
  },

  setTurfPrice: (turfId, price) => set((s) => ({ turfs: { ...s.turfs, [turfId]: { ...s.turfs[turfId], pricePerHour: price } } })),

  setPlanPrice: (planId, price) => set((s) => ({ plans: { ...s.plans, [planId]: { ...s.plans[planId], price } } })),
    }),
    {
      name: 'lineup',
      version: 6,
      // Data saved by the first prototype doesn't fit the new model; start fresh.
      migrate: () => ({}),
      storage: createJSONStorage(() => savedState),
      // Only what people create on the device. Everything else is demo seed data.
      partialize: (s) => ({
        session: s.session,
        bookings: changed(s.bookings, SEED.bookings),
        games: s.games,
        members: changed(s.members, SEED.members),
        payments: changed(s.payments, SEED.payments),
        referees: s.referees,
        plans: s.plans,
        matches: Object.fromEntries(Object.entries(s.matches).filter(([, m]) => m.gameId || m.refereeId)),
        turfPrices: Object.fromEntries(Object.values(s.turfs).map((t) => [t.id, t.pricePerHour])),
        lobbies: s.lobbies,
        teamRequests: s.teamRequests,
        chats: s.chats,
        connections: s.connections,
        seen: s.seen,
        walletTxns: s.walletTxns,
        registeredTournaments: s.registeredTournaments,
        themePref: s.themePref,
        motionPref: s.motionPref,
        agreedAt: s.agreedAt,
        kyc: s.kyc,
        orders: s.orders,
        walletApp: s.walletApp,
        stock: Object.fromEntries(Object.values(s.shopItems).map((i) => [i.id, i.stock])),
        newTurfs: Object.values(s.turfs).filter((t) => !SEED_TURFS.has(t.id)),
        blocked: s.blocked,
        solo: soloSaved(s),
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
          themePref = 'system',
          motionPref = 'on',
          agreedAt = null,
          kyc = {},
          orders = {},
          walletApp = 'bkash',
          stock = {},
          newTurfs = [],
          blocked = [],
          referees = {},
          plans = {},
          matches = {},
          turfPrices = {},
          solo,
        } = (saved ?? {}) as Partial<
          Pick<
            State,
            | 'session'
            | 'bookings'
            | 'games'
            | 'members'
            | 'payments'
            | 'lobbies'
            | 'teamRequests'
            | 'chats'
            | 'connections'
            | 'seen'
            | 'walletTxns'
            | 'registeredTournaments'
            | 'themePref'
            | 'motionPref'
            | 'agreedAt'
            | 'kyc'
            | 'orders'
            | 'walletApp'
            | 'blocked'
            | 'referees'
            | 'plans'
            | 'matches'
          > & { turfPrices: Record<string, number>; stock: Record<string, number>; newTurfs: Turf[]; solo: SoloSaved }
        >;
        // Other people's bookings from the live feed are refreshed on launch; keep yours and the turf's edits.
        const kept = Object.fromEntries(Object.entries(bookings).filter(([id, b]) => current.bookings[id] || b.bookedById === ME_ID));
        const all = { ...current.bookings, ...kept };
        const turfs = { ...current.turfs, ...Object.fromEntries(newTurfs.map((t) => [t.id, t])) };
        const shopItems = { ...current.shopItems };
        for (const [id, n] of Object.entries(stock)) if (shopItems[id]) shopItems[id] = { ...shopItems[id], stock: n };
        for (const [id, price] of Object.entries(turfPrices)) if (turfs[id]) turfs[id] = { ...turfs[id], pricePerHour: price };
        const tonight = nightKey();
        for (const b of Object.values(all)) {
          if (b.bookedById !== ME_ID || b.date !== tonight) continue;
          const t = turfs[b.turfId];
          if (t) turfs[b.turfId] = { ...t, slots: t.slots.map((sl) => (sl.hour === b.hour ? { ...sl, status: 'mine' } : sl)) };
        }
        const held = soloMerge(solo, current);
        for (const x of Object.values(held.slots ?? {})) {
          if (x.night !== tonight || x.status === 'released') continue;
          const t = turfs[x.turfId];
          if (t) turfs[x.turfId] = { ...t, slots: t.slots.map((sl) => (sl.hour === x.hour ? { ...sl, status: x.bookerId === ME_ID ? 'mine' : 'booked' } : sl)) };
        }
        return {
          ...current,
          ...held,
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
          themePref,
          motionPref,
          agreedAt,
          kyc,
          orders,
          walletApp,
          shopItems,
          blocked,
          referees: { ...current.referees, ...referees },
          plans: { ...current.plans, ...plans },
          matches: { ...current.matches, ...matches },
          turfs,
        };
      },
    },
  ),
);
