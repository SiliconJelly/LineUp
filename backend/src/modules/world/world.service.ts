/**
 * The read model: everything one signed-in person can see, in one call.
 *
 * The app used to run these ~35 queries itself, straight against Supabase.
 * They run here now, still as the caller (row level security decides what
 * comes back: a player gets their bookings and games, an owner their turf's,
 * a referee their assignments), and go back to the phone as one response.
 * The rows are returned as the database has them; the app maps them into its
 * own shapes (apps/mobile/src/backend/map.ts).
 *
 * Sections are grouped by the module that owns the tables (backend/MODULES.md).
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { rows, rpc } from '../../lib/http.js';

type Row = Record<string, unknown>;

/** PostgREST puts `in` lists in the URL, so long lists go in batches. */
async function inChunks<T>(ids: string[], fetch: (chunk: string[]) => PromiseLike<{ data: T[] | null; error: never | null }>): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < ids.length; i += 150) out.push(...rows(await fetch(ids.slice(i, i + 150))));
  return out;
}

const uniq = (xs: unknown[]) => [...new Set(xs.filter((x): x is string => typeof x === 'string' && !!x))];

/** A night some days before another (YYYY-MM-DD). */
export function shiftNight(key: string, days: number): string {
  const [y, m, d] = key.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return t.toISOString().slice(0, 10);
}

const daysAgo = (n: number) => new Date(Date.now() - n * 86400_000).toISOString();

export const GAME_COLS =
  'id, booking_id, fixture_id, turf_id, run_by, referee_id, format, mode, side_a, side_b, teams, status, period, banked_ms, running_since, best_id, result, started_at, ended_at, submitted_at, confirmed_at';
export const EVENT_COLS = 'id, game_id, type, side, player_id, assist_id, victim_id, in_id, detail, period, clock_ms';
const SHARE_COLS = 'id, booking_id, profile_id, guest_name, request_id, amount, payment_id, status, pay_until, paid_at, rebate, refund_reason, created_at, late_join, pending_sub_points';
const PROFILE_COLS ='id, role, name, handle, area, position, foot, bio, availability, looking_for, kit, number, photo_url, reliability';

/** Who the caller is: their profile, the turf they run, or the referee record linked to them. */
export async function session(db: SupabaseClient, uid: string) {
  const [profile, staff, ref] = await Promise.all([
    db.from('profiles').select('id, role, name').eq('id', uid).maybeSingle(),
    db.from('turf_staff').select('turf_id').eq('profile_id', uid).limit(1),
    db.from('referees').select('id').eq('profile_id', uid).maybeSingle(),
  ]);
  for (const r of [profile, staff, ref]) if (r.error) rows(r as never);
  const p = profile.data as { role: string; name: string } | null;
  return {
    profile: p ? { role: p.role, name: p.name } : null,
    turfId: (staff.data?.[0] as { turf_id: string } | undefined)?.turf_id ?? null,
    refereeId: (ref.data as { id: string } | null)?.id ?? null,
  };
}

export type WorldInput = { night: string; turf?: string };

