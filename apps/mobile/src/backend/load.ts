import { counts, lines, nightKey, resultFor, score, sideOf } from '@/data/game';
import { ME_ID } from '@/data/seed';
import type { Game, Session } from '@/data/types';
import type { State } from '@/store/useLineUp';

import { api } from './api';
import { myUid, toLocal } from './ids';
import * as map from './map';

const uniq = (xs: (string | null | undefined)[]) => [...new Set(xs.filter((x): x is string => !!x))];

/** How someone signed in: their verified number ('' if none) and email, if any. */
export type Who = { phone: string; email?: string };

/** What the signed-in person's session is, from their profile and the turf or referee record behind it. */
export async function loadSession(who: Who): Promise<Session> {
  const { phone, email } = who;
  const r = await api<{ profile: { role: Session['role']; name: string } | null; turfId: string | null; refereeId: string | null }>('/api/world/session', {
    method: 'GET',
  });
  const p = r.profile;
  if (!p) return { userId: '', role: 'player', phone, email, name: '' };
  if (p.role === 'owner') {
    const turfId = r.turfId ?? undefined;
    return { userId: turfId ? `owner-${turfId}` : 'owner-pending', role: 'owner', phone, email, name: p.name, turfId };
  }
  if (p.role === 'referee') {
    return { userId: r.refereeId ?? 'ref-pending', role: 'referee', phone, email, name: p.name };
  }
  return { userId: ME_ID, role: 'player', phone, email, name: p.name };
}

/** What GET /api/world sends (backend/src/modules/world): the rows, as the database has them. */
type WorldRows = {
  turfs: map.TurfRow[];
  slots: map.SlotRow[];
  plans: map.PlanRow[];
  referees: map.RefereeRow[];
  refereeTurfs: { referee_id: string; turf_id: string }[];
  turfReferees: map.RefereeRow[];
  teams: map.TeamRow[];
  teamMembers: { team_id: string; profile_id: string }[];
  teamRecords: { team_id: string; w: number; d: number; l: number }[];
  tournaments: map.TournamentRow[];
  tournamentTeams: { tournament_id: string; team_id: string }[];
  fixtures: map.FixtureRow[];
  standings: map.StandingRow[];
  lobbies: map.LobbyRow[];
  lobbyPlayers: map.LobbyPlayerRow[];
  bookings: map.BookingRow[];
  bookingPlayers: map.BookingPlayerRow[];
  ledger: map.LedgerRow[];
  connections: { requester_id: string; addressee_id: string; status: string }[];
  chatMembers: map.ChatMemberRow[];
  chats: map.ChatRow[];
  messages: map.MessageRow[];
  memberships: map.MembershipRow[];
  payments: map.PaymentRow[];
  blocks: { blocked_id: string }[];
  items: map.ItemRow[];
  orders: map.OrderRow[];
  kyc: map.KycRow[];
  machines: map.MachineRow[];
  games: map.GameRow[];
  events: map.EventRow[];
  profiles: map.ProfileRow[];
  stats: map.StatsRow[];
  /* Shared slots (migration 012). Missing from an older server, so each defaults to none. */
  /** slot_listings(): open listings tonight to 14 nights ahead, plus any you have a share or request in (30 days), whatever their state. */
  openSlots?: map.ListingRow[];
  shares?: map.ShareRow[];
  seatRequests?: map.SeatRequestRow[];
  /** The caller's searches still waiting for a game (migration 020). */
  autoJoins?: map.AutoJoinRow[];
  refunds?: map.RefundRow[];
  payouts?: map.PayoutRow[];
};

export type Loaded = Pick<
  State,
  | 'players'
  | 'teams'
  | 'turfs'
  | 'matches'
  | 'tournaments'
  | 'lobbies'
  | 'chats'
  | 'connections'
  | 'registeredTournaments'
  | 'bookings'
  | 'plans'
  | 'members'
  | 'payments'
  | 'games'
  | 'walletTxns'
  | 'referees'
  | 'blocked'
  | 'shopItems'
  | 'orders'
  | 'kyc'
  | 'machines'
  | 'slots'
  | 'shares'
  | 'seatRequests'
  | 'autoJoins'
  | 'refunds'
  | 'payouts'
>;

/**
 * Everything this person can see, mapped into the app's shapes. The backend
 * reads it in one call (GET /api/world), as this person, so row level
 * security decides what comes back: a player gets their bookings and games,
 * an owner their turf's, a referee their assignments.
 */
