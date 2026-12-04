import { nightKey } from '@/data/game';
import type { AutoJoin, Booking, Chat, Payout, Refund, SeatRequest, Share, SharedSlot, EventDetail, Format, Game, GameEvent, GameEventType, GameMode, Kyc, Lobby, Match, Member, Payment, PayMethod, Plan, Player, PlayerStats, Position, Referee, ShopItem, ShopOrder, Side, Team, Tournament, Turf, VendingMachine, WalletMethod, WalletTxn } from '@/data/types';

import { localEventId, localIds, toLocal } from './ids';

/* ---------- Rows, as PostgREST returns them ---------- */

export type ProfileRow = {
  id: string;
  role: 'player' | 'owner' | 'referee';
  name: string;
  handle: string | null;
  area: string | null;
  position: Position | null;
  foot: Player['foot'] | null;
  bio: string;
  availability: string[];
  looking_for: Player['lookingFor'];
  kit: string | null;
  number: number | null;
  photo_url?: string | null;
  reliability?: number;
};
export type StatsRow = {
  profile_id: string;
  matches: number;
  goals: number;
  assists: number;
  clean_sheets: number;
  motm: number;
  wins: number;
  draws: number;
  losses: number;
};
export type TurfRow = {
  id: string;
  name: string;
  area: string;
  address: string;
  rooftop: boolean;
  formats: Format[];
  price_per_hour: number;
  rating: number;
  amenities: string[];
  slot_hours: number[];
  lat: number;
  lng: number;
  photo_url?: string | null;
  demoted_until?: string | null;
};
export type SlotRow = { turf_id: string; hour: number; taken: boolean; team_id: string | null; lobby_id: string | null };
export type TeamRow = {
  id: string;
  name: string;
  short: string;
  area: string | null;
  captain_id: string | null;
  kit: string;
  level: Team['level'];
  open_spots: number;
  wants: Position[];
};
export type RefereeRow = { id: string; profile_id: string | null; name: string; fee: number; rating: number; ratings: number; phone?: string; linked?: boolean };
export type BookingRow = {
  id: string;
  turf_id: string;
  night: string;
  hour: number;
  price: number;
  team_id: string | null;
  booked_by: string | null;
  label: string;
  referee_id: string | null;
  paid: boolean;
  cancelled_at: string | null;
  /* Shared slots (migration 012). Absent from an older server. */
  mode?: 'whole' | 'shared';
  hold_status?: SharedSlot['status'] | null;
  format?: Format | null;
  min_players?: number | null;
  max_players?: number | null;
  share?: number | null;
  held_at?: string | null;
  pay_by?: string | null;
  confirmed_at?: string | null;
  released_at?: string | null;
  release_reason?: SharedSlot['releaseReason'] | null;
  release_note?: string | null;
  settled_at?: string | null;
  created_at?: string | null;
  /* Checkpoint v2 (migration 015). */
  lane?: SharedSlot['lane'] | null;
  confirm_threshold?: number | null;
};
export type BookingPlayerRow = { booking_id: string; profile_id: string; checked_in_at: string | null };
export type LobbyRow = {
  id: string;
  turf_id: string;
  night: string;
  hour: number;
  host_id: string;
  format: Format;
  size: number;
  needed: number;
  level: Lobby['level'];
  split_per_head: number;
  note: string;
  wants: Position[];
  status: 'open' | 'booked' | 'cancelled';
  booking_id: string | null;
  hold_until: string | null;
  /** The public listing of a shared slot. */
  shared?: boolean;
  created_at?: string | null;
};