export async function world(db: SupabaseClient, uid: string, { night, turf }: WorldInput) {
  const since = shiftNight(night, -70);
  // The turfs the caller runs. Payments and orders are asked for by "mine or my
  // turfs'" so the database reaches them by index; RLS alone would check every
  // row in the window (npm run bench:db).
  const myTurfs = db
    .from('turf_staff')
    .select('turf_id')
    .eq('profile_id', uid)
    .then(rows<{ turf_id: string }>)
    .then((r) => r.map((s) => s.turf_id));
  const mineOrMyTurfs = (ids: string[]) => (ids.length ? `profile_id.eq.${uid},turf_id.in.(${ids.map((t) => `"${t}"`).join(',')})` : `profile_id.eq.${uid}`);

  // Wave 1: everything that doesn't depend on anything else.
  const [
    turfs,
    slots,
    plans,
    referees,
    refereeTurfs,
    teams,
    teamMembers,
    teamRecords,
    tournaments,
    tournamentTeams,
    fixtures,
    standings,
    lobbies,
    bookings,
    bookingPlayers,
    ledger,
    connections,
    chatMembers,
    memberships,
    payments,
    blocks,
    items,
    orders,
    kyc,
    machines,
  ] = await Promise.all([
    /* turfs */
    db.from('turfs').select('id, name, area, address, rooftop, formats, price_per_hour, rating, amenities, slot_hours, lat, lng, photo_url, demoted_until').then(rows<Row>),
    rpc<Row[]>(db, 'turf_nights', { n: night }),
    db.from('plans').select('id, turf_id, name, kind, price, games, blurb').eq('active', true).then(rows<Row>),
    db.from('referees').select('id, profile_id, name, fee, rating, ratings').then(rows<Row>),
    db.from('referee_turfs').select('referee_id, turf_id').then(rows<Row>),
    /* identity: teams */
    db.from('teams').select('id, name, short, area, captain_id, kit, level, open_spots, wants').then(rows<Row>),
    db.from('team_members').select('team_id, profile_id').then(rows<{ team_id: string; profile_id: string }>),
    db.from('team_records').select('team_id, w, d, l').then(rows<Row>),
    /* games: cups */
    db.from('tournaments').select('id, name, turf_id, format, status, starts_on, ends_on, closes_on, entry_fee, prizes, organiser, max_teams').then(rows<Row>),
    db.from('tournament_teams').select('tournament_id, team_id').then(rows<Row>),
    db.from('fixtures').select('id, tournament_id, turf_id, home_id, away_id, kickoff, round, duration_min, referee_id, status, home_score, away_score').then(rows<{ id: string } & Row>),
    db.from('tournament_standings').select('tournament_id, team_id, p, w, d, l, gf, ga').then(rows<Row>),
    /* matchmaking */
    db.from('lobbies').select('*').eq('night', night).in('status', ['open', 'booked']).then(rows<{ id: string; host_id: string } & Row>),
    /* turfs: bookings, and who's on each (SQL functions that reach them by index; migration 010) */
    rpc<({ id: string } & Row)[]>(db, 'visible_bookings', { since }),
    rpc<({ profile_id: string } & Row)[]>(db, 'visible_booking_players', { since }),
    /* wallet */
    db.from('wallet_ledger').select('id, amount, kind, title, method, payment_id, created_at').order('created_at', { ascending: false }).limit(300).then(rows<Row>),
    /* matchmaking: people and chat */
    db.from('connections').select('requester_id, addressee_id, status').then(rows<{ requester_id: string; addressee_id: string; status: string }>),
    db.from('chat_members').select('chat_id, profile_id, last_read_at').then(rows<{ chat_id: string; profile_id: string } & Row>),
    /* turfs: members */
    db.from('memberships').select('id, turf_id, plan_id, profile_id, name, phone, joined_at, paid_until, games_this_month').then(rows<Row>),
    /* payments */
    myTurfs.then((ids) =>
      db
        .from('payments')
        .select('id, turf_id, profile_id, purpose, ref_id, amount, method, status, payer, description, created_at, paid_at')
        .or(mineOrMyTurfs(ids))
        .eq('status', 'paid')
        .gte('created_at', daysAgo(120))
        .then(rows<Row>),
    ),
    /* identity: safety */
    db.from('blocks').select('blocked_id').then(rows<Row>),
    /* shop + vending */
    db.from('turf_items').select('id, turf_id, kind, name, detail, price, stock, art, tone, sizes, machine, slot, machine_id').then(rows<Row>),
    myTurfs.then((ids) =>
      db
        .from('shop_orders')
        .select('id, turf_id, profile_id, lines, total, status, code, created_at, machine_id, paid_with, payments(method, merchant_txn_id)')
        .or(mineOrMyTurfs(ids))
        .gte('created_at', daysAgo(14))
        .then(rows<Row>),
    ),
    /* identity: owner verification */
    db.from('owner_kyc').select('turf_id, legal_name, docs, payout_method, payout_account, payout_name, status, note, submitted_at, reviewed_at').then(rows<Row>),
    db.from('vending_machines').select('id, turf_id, name, firmware, fault, last_seen_at').then(rows<Row>),
  ]);

  // Shared slots (migration 012): open listings over the next two weeks plus
  // any the caller has a seat or an ask in (full or released too), each with
  // the slot's public state; the caller's asks and the asks to slots they
  // booked; their refunds; and, for an owner, what LineUp owes their turf.
  const [openSlots, seatRequests, refunds, payouts, autoJoins] = await Promise.all([
    rpc<({ id: string; host_id: string } & Row)[]>(db, 'slot_listings', { since: night, until: shiftNight(night, 14) }),
    db
      .from('seat_requests')
      .select('id, lobby_id, booking_id, profile_id, kind, status, note, party, expires_at, decided_at, created_at')
      .gte('created_at', daysAgo(14))
      .order('created_at', { ascending: false })
      .limit(300)
      .then(rows<{ profile_id: string } & Row>),
    db
      .from('refunds')
      .select('id, payment_id, share_id, amount, reason, via, status, created_at, done_at')
      .eq('profile_id', uid)
      .gte('created_at', daysAgo(60))
      .then(rows<Row>),
    myTurfs.then((ids) =>
      ids.length
        ? db
            .from('payouts')
            .select('id, turf_id, booking_id, amount, due_on, status, method, reference, sent_at, created_at')
            .in('turf_id', ids)
            .order('due_on', { ascending: false })
            .limit(200)
            .then(rows<Row>)
        : ([] as Row[]),
    ),
    // The caller's searches still waiting for a game (migration 020). A fired one is its ask.
    db.from('auto_joins').select('id, party, night, format, radius_km, status, created_at').eq('profile_id', uid).eq('status', 'waiting').then(rows<Row>),
  ]);

  const bookingIds = bookings.map((b) => b.id);
  const sharedBookingIds = bookings.filter((b) => b.mode === 'shared').map((b) => b.id);
  const fixtureIds = fixtures.map((f) => f.id);
  const lobbyIds = uniq([...lobbies.map((l) => l.id), ...openSlots.map((l) => l.id)]);
  const chatIds = uniq(chatMembers.map((m) => m.chat_id));

  // Wave 2: who's in the open games, the games behind bookings and fixtures, chat history, and the seats in shared slots.
  type GameRow = { id: string; side_a: string[]; side_b: string[] } & Row;
  type ShareRow = { id: string; profile_id: string | null } & Row;
  const [lobbyPlayers, byBooking, byFixture, mine, chats, messages, turfReferees, slotShares, myShares] = await Promise.all([
    inChunks<{ profile_id: string } & Row>(lobbyIds, (c) => db.from('lobby_players').select('lobby_id, profile_id, invited, joined_at').in('lobby_id', c) as never),
    inChunks<GameRow>(bookingIds, (c) => db.from('games').select(GAME_COLS).in('booking_id', c) as never),
    inChunks<GameRow>(fixtureIds, (c) => db.from('games').select(GAME_COLS).in('fixture_id', c) as never),
    db
      .from('games')
      .select(GAME_COLS)
      .or(`run_by.eq.${uid},side_a.cs.{${uid}},side_b.cs.{${uid}}`)
      .order('started_at', { ascending: false })
      .limit(100)
      .then(rows<GameRow>),
    inChunks<Row>(chatIds, (c) => db.from('chats').select('id, kind, team_id').in('id', c) as never),
    inChunks<Row>(chatIds, (c) => db.from('messages').select('id, chat_id, from_id, body, created_at').in('chat_id', c).order('created_at', { ascending: false }).limit(500) as never),
    // An owner also sees the phone numbers of their own referees.
    turf ? rpc<Row[]>(db, 'turf_referees', { t: turf }) : Promise.resolve([] as Row[]),
    inChunks<ShareRow>(sharedBookingIds, (c) => db.from('booking_shares').select(SHARE_COLS).in('booking_id', c) as never),
    // Seats the caller is paying for in slots they can't see yet (approved, not paid).
    db.from('booking_shares').select(SHARE_COLS).eq('profile_id', uid).gte('created_at', daysAgo(30)).then(rows<ShareRow>),
  ]);
  const shares = [...new Map([...slotShares, ...myShares].map((s) => [s.id, s])).values()];
  const games = [...new Map([...byBooking, ...byFixture, ...mine].map((g) => [g.id, g])).values()];
  const gameIds = games.map((g) => g.id);

  // Wave 3: the timelines, and everyone mentioned anywhere above.
  const people = uniq([
    uid,
    ...teamMembers.map((m) => m.profile_id),
    ...teams.map((t) => t.captain_id),
    ...lobbies.map((l) => l.host_id),
    ...openSlots.map((l) => l.host_id),
    ...seatRequests.map((r) => r.profile_id),
    ...shares.map((s) => s.profile_id),
    ...lobbyPlayers.map((p) => p.profile_id),
    ...bookingPlayers.map((p) => p.profile_id),
    ...games.flatMap((g) => [...(g.side_a ?? []), ...(g.side_b ?? [])]),
    ...chatMembers.map((m) => m.profile_id),
    ...connections.flatMap((l) => [l.requester_id, l.addressee_id]),
  ]);
  const [events, profiles, stats] = await Promise.all([
    inChunks<Row>(gameIds, (c) => db.from('game_events').select(EVENT_COLS).in('game_id', c) as never),
    inChunks<Row>(people, (c) => db.from('profiles').select(PROFILE_COLS).in('id', c) as never),
    inChunks<Row>(people, (c) => db.from('player_stats').select('profile_id, matches, goals, assists, clean_sheets, motm, wins, draws, losses').in('profile_id', c) as never),
  ]);

  return {
    night,
    turfs,
    slots,
    plans,
    referees,
    refereeTurfs,
    turfReferees,
    teams,
    teamMembers,
    teamRecords,
    tournaments,
    tournamentTeams,
    fixtures,
    standings,
    lobbies,
    lobbyPlayers,
    bookings,
    bookingPlayers,
    ledger,
    connections,
    chatMembers,
    chats,
    messages,
    memberships,
    payments,
    blocks,
    items,
    orders,
    kyc,
    machines,
    games,
    events,
    profiles,
    stats,
    openSlots,
    shares,
    seatRequests,
    refunds,
    payouts,
    autoJoins,
  };
}

export type World = Awaited<ReturnType<typeof world>>;
