import { nightKey } from '@/data/game';
import type { Booking, Chat, EventDetail, Format, Game, GameEvent, GameEventType, GameMode, Kyc, Lobby, Payment, PayMethod, Player, PlayerStats, Position, ShopItem, ShopOrder, Side, Team, Turf, VendingMachine } from '@/data/types';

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
  rate_60: number;
  rate_90: number;
  rate_120: number;
  rating: number;
  amenities: string[];
  slot_hours: number[];
  lat: number;
  lng: number;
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
export type BookingRow = {
  id: string;
  turf_id: string;
  night: string;
  hour: number;
  price: number;
  team_id: string | null;
  booked_by: string | null;
  label: string;
  paid: boolean;
  demo: boolean;
  cancelled_at: string | null;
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
};
export type LobbyPlayerRow = { lobby_id: string; profile_id: string; invited: boolean; joined_at: string | null };
export type GameRow = {
  id: string;
  booking_id: string;
  turf_id: string;
  run_by: string | null;
  format: Format;
  mode: GameMode;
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
/** Who played for which side of a game. */
export type GamePlayerRow = { game_id: string; profile_id: string; side: 'A' | 'B' };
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
export type PaymentRow = {
  id: string;
  turf_id: string | null;
  profile_id: string | null;
  purpose: 'share' | 'booking' | 'desk' | 'vend';
  booking_id: string | null;
  order_id: string | null;
  amount: number;
  method: PayMethod;
  status: 'pending' | 'paid' | 'failed' | 'refunded';
  payer: string;
  description: string;
  created_at: string;
  paid_at: string | null;
};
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
    pricePerHour: r.rate_60,
    rates: { 60: r.rate_60, 90: r.rate_90, 120: r.rate_120 },
    rating: Number(r.rating),
    amenities: r.amenities,
    slots: [...r.slot_hours]
      .sort((a, b) => nightOrder(a) - nightOrder(b))
      .map((hour) => ({ hour, status: mine.has(hour) ? 'mine' : byHour.get(hour)?.taken ? 'booked' : 'open' })),
    coords: { lat: r.lat, lng: r.lng },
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
    stats: stats ?? zero,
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

export function booking(r: BookingRow, players: BookingPlayerRow[], gameIds: string[]): Booking {
  const mine = players.filter((p) => p.booking_id === r.id);
  return {
    id: r.id,
    turfId: r.turf_id,
    date: r.night,
    price: r.price,
    teamId: r.team_id ?? undefined,
    bookedById: toLocal(r.booked_by) ?? '',
    label: r.label,
    paid: r.paid,
    demo: r.demo || undefined,
    hour: r.hour,
    rosterIds: localIds(mine.map((p) => p.profile_id)),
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
export function game(r: GameRow, players: GamePlayerRow[], events: EventRow[], runner: (runBy: string | null) => string): Game {
  const side = (s: 'A' | 'B') => localIds(players.filter((p) => p.game_id === r.id && p.side === s).map((p) => p.profile_id));
  return {
    id: r.id,
    bookingId: r.booking_id,
    turfId: r.turf_id,
    format: r.format,
    mode: r.mode,
    sides: { A: side('A'), B: side('B') },
    refereeId: runner(r.run_by),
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
    teams: r.teams ?? undefined,
    result: r.result,
    submittedAt: ms(r.submitted_at),
    confirmedAt: ms(r.confirmed_at),
  };
}

export function payment(r: PaymentRow): Payment {
  return {
    id: r.id,
    turfId: r.turf_id ?? '',
    payer: r.payer,
    amount: r.amount,
    method: r.method,
    purpose: r.description,
    at: ms(r.paid_at ?? r.created_at)!,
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
  /** The payment behind a vend. An object at runtime; typed loosely as PostgREST infers embeds as lists. */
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
    paidWith: 'wallet',
    method: pay?.method ?? undefined,
    txn: pay?.merchant_txn_id ?? undefined,
  };
}

export type MachineRow = { id: string; turf_id: string; name: string; spot: string | null; temp_c: number | null; firmware: string | null; fault: string | null; last_seen_at: string | null };
export function machine(r: MachineRow): VendingMachine {
  return { id: r.id, turfId: r.turf_id, name: r.name, spot: r.spot ?? undefined, tempC: r.temp_c ?? undefined, firmware: r.firmware ?? undefined, fault: r.fault ?? undefined, lastSeen: ms(r.last_seen_at) };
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