/** A shared slot's listing, from slot_listings(): the lobby plus the booking's hold, public parts only. */
export type ListingRow = LobbyRow & {
  hold_status: SharedSlot['status'] | null;
  price: number | null;
  min_players: number | null;
  max_players: number | null;
  share: number | null;
  pay_by: string | null;
  confirmed_at: string | null;
  released_at: string | null;
  release_reason: SharedSlot['releaseReason'] | null;
  release_note: string | null;
  /** Paid seats, given-up ones included. */
  paid_seats: number | null;
  /* Checkpoint v2. */
  lane?: SharedSlot['lane'] | null;
  confirm_threshold?: number | null;
};
export type LobbyPlayerRow = { lobby_id: string; profile_id: string; invited: boolean; joined_at: string | null };
export type TournamentRow = {
  id: string;
  name: string;
  turf_id: string;
  format: Format;
  status: Tournament['status'];
  starts_on: string;
  ends_on: string;
  closes_on: string | null;
  entry_fee: number;
  prizes: { place: string; amount: number }[];
  organiser: string;
  max_teams: number;
};
export type StandingRow = { tournament_id: string; team_id: string; p: number; w: number; d: number; l: number; gf: number; ga: number };
export type FixtureRow = {
  id: string;
  tournament_id: string | null;
  turf_id: string;
  home_id: string;
  away_id: string;
  kickoff: string;
  round: string | null;
  duration_min: number;
  referee_id: string | null;
  status: Match['status'];
  home_score: number;
  away_score: number;
};
export type GameRow = {
  id: string;
  booking_id: string | null;
  fixture_id: string | null;
  turf_id: string;
  run_by: string | null;
  referee_id: string | null;
  format: Format;
  mode: GameMode;
  side_a: string[];
  side_b: string[];
  teams: Game['teams'] | null;
  status: Game['status'];
  period: number;
  banked_ms: number;
  running_since: string | null;
  best_id: string | null;
  result: NonNullable<Game['result']>;
  started_at: string;
  ended_at: string | null;
  submitted_at: string | null;
  confirmed_at: string | null;
};
export type EventRow = {
  id: string;
  game_id: string;
  type: GameEventType;
  side: Side | null;
  player_id: string | null;
  assist_id: string | null;
  victim_id: string | null;
  in_id: string | null;
  detail: EventDetail | null;
  period: number;
  clock_ms: number;
};
export type PlanRow = { id: string; turf_id: string; name: string; kind: Plan['kind']; price: number; games: number | null; blurb: string };
export type MembershipRow = {
  id: string;
  turf_id: string;
  plan_id: string;
  profile_id: string | null;
  name: string;
  phone: string;
  joined_at: string;
  paid_until: string;
  games_this_month: number;
};
export type PaymentRow = {
  id: string;
  turf_id: string | null;
  profile_id: string | null;
  purpose: 'booking' | 'membership' | 'entry' | 'desk' | 'topup' | 'share' | 'vend';
  ref_id: string | null;
  amount: number;
  method: PayMethod;
  status: 'pending' | 'paid' | 'failed' | 'refunded';
  payer: string;
  description: string;
  created_at: string;
  paid_at: string | null;
};
export type LedgerRow = { id: string; amount: number; kind: string; title: string; method: string; payment_id: string | null; created_at: string };
export type MessageRow = { id: string; chat_id: string; from_id: string | null; body: string; created_at: string };
export type ChatRow = { id: string; kind: 'dm' | 'team'; team_id: string | null };
export type ChatMemberRow = { chat_id: string; profile_id: string; last_read_at: string };

/* ---------- Rows to app types ---------- */

const ms = (iso: string | null | undefined) => (iso ? new Date(iso).getTime() : undefined);
const nightOrder = (h: number) => (h < 6 ? h + 24 : h);

export function turf(r: TurfRow, slots: SlotRow[], mine: Set<number>): Turf {
  const byHour = new Map(slots.filter((s) => s.turf_id === r.id).map((s) => [s.hour, s]));
  return {
    id: r.id,
    name: r.name,
    area: r.area,
    address: r.address,
    rooftop: r.rooftop,
    formats: r.formats,
    pricePerHour: r.price_per_hour,
    rating: Number(r.rating),
    amenities: r.amenities,
    slots: [...r.slot_hours]
      .sort((a, b) => nightOrder(a) - nightOrder(b))
      .map((hour) => ({ hour, status: mine.has(hour) ? 'mine' : byHour.get(hour)?.taken ? 'booked' : 'open' })),
    coords: { lat: r.lat, lng: r.lng },
    photo: r.photo_url ?? undefined,
    demoted: !!r.demoted_until && Date.parse(r.demoted_until) > Date.now(),
  };
}

/** A new player starts level: a 6.0 rating and nothing counted until refereed games come in. */
const zero: PlayerStats = { matches: 0, goals: 0, assists: 0, cleanSheets: 0, motm: 0, wins: 0, draws: 0, losses: 0, rating: 6, reliability: 100 };