export async function loadAll(session: Session): Promise<Loaded> {
  const uid = myUid()!;
  const tonight = nightKey();
  const {
    turfs,
    slots,
    plans,
    referees: refs,
    refereeTurfs: refTurfs,
    turfReferees: phones,
    teams,
    teamMembers: squads,
    teamRecords: records,
    tournaments: cups,
    tournamentTeams: entries,
    fixtures,
    standings,
    lobbies,
    lobbyPlayers,
    bookings,
    bookingPlayers,
    ledger,
    connections: links,
    chatMembers,
    chats,
    messages,
    memberships,
    payments,
    blocks,
    items,
    orders,
    kyc: kycRows,
    machines: machineRows,
    games: gameRows,
    events,
    profiles,
    stats,
    openSlots = [],
    shares: shareRows = [],
    seatRequests: requestRows = [],
    autoJoins: autoJoinRows = [],
    refunds: refundRows = [],
    payouts: payoutRows = [],
  } = await api<WorldRows>('/api/world', { method: 'GET', query: { night: tonight, turf: session.role === 'owner' ? session.turfId : undefined } });

  /* ---------- Map ---------- */

  const runner = (runBy: string | null, refereeId: string | null) => (runBy === uid ? session.userId : (refereeId ?? toLocal(runBy) ?? ''));
  const games: Record<string, Game> = Object.fromEntries(gameRows.map((g) => [g.id, map.game(g, events, runner)]));

  const teamIdsOf = (pid: string) => squads.filter((m) => m.profile_id === pid).map((m) => m.team_id);
  // What the loaded games will add on top of each player's base, so the server total isn't doubled.
  const loadedBy = (pid: string) => {
    const t = { goals: 0, assists: 0, cleanSheets: 0, motm: 0, w: 0, d: 0, l: 0 };
    const local = toLocal(pid)!;
    for (const g of Object.values(games)) {
      if (!counts(g)) continue;
      const side = sideOf(g, local);
      if (!side) continue;
      const l = lines(g)[local];
      t.goals += l?.goals ?? 0;
      t.assists += l?.assists ?? 0;
      if (score(g)[side === 'A' ? 'B' : 'A'] === 0) t.cleanSheets++;
      if (g.bestId === local) t.motm++;
      const r = resultFor(g, side);
      t[r === 'W' ? 'w' : r === 'D' ? 'd' : 'l']++;
    }
    return t;
  };
  const players = Object.fromEntries(
    profiles.map((p) => {
      const pl = map.player(p, teamIdsOf(p.id), map.baseStats(stats.find((s) => s.profile_id === p.id), loadedBy(p.id)));
      return [pl.id, pl];
    }),
  );
  if (!players[ME_ID]) {
    // Not onboarded yet: a blank card so screens have someone to show.
    players[ME_ID] = map.player(
      { id: uid, role: 'player', name: session.name || 'You', handle: null, area: null, position: null, foot: null, bio: '', availability: [], looking_for: 'casual', kit: null, number: null },
      teamIdsOf(uid),
    );
  }

  const myBookings = new Set(bookings.filter((b) => b.booked_by === uid && b.night === tonight).map((b) => `${b.turf_id}:${b.hour}`));
  const turfMap = Object.fromEntries(
    turfs.map((t) => [t.id, map.turf(t, slots, new Set(t.slot_hours.filter((h) => myBookings.has(`${t.id}:${h}`))))]),
  );

  const gamesOfBooking = (id: string) => gameRows.filter((g) => g.booking_id === id).sort((a, b) => (a.started_at < b.started_at ? -1 : 1)).map((g) => g.id);
  const bookingMap = Object.fromEntries(bookings.map((b) => [b.id, map.booking(b, bookingPlayers, gamesOfBooking(b.id))]));

  const gameOfFixture = (id: string) => gameRows.find((g) => g.fixture_id === id)?.id;
  const matches = Object.fromEntries(fixtures.map((f) => [f.id, map.fixture(f, gameOfFixture(f.id))]));

  const myTeams = new Set(teamIdsOf(uid));
  const tournaments = Object.fromEntries(
    cups.map((c) => [
      c.id,
      map.tournament(
        c,
        entries.filter((e) => e.tournament_id === c.id).map((e) => e.team_id),
        standings,
        fixtures.filter((f) => f.tournament_id === c.id).map((f) => f.id),
      ),
    ]),
  );

  const connections: Loaded['connections'] = {};
  for (const l of links) {
    const other = l.requester_id === uid ? l.addressee_id : l.requester_id;
    if (l.status === 'accepted') connections[toLocal(other)!] = 'connected';
    else if (l.requester_id === uid) connections[toLocal(other)!] = 'pending';
  }

  /* ---------- Shared slots ---------- */

  // A shared slot's lobby is only its listing: it never shows as an open game you join straight away.
  // The listing rows carry the hold's details; tonight's plain lobby rows only fill in a listing the server didn't send.
  const listings = new Map<string, map.ListingRow>();
  for (const l of openSlots) if (l.booking_id) listings.set(l.booking_id, l);
  for (const l of lobbies)
    if (l.shared && l.booking_id && !listings.has(l.booking_id))
      listings.set(l.booking_id, { ...l, hold_status: null, price: null, min_players: null, max_players: null, share: null, pay_by: null, confirmed_at: null, released_at: null, release_reason: null, release_note: null, paid_seats: null });
  const sharedBookings = new Map(bookings.filter((b) => b.mode === 'shared').map((b) => [b.id, b]));
  const priceOf = (turfId: string) => turfs.find((t) => t.id === turfId)?.price_per_hour ?? 0;
  const slotMap: Loaded['slots'] = {};
  for (const id of new Set([...sharedBookings.keys(), ...listings.keys()])) {
    const b = sharedBookings.get(id);
    const l = listings.get(id);
    const slot = map.sharedSlot(b, l, priceOf(b?.turf_id ?? l?.turf_id ?? ''));
    if (slot) slotMap[slot.id] = slot;
  }
  const methodOfPayment = new Map(payments.map((p) => [p.id, map.walletMethodOf(p.method)]));
  const shareMap = Object.fromEntries(shareRows.map((r) => [r.id, map.share(r, (pid) => (pid ? methodOfPayment.get(pid) : undefined))]));
  const methodOfShare = (id: string | null) => (id ? shareMap[id]?.method : undefined);

  const phoneOf = new Map(phones.map((r) => [r.id, r.phone]));
  const linkedOf = new Map(phones.map((r) => [r.id, r.linked]));
  return {
    players,
    teams: Object.fromEntries(
      teams.map((t) => [t.id, map.team(t, squads.filter((m) => m.team_id === t.id).map((m) => toLocal(m.profile_id)!), records.find((r) => r.team_id === t.id))]),
    ),
    turfs: turfMap,
    matches,
    tournaments,
    lobbies: lobbies.filter((l) => l.status !== 'cancelled' && !l.shared).map((l) => map.lobby(l, lobbyPlayers)),
    chats: Object.fromEntries(chats.map((c) => [c.id, map.chat(c, chatMembers, messages, uid)])),
    connections,
    registeredTournaments: uniq(entries.filter((e) => myTeams.has(e.team_id)).map((e) => e.tournament_id)),
    bookings: bookingMap,
    plans: Object.fromEntries(plans.map((p) => [p.id, map.plan(p)])),
    members: Object.fromEntries(memberships.map((m) => [m.id, map.member(m)])),
    payments: Object.fromEntries(payments.map((p) => [p.id, map.payment(p)])),
    games,
    walletTxns: ledger.map(map.walletTxn),
    blocked: blocks.map((b) => toLocal(b.blocked_id)!),
    referees: Object.fromEntries(
      refs.map((r) => [r.id, map.referee({ ...r, phone: phoneOf.get(r.id), linked: linkedOf.get(r.id) }, refTurfs.filter((x) => x.referee_id === r.id).map((x) => x.turf_id))]),
    ),
    shopItems: Object.fromEntries(items.map((i) => [i.id, map.shopItem(i)])),
    orders: Object.fromEntries(orders.map((o) => [o.id, map.shopOrder(o)])),
    kyc: Object.fromEntries(kycRows.map((k) => [k.turf_id, map.kyc(k)])),
    machines: Object.fromEntries(machineRows.map((m) => [m.id, map.machine(m)])),
    slots: slotMap,
    shares: shareMap,
    seatRequests: Object.fromEntries(requestRows.map((r) => [r.id, map.seatRequest(r)])),
    autoJoins: Object.fromEntries(autoJoinRows.map((r) => [r.id, map.autoJoin(r)])),
    refunds: Object.fromEntries(refundRows.map((r) => [r.id, map.refund(r, methodOfShare(r.share_id))])),
    payouts: Object.fromEntries(payoutRows.map((r) => [r.id, map.payout(r)])),
  };
}
