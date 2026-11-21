import { counts, lines, nightKey, resultFor, score, shiftNight, sideOf } from '@/data/game';
import { ME_ID } from '@/data/seed';
import type { Game, Session } from '@/data/types';
import type { State } from '@/store/useLineUp';

import { db, rows, rpc } from './client';
import { myUid, toLocal } from './ids';
import * as map from './map';

/** PostgREST puts `in` lists in the URL, so long lists go in batches. */
async function inChunks<T>(ids: string[], fetch: (chunk: string[]) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>) {
  const out: T[] = [];
  for (let i = 0; i < ids.length; i += 150) out.push(...rows(await fetch(ids.slice(i, i + 150))));
  return out;
}

const uniq = (xs: (string | null | undefined)[]) => [...new Set(xs.filter((x): x is string => !!x))];

/** How someone signed in: their verified number ('' if none) and email, if any. */
export type Who = { phone: string; email?: string };

/** What the signed-in person's session is, from their profile and the turf or referee record behind it. */
export async function loadSession(who: Who): Promise<Session> {
  const { phone, email } = who;
  const uid = myUid();
  const sb = db();
  const [profile, staff, ref] = await Promise.all([
    sb.from('profiles').select('id, role, name').eq('id', uid).maybeSingle(),
    sb.from('turf_staff').select('turf_id').eq('profile_id', uid).limit(1),
    sb.from('referees').select('id').eq('profile_id', uid).maybeSingle(),
  ]);
  const p = profile.data as { role: Session['role']; name: string } | null;
  if (!p) return { userId: '', role: 'player', phone, email, name: '' };
  if (p.role === 'owner') {
    const turfId = (staff.data?.[0] as { turf_id: string } | undefined)?.turf_id;
    return { userId: turfId ? `owner-${turfId}` : 'owner-pending', role: 'owner', phone, email, name: p.name, turfId };
  }
  if (p.role === 'referee') {
    return { userId: (ref.data as { id: string } | null)?.id ?? 'ref-pending', role: 'referee', phone, email, name: p.name };
  }
  return { userId: ME_ID, role: 'player', phone, email, name: p.name };
}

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
>;

/**
 * Everything this person can see, mapped into the app's shapes. Row level
 * security decides what comes back: a player gets their bookings and games,
 * an owner their turf's, a referee their assignments.
 */