export function player(p: ProfileRow, teamIds: string[], stats?: PlayerStats): Player {
  return {
    id: toLocal(p.id)!,
    name: p.name,
    handle: p.handle ?? p.name.toLowerCase().replace(/[^a-z0-9]+/g, '.'),
    area: p.area ?? '',
    position: p.position ?? 'MID',
    foot: p.foot ?? 'Right',
    age: 26,
    bio: p.bio,
    availability: p.availability,
    lookingFor: p.looking_for,
    stats: { ...(stats ?? zero), reliability: p.reliability ?? 100 },
    form: [],
    heat: [],
    teamIds,
    endorsements: [],
    kit: p.kit ?? undefined,
    number: p.number ?? undefined,
    photo: p.photo_url ?? undefined,
  };
}

/**
 * The server counts every confirmed game; the app adds the games it has loaded
 * on top of a player's base stats. Base is the server total minus those, so
 * nothing is counted twice.
 */
export function baseStats(server: StatsRow | undefined, loaded: { goals: number; assists: number; cleanSheets: number; motm: number; w: number; d: number; l: number }): PlayerStats {
  if (!server) return zero;
  const n = (x: number) => Math.max(0, x);
  return {
    ...zero,
    matches: n(server.matches - (loaded.w + loaded.d + loaded.l)),
    goals: n(server.goals - loaded.goals),
    assists: n(server.assists - loaded.assists),
    cleanSheets: n(server.clean_sheets - loaded.cleanSheets),
    motm: n(server.motm - loaded.motm),
    wins: n(server.wins - loaded.w),
    draws: n(server.draws - loaded.d),
    losses: n(server.losses - loaded.l),
  };
}

export function team(r: TeamRow, memberIds: string[], record?: { w: number; d: number; l: number }): Team {
  return {
    id: r.id,
    name: r.name,
    short: r.short,
    area: r.area ?? '',
    captainId: toLocal(r.captain_id) ?? '',
    memberIds,
    kit: r.kit,
    record: record ?? { w: 0, d: 0, l: 0 },
    level: r.level,
    openSpots: r.open_spots,
    wants: r.wants,
  };
}

export function referee(r: RefereeRow, turfIds: string[]): Referee {
  return { id: r.id, name: r.name, phone: r.phone ?? '', turfIds, fee: r.fee, rating: Number(r.rating), ratings: r.ratings, linked: r.linked ?? !!r.profile_id };
}

export function booking(r: BookingRow, players: BookingPlayerRow[], gameIds: string[]): Booking {
  const mine = players.filter((p) => p.booking_id === r.id);
  return {
    id: r.id,
    turfId: r.turf_id,
    date: r.night,
    price: r.price,
    teamId: r.team_id ?? undefined,
    refereeId: r.referee_id ?? undefined,
    bookedById: toLocal(r.booked_by) ?? '',
    label: r.label,
    paid: r.paid,
    hour: r.hour,
    rosterIds: localIds(mine.map((p) => p.profile_id)),
    shared: r.mode === 'shared' || undefined,
    checkedInIds: localIds(mine.filter((p) => p.checked_in_at).map((p) => p.profile_id)),
    gameIds,
  };
}

export function lobby(r: LobbyRow, players: LobbyPlayerRow[]): Lobby {
  const mine = players.filter((p) => p.lobby_id === r.id);
  const joined = mine.filter((p) => p.joined_at).sort((a, b) => (a.joined_at! < b.joined_at! ? -1 : 1));
  const ids = localIds([r.host_id, ...joined.map((p) => p.profile_id).filter((id) => id !== r.host_id)]);
  return {
    id: r.id,
    turfId: r.turf_id,
    hostId: toLocal(r.host_id)!,
    hour: r.hour,
    format: r.format,
    size: r.size,
    needed: r.needed,
    joinedIds: ids,
    level: r.level,
    splitPerHead: r.split_per_head,
    note: r.note,
    wants: r.wants,
    status: r.status === 'booked' ? 'booked' : 'open',
    bookingId: r.booking_id ?? undefined,
    holdUntil: ms(r.hold_until),
    invitedIds: localIds(mine.filter((p) => p.invited).map((p) => p.profile_id)),
  };
}

const dhaka = (iso: string) => new Date(new Date(iso).getTime() + 6 * 3600_000);
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const day = (d: string) => {
  const [, m, dd] = d.split('-').map(Number);
  return `${MONTHS[m - 1]} ${dd}`;
};

export function fixture(r: FixtureRow, gameId?: string): Match {
  const k = dhaka(r.kickoff);
  return {
    id: r.id,
    tournamentId: r.tournament_id ?? undefined,
    turfId: r.turf_id,
    homeId: r.home_id,
    awayId: r.away_id,
    status: r.status,
    kickoff: `${String(k.getUTCHours()).padStart(2, '0')}:${String(k.getUTCMinutes()).padStart(2, '0')}`,
    minute: r.status === 'finished' ? r.duration_min : 0,
    durationMin: r.duration_min,
    homeScore: r.home_score,
    awayScore: r.away_score,
    events: [],
    round: r.round ?? undefined,
    refereeId: r.referee_id ?? undefined,
    gameId,
  };
}

export function tournament(r: TournamentRow, teamIds: string[], table: StandingRow[], matchIds: string[]): Tournament {
  const total = r.prizes.reduce((n, p) => n + p.amount, 0);
  return {
    id: r.id,
    name: r.name,
    turfId: r.turf_id,
    format: r.format,
    status: r.status,
    dates: `${day(r.starts_on)} – ${day(r.ends_on)}`,
    entryFee: r.entry_fee,
    prize: total ? `৳${total.toLocaleString('en-IN')}` : 'Bragging rights',
    prizes: r.prizes,
    organiser: r.organiser,
    closes: r.closes_on ? day(r.closes_on) : undefined,
    teamIds,
    maxTeams: r.max_teams,
    table: table
      .filter((t) => t.tournament_id === r.id)
      .map((t) => ({ teamId: t.team_id, p: t.p, w: t.w, d: t.d, l: t.l, gf: t.gf, ga: t.ga })),
    matchIds,
    bracket: [],
  };
}

export function gameEvent(r: EventRow): GameEvent {
  return {
    id: localEventId(r.id),
    type: r.type,
    side: r.side ?? undefined,
    playerId: toLocal(r.player_id),
    assistId: toLocal(r.assist_id),
    detail: r.detail ?? undefined,
    victimId: toLocal(r.victim_id),
    inId: toLocal(r.in_id),
    period: r.period,
    clockMs: r.clock_ms,
  };
}

/** `runner` is what the app calls whoever runs the console: their session id when it's you. */
export function game(r: GameRow, events: EventRow[], runner: (runBy: string | null, refereeId: string | null) => string): Game {
  return {
    id: r.id,
    bookingId: r.booking_id ?? '',
    turfId: r.turf_id,
    format: r.format,
    mode: r.mode,
    sides: { A: localIds(r.side_a), B: localIds(r.side_b) },
    refereeId: runner(r.run_by, r.referee_id),
    status: r.status,
    period: r.period,
    bankedMs: r.banked_ms,
    runningSince: ms(r.running_since) ?? null,
    events: events
      .filter((e) => e.game_id === r.id)
      .sort((a, b) => a.period - b.period || a.clock_ms - b.clock_ms)
      .map(gameEvent),
    startedAt: ms(r.started_at)!,
    endedAt: ms(r.ended_at),
    bestId: toLocal(r.best_id),
    matchId: r.fixture_id ?? undefined,
    teams: r.teams ?? undefined,
    result: r.result,
    submittedAt: ms(r.submitted_at),
    confirmedAt: ms(r.confirmed_at),
  };
}

export function plan(r: PlanRow): Plan {
  return { id: r.id, turfId: r.turf_id, name: r.name, price: r.price, kind: r.kind, games: r.games ?? undefined, blurb: r.blurb };
}

export function member(r: MembershipRow): Member {
  return {
    id: r.id,
    turfId: r.turf_id,
    name: r.name,
    phone: r.phone,
    playerId: toLocal(r.profile_id),
    planId: r.plan_id,
    joinedAt: ms(r.joined_at)!,
    paidUntil: ms(r.paid_until)!,
    gamesThisMonth: r.games_this_month,
  };
}