export async function loadAll(session: Session): Promise<Loaded> {
  const uid = myUid()!;
  const sb = db();
  const tonight = nightKey();
  const since = shiftNight(tonight, -70);

  // Wave 1: everything that doesn't depend on anything else.
  const [
    turfs,
    slots,
    plans,
    refs,
    refTurfs,
    teams,
    squads,
    records,
    cups,
    entries,
    fixtures,
    standings,
    lobbies,
    bookings,
    ledger,
    links,
    chatMembers,
    memberships,
    payments,
    blocks,
    items,
    orders,
    kycRows,
    machineRows,
  ] = await Promise.all([
    sb.from('turfs').select('id, name, area, address, rooftop, formats, price_per_hour, rating, amenities, slot_hours, lat, lng').then(rows<map.TurfRow>),
    rpc<map.SlotRow[]>('turf_nights', { n: tonight }),
    sb.from('plans').select('id, turf_id, name, kind, price, games, blurb').eq('active', true).then(rows<map.PlanRow>),
    sb.from('referees').select('id, profile_id, name, fee, rating, ratings').then(rows<map.RefereeRow>),
    sb.from('referee_turfs').select('referee_id, turf_id').then(rows<{ referee_id: string; turf_id: string }>),
    sb.from('teams').select('id, name, short, area, captain_id, kit, level, open_spots, wants').then(rows<map.TeamRow>),
    sb.from('team_members').select('team_id, profile_id').then(rows<{ team_id: string; profile_id: string }>),
    sb.from('team_records').select('team_id, w, d, l').then(rows<{ team_id: string; w: number; d: number; l: number }>),
    sb.from('tournaments').select('id, name, turf_id, format, status, starts_on, ends_on, closes_on, entry_fee, prizes, organiser, max_teams').then(rows<map.TournamentRow>),
    sb.from('tournament_teams').select('tournament_id, team_id').then(rows<{ tournament_id: string; team_id: string }>),
    sb.from('fixtures').select('id, tournament_id, turf_id, home_id, away_id, kickoff, round, duration_min, referee_id, status, home_score, away_score').then(rows<map.FixtureRow>),
    sb.from('tournament_standings').select('tournament_id, team_id, p, w, d, l, gf, ga').then(rows<map.StandingRow>),
    sb.from('lobbies').select('*').eq('night', tonight).in('status', ['open', 'booked']).then(rows<map.LobbyRow>),
    sb.from('bookings').select('id, turf_id, night, hour, price, team_id, booked_by, label, referee_id, paid, cancelled_at').gte('night', since).is('cancelled_at', null).then(rows<map.BookingRow>),
    sb.from('wallet_ledger').select('id, amount, kind, title, method, payment_id, created_at').order('created_at', { ascending: false }).limit(300).then(rows<map.LedgerRow>),
    sb.from('connections').select('requester_id, addressee_id, status').then(rows<{ requester_id: string; addressee_id: string; status: string }>),
    sb.from('chat_members').select('chat_id, profile_id, last_read_at').then(rows<map.ChatMemberRow>),
    sb.from('memberships').select('id, turf_id, plan_id, profile_id, name, phone, joined_at, paid_until, games_this_month').then(rows<map.MembershipRow>),
    sb.from('payments').select('id, turf_id, profile_id, purpose, ref_id, amount, method, status, payer, description, created_at, paid_at').eq('status', 'paid').gte('created_at', new Date(Date.now() - 120 * 86400_000).toISOString()).then(rows<map.PaymentRow>),
    sb.from('blocks').select('blocked_id').then(rows<{ blocked_id: string }>),
    sb.from('turf_items').select('id, turf_id, kind, name, detail, price, stock, art, tone, sizes, machine, slot, machine_id').then(rows<map.ItemRow>),
    sb
      .from('shop_orders')
      .select('id, turf_id, profile_id, lines, total, status, code, created_at, machine_id, paid_with, payments(method, merchant_txn_id)')
      .gte('created_at', new Date(Date.now() - 14 * 86400_000).toISOString())
      .then(rows<map.OrderRow>),
    sb.from('owner_kyc').select('turf_id, legal_name, docs, payout_method, payout_account, payout_name, status, note, submitted_at, reviewed_at').then(rows<map.KycRow>),
    sb.from('vending_machines').select('id, turf_id, name, firmware, fault, last_seen_at').then(rows<map.MachineRow>),
  ]);

  const bookingIds = bookings.map((b) => b.id);
  const fixtureIds = fixtures.map((f) => f.id);
  const lobbyIds = lobbies.map((l) => l.id);
  const chatIds = uniq(chatMembers.map((m) => m.chat_id));

  // Wave 2: who's in what, the games behind bookings and fixtures, and chat history.
  const gameCols = 'id, booking_id, fixture_id, turf_id, run_by, referee_id, format, mode, side_a, side_b, teams, status, period, banked_ms, running_since, best_id, result, started_at, ended_at, submitted_at, confirmed_at';
  const [bookingPlayers, lobbyPlayers, byBooking, byFixture, mine, chats, messages, phones] = await Promise.all([
    inChunks(bookingIds, (c) => sb.from('booking_players').select('booking_id, profile_id, checked_in_at').in('booking_id', c)),
    inChunks(lobbyIds, (c) => sb.from('lobby_players').select('lobby_id, profile_id, invited, joined_at').in('lobby_id', c)) as Promise<map.LobbyPlayerRow[]>,
    inChunks(bookingIds, (c) => sb.from('games').select(gameCols).in('booking_id', c)) as Promise<map.GameRow[]>,
    inChunks(fixtureIds, (c) => sb.from('games').select(gameCols).in('fixture_id', c)) as Promise<map.GameRow[]>,
    sb.from('games').select(gameCols).or(`run_by.eq.${uid},side_a.cs.{${uid}},side_b.cs.{${uid}}`).order('started_at', { ascending: false }).limit(100).then(rows<map.GameRow>),
    inChunks(chatIds, (c) => sb.from('chats').select('id, kind, team_id').in('id', c)) as Promise<map.ChatRow[]>,
    inChunks(chatIds, (c) => sb.from('messages').select('id, chat_id, from_id, body, created_at').in('chat_id', c).order('created_at', { ascending: false }).limit(500)) as Promise<map.MessageRow[]>,
    session.role === 'owner' && session.turfId ? rpc<map.RefereeRow[]>('turf_referees', { t: session.turfId }) : Promise.resolve([] as map.RefereeRow[]),
  ]);
  const gameRows = [...new Map([...byBooking, ...byFixture, ...mine].map((g) => [g.id, g])).values()];
  const gameIds = gameRows.map((g) => g.id);

  // Wave 3: the timelines, and everyone mentioned anywhere above.
  const people = uniq([
    uid,
    ...squads.map((m) => m.profile_id),
    ...teams.map((t) => t.captain_id),
    ...lobbies.map((l) => l.host_id),
    ...lobbyPlayers.map((p) => p.profile_id),
    ...(bookingPlayers as map.BookingPlayerRow[]).map((p) => p.profile_id),
    ...gameRows.flatMap((g) => [...g.side_a, ...g.side_b]),
    ...chatMembers.map((m) => m.profile_id),
    ...links.flatMap((l) => [l.requester_id, l.addressee_id]),
  ]);
  const [events, profiles, stats] = await Promise.all([
    inChunks(gameIds, (c) => sb.from('game_events').select('id, game_id, type, side, player_id, assist_id, victim_id, in_id, detail, period, clock_ms').in('game_id', c)) as Promise<map.EventRow[]>,
    inChunks(people, (c) => sb.from('profiles').select('id, role, name, handle, area, position, foot, bio, availability, looking_for, kit, number, photo_url').in('id', c)) as Promise<map.ProfileRow[]>,
    inChunks(people, (c) => sb.from('player_stats').select('profile_id, matches, goals, assists, clean_sheets, motm, wins, draws, losses').in('profile_id', c)) as Promise<map.StatsRow[]>,
  ]);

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
  const bookingMap = Object.fromEntries(bookings.map((b) => [b.id, map.booking(b, bookingPlayers as map.BookingPlayerRow[], gamesOfBooking(b.id))]));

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
    lobbies: lobbies.filter((l) => l.status !== 'cancelled').map((l) => map.lobby(l, lobbyPlayers)),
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
  };
}