export function payment(r: PaymentRow): Payment {
  return {
    id: r.id,
    turfId: r.turf_id ?? '',
    memberId: r.purpose === 'membership' ? (r.ref_id ?? undefined) : undefined,
    payer: r.payer,
    amount: r.amount,
    method: r.method,
    purpose: r.description,
    at: ms(r.paid_at ?? r.created_at)!,
  };
}

const WALLET_KINDS: WalletTxn['kind'][] = ['topup', 'booking', 'membership', 'entry', 'qr', 'prize', 'split', 'shop', 'refund', 'share', 'sub_split', 'bonus', 'reward', 'expired'];
const WALLET_METHODS: WalletMethod[] = ['bKash', 'Nagad', 'Rocket', 'Card', 'Bank', 'Bangla QR', 'Wallet'];

export function walletTxn(r: LedgerRow): WalletTxn {
  return {
    id: r.id,
    amount: r.amount,
    title: r.title,
    // A refund lands like a top-up: money back in.
    kind: WALLET_KINDS.includes(r.kind as WalletTxn['kind']) ? (r.kind as WalletTxn['kind']) : 'topup',
    method: WALLET_METHODS.includes(r.method as WalletMethod) ? (r.method as WalletMethod) : 'Wallet',
    at: ms(r.created_at)!,
    ref: r.payment_id ?? undefined,
  };
}

export function chat(r: ChatRow, members: ChatMemberRow[], messages: MessageRow[], me: string): Chat {
  const others = members.filter((m) => m.chat_id === r.id && m.profile_id !== me);
  const read = members.find((m) => m.chat_id === r.id && m.profile_id === me)?.last_read_at ?? '';
  const mine = messages.filter((m) => m.chat_id === r.id).sort((a, b) => (a.created_at < b.created_at ? -1 : 1));
  return {
    id: r.id,
    kind: r.kind,
    withId: r.kind === 'team' ? r.team_id! : (toLocal(others[0]?.profile_id) ?? ''),
    messages: mine.map((m) => ({ id: m.id, fromId: toLocal(m.from_id) ?? '', text: m.body, at: ms(m.created_at)! })),
    unread: mine.filter((m) => m.from_id !== me && m.created_at > read).length,
  };
}

/** Tonight, as the database counts nights. */
export const tonight = () => nightKey();

/* ---------- At the turf ---------- */

export type ItemRow = {
  id: string;
  turf_id: string;
  kind: ShopItem['kind'];
  name: string;
  detail: string;
  price: number;
  stock: number;
  art: ShopItem['art'];
  tone: ShopItem['tone'];
  sizes: string[];
  machine: string | null;
  slot: string | null;
  machine_id: string | null;
};
export function shopItem(r: ItemRow): ShopItem {
  return {
    id: r.id,
    turfId: r.turf_id,
    kind: r.kind,
    name: r.name,
    detail: r.detail,
    price: r.price,
    stock: r.stock,
    art: r.art,
    tone: r.tone,
    sizes: r.sizes?.length ? r.sizes : undefined,
    machine: r.machine ?? undefined,
    slot: r.slot ?? undefined,
    machineId: r.machine_id ?? undefined,
  };
}

export type OrderRow = {
  id: string;
  turf_id: string;
  profile_id: string | null;
  lines: { item_id: string; qty: number; size?: string }[];
  total: number;
  status: ShopOrder['status'];
  code: string;
  created_at: string;
  machine_id: string | null;
  paid_with: 'points' | 'wallet';
  /** The payment behind a wallet vend. An object at runtime; typed loosely as PostgREST infers embeds as lists. */
  payments: OrderPay | OrderPay[] | null;
};
type OrderPay = { method: PayMethod; merchant_txn_id: string | null };
export function shopOrder(r: OrderRow): ShopOrder {
  const pay = Array.isArray(r.payments) ? r.payments[0] : r.payments;
  return {
    id: r.id,
    turfId: r.turf_id,
    playerId: toLocal(r.profile_id) ?? '',
    lines: r.lines.map((l) => ({ itemId: l.item_id, qty: l.qty, size: l.size })),
    total: r.total,
    // A refunded desk order is done with, like one that came back.
    status: r.status === 'refunded' && !r.machine_id ? 'returned' : r.status,
    code: r.code,
    at: ms(r.created_at)!,
    machineId: r.machine_id ?? undefined,
    paidWith: r.paid_with,
    method: r.paid_with === 'points' ? 'LineUp wallet' : (pay?.method ?? undefined),
    txn: pay?.merchant_txn_id ?? undefined,
  };
}

export type MachineRow = { id: string; turf_id: string; name: string; firmware: string | null; fault: string | null; last_seen_at: string | null };
export function machine(r: MachineRow): VendingMachine {
  return { id: r.id, turfId: r.turf_id, name: r.name, firmware: r.firmware ?? undefined, fault: r.fault ?? undefined, lastSeen: ms(r.last_seen_at) };
}

export type KycRow = {
  turf_id: string;
  legal_name: string;
  docs: Record<string, string>;
  payout_method: Kyc['payout']['method'];
  payout_account: string;
  payout_name: string;
  status: Kyc['status'];
  note: string | null;
  submitted_at: string;
  reviewed_at: string | null;
};
export function kyc(r: KycRow): Kyc {
  return {
    turfId: r.turf_id,
    status: r.status,
    legalName: r.legal_name,
    nidLast4: '',
    docs: {},
    payout: { method: r.payout_method, account: r.payout_account, name: r.payout_name },
    submittedAt: ms(r.submitted_at)!,
    reviewedAt: ms(r.reviewed_at) ?? undefined,
    note: r.note ?? undefined,
  };
}

/* ---------- Shared slots (migration 012) ---------- */

export type ShareRow = {
  id: string;
  booking_id: string;
  profile_id: string | null;
  guest_name: string | null;
  request_id: string | null;
  amount: number;
  payment_id: string | null;
  status: Share['status'];
  pay_until: string;
  paid_at: string | null;
  rebate: number;
  refund_reason: Share['refundReason'] | null;
  created_at: string;
  /* Settlement v2 (migration 016). */
  late_join?: boolean;
  pending_sub_points?: number;
};
export type SeatRequestRow = {
  id: string;
  lobby_id: string;
  booking_id: string;
  profile_id: string;
  kind: SeatRequest['kind'];
  status: SeatRequest['status'];
  note: string;
  party?: string[] | null;
  expires_at: string;
  decided_at: string | null;
  created_at: string;
};
export type AutoJoinRow = {
  id: string;
  party: string[] | null;
  night: string;
  format: Format | null;
  radius_km: number;
  status: AutoJoin['status'];
  created_at: string;
};
export type RefundRow = {
  id: string;
  payment_id: string;
  share_id: string | null;
  profile_id: string | null;
  amount: number;
  reason: Refund['reason'];
  via: Refund['via'];
  status: Refund['status'];
  created_at: string;
  sent_at?: string | null;
  done_at: string | null;
};
export type PayoutRow = {
  id: string;
  turf_id: string;
  booking_id: string;
  amount: number;
  due_on: string;
  status: Payout['status'];
  method: string | null;
  reference: string | null;
  sent_at: string | null;
};

const SHARE_METHODS: Record<string, WalletMethod> = { bKash: 'bKash', Nagad: 'Nagad', Rocket: 'Rocket', Card: 'Card', Bank: 'Bank', 'Bangla QR': 'Bangla QR', 'LineUp wallet': 'Wallet' };
/** How a payment was made, in the wallet's words, so a refund can say where it goes. */
export const walletMethodOf = (m: PayMethod | undefined): WalletMethod | undefined => (m ? SHARE_METHODS[m] : undefined);

/**
 * A shared slot from what this person can see: the booking itself when
 * they're in it (or run the turf), and its public listing (slot_listings),
 * which carries the hold, the price and how many seats are paid.
 */
export function sharedSlot(b: BookingRow | undefined, l: ListingRow | undefined, turfPrice: number): SharedSlot | null {
  if (!b && !l?.booking_id) return null;
  const format = (b?.format ?? l?.format ?? '5-a-side') as Format;
  const min = b?.min_players ?? l?.min_players ?? Number(format[0]) * 2;
  const threshold = b?.confirm_threshold ?? l?.confirm_threshold ?? 10;
  const price = b?.price ?? l?.price ?? turfPrice;
  const share = b?.share ?? l?.share ?? l?.split_per_head ?? Math.ceil(price / threshold);
  const seats = l?.paid_seats ?? (l ? Math.max(0, l.size - l.needed) : 0);
  const status: SharedSlot['status'] = b?.hold_status ?? l?.hold_status ?? (l?.status === 'cancelled' ? 'released' : seats >= threshold ? 'confirmed' : 'held');
  return {
    id: b?.id ?? l!.booking_id!,
    lobbyId: l?.id ?? '',
    turfId: b?.turf_id ?? l!.turf_id,
    night: b?.night ?? l!.night,
    hour: b?.hour ?? l!.hour,
    format,
    bookerId: toLocal(b?.booked_by ?? l?.host_id) ?? '',
    level: l?.level ?? 'Casual',
    wants: l?.wants ?? [],
    note: l?.note ?? '',
    price,
    share,
    minPlayers: min,
    maxPlayers: b?.max_players ?? l?.max_players ?? l?.size ?? min,
    status,
    createdAt: ms(b?.created_at ?? l?.created_at) ?? Date.now(),
    heldAt: ms(b?.held_at),
    payBy: ms(b?.pay_by ?? l?.pay_by ?? l?.hold_until),
    confirmedAt: ms(b?.confirmed_at ?? l?.confirmed_at),
    releasedAt: ms(b?.released_at ?? l?.released_at),
    releaseReason: b?.release_reason ?? l?.release_reason ?? undefined,
    releaseNote: b?.release_note ?? l?.release_note ?? undefined,
    settledAt: ms(b?.settled_at),
    known: !!b,
    paidSeats: seats,
    lane: (b?.lane ?? l?.lane ?? undefined) as SharedSlot['lane'],
    confirmThreshold: threshold,
  };
}

export function share(r: ShareRow, methodOf: (paymentId: string | null) => WalletMethod | undefined): Share {
  return {
    id: r.id,
    slotId: r.booking_id,
    playerId: toLocal(r.profile_id) ?? '',
    guestName: r.guest_name ?? undefined,
    requestId: r.request_id ?? undefined,
    amount: r.amount,
    status: r.status,
    payUntil: ms(r.pay_until)!,
    paidAt: ms(r.paid_at),
    method: methodOf(r.payment_id),
    rebate: r.rebate,
    lateJoin: r.late_join || undefined,
    pendingSubPoints: r.pending_sub_points ?? 0,
    refundReason: r.refund_reason ?? undefined,
  };
}

export function seatRequest(r: SeatRequestRow): SeatRequest {
  return {
    id: r.id,
    lobbyId: r.lobby_id,
    slotId: r.booking_id,
    playerId: toLocal(r.profile_id)!,
    kind: r.kind,
    status: r.status,
    note: r.note,
    party: (r.party ?? []).map((p) => toLocal(p)!),
    expiresAt: ms(r.expires_at)!,
    decidedAt: ms(r.decided_at),
    createdAt: ms(r.created_at)!,
  };
}

export function autoJoin(r: AutoJoinRow): AutoJoin {
  return {
    id: r.id,
    night: r.night,
    format: r.format ?? undefined,
    radiusKm: r.radius_km,
    party: (r.party ?? []).map((p) => toLocal(p)!),
    status: r.status,
    createdAt: ms(r.created_at)!,
  };
}

export function refund(r: RefundRow, method?: WalletMethod): Refund {
  return {
    id: r.id,
    shareId: r.share_id ?? undefined,
    amount: r.amount,
    reason: r.reason,
    via: r.via,
    status: r.status,
    method: method ?? (r.via === 'bkash' ? 'bKash' : r.via === 'manual' ? 'Bangla QR' : undefined),
    createdAt: ms(r.created_at)!,
    doneAt: ms(r.done_at),
  };
}

export function payout(r: PayoutRow): Payout {
  return {
    id: r.id,
    turfId: r.turf_id,
    slotId: r.booking_id,
    amount: r.amount,
    dueOn: r.due_on,
    status: r.status,
    method: r.method ?? undefined,
    reference: r.reference ?? undefined,
    sentAt: ms(r.sent_at),
  };
}
