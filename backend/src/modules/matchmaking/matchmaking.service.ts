/**
 * Matchmaking: open games (lobbies) and invites, connections between
 * players, chat, and asking to join a team. Every call runs as the caller;
 * the SQL functions (host_lobby, join_lobby, open_dm…) and RLS decide what's
 * allowed. Other people hear about changes through Supabase Realtime.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { z } from 'zod';
import { done, rpc } from '../../lib/http.js';
import { onSeatsAsked } from '../../lib/push-events.js';
import { asServer } from '../../lib/supabase.js';
import { HttpError } from '../../middleware/error.js';
import type { holdBody, hostBody } from './matchmaking.schema.js';

/* ---------- Open games ---------- */

export async function host(db: SupabaseClient, l: z.infer<typeof hostBody>) {
  const id = await rpc<string>(db, 'host_lobby', {
    t: l.turf,
    n: l.night,
    h: l.hour,
    format: l.format,
    size: l.size,
    needed: l.needed,
    level: l.level,
    note: l.note,
    wants: l.wants,
  });
  return { id };
}

/** Joins an open game; the last player in books the slot ("booked"). */
export async function join(db: SupabaseClient, lobby: string) {
  return { status: await rpc<string>(db, 'join_lobby', { l: lobby }) };
}

export async function leave(db: SupabaseClient, lobby: string) {
  await rpc(db, 'leave_lobby', { l: lobby });
}

export async function cancel(db: SupabaseClient, lobby: string) {
  await rpc(db, 'cancel_lobby', { l: lobby });
}

export async function invite(db: SupabaseClient, lobby: string, player: string) {
  await rpc(db, 'invite_to_lobby', { l: lobby, p: player });
}

/* ---------- People ---------- */

export async function connect(db: SupabaseClient, uid: string, player: string) {
  if (player === uid) throw new HttpError(400, "You can't connect with yourself.");
  const r = await db.from('connections').insert({ requester_id: uid, addressee_id: player });
  // Asking twice is fine: the request is already there.
  if (r.error?.code === '23505') return;
  done(r);
}

/** Accepts a request someone sent the caller. */
export async function accept(db: SupabaseClient, uid: string, player: string) {
  const r = await db.from('connections').update({ status: 'accepted' }).match({ requester_id: player, addressee_id: uid }).select('requester_id');
  done(r);
  if (!r.data?.length) throw new HttpError(404, "That request isn't there any more.");
}

export async function requestTeam(db: SupabaseClient, uid: string, team: string) {
  const r = await db.from('team_requests').insert({ team_id: team, profile_id: uid });
  if (r.error?.code === '23505') return;
  done(r);
}

/* ---------- Chat ---------- */

/** The caller's one-to-one chat with someone, made if it isn't there yet. */
export async function openDm(db: SupabaseClient, player: string) {
  return { id: await rpc<string>(db, 'open_dm', { other: player }) };
}

export async function send(db: SupabaseClient, uid: string, chat: string, body: string) {
  const r = await db.from('messages').insert({ chat_id: chat, from_id: uid, body }).select('id, created_at').single();
  done(r);
  return r.data as { id: string; created_at: string };
}

export async function markRead(db: SupabaseClient, uid: string, chat: string) {
  done(await db.from('chat_members').update({ last_read_at: new Date().toISOString() }).match({ chat_id: chat, profile_id: uid }));
}

/* ---------- Shared slots ---------- */
// Holding a slot by paying a share, asking and approving, and the seat moves.
// Every rule (who may, how much, until when) is in the SQL functions of
// migration 012; these only pass the caller's request on.

type HoldRow = { booking_id: string; lobby_id: string; share_id: string; amount: number };

/** Holds a slot for the caller. They then pay `share` (purpose 'share') within 15 minutes. */
export async function holdSlot(db: SupabaseClient, h: z.infer<typeof holdBody>) {
  const rows = await rpc<HoldRow[]>(db, 'hold_slot', {
    t: h.turf,
    n: h.night,
    h: h.hour,
    format: h.format ?? null,
    level: h.level,
    wants: h.wants,
    note: h.note,
  });
  const r = rows[0];
  return { booking: r.booking_id, lobby: r.lobby_id, share: r.share_id, amount: r.amount };
}

export async function setMaxPlayers(db: SupabaseClient, booking: string, players: number) {
  await rpc(db, 'set_max_players', { b: booking, n: players });
}

export async function leaveSlot(db: SupabaseClient, booking: string) {
  await rpc(db, 'leave_slot', { b: booking });
}

export async function giveUpSeat(db: SupabaseClient, booking: string) {
  await rpc(db, 'give_up_seat', { b: booking });
}

/** An extra seat in the caller's name for a friend who isn't on LineUp. Pay `share` next. */
export async function payForFriend(db: SupabaseClient, booking: string, guestName: string) {
  return { share: await rpc<string>(db, 'pay_for_friend', { b: booking, guest: guestName }) };
}

/** The booker, 15+ minutes after kick-off: a half-price seat for the player to pay. Null when it can't reach them. */
export async function openLateSeat(db: SupabaseClient, booking: string, player: string) {
  return { share: await rpc<string | null>(db, 'open_late_seat', { b: booking, p: player }) };
}

/** The booker cancels before it's confirmed: every share goes back the way it was paid. */
export async function cancelSlot(db: SupabaseClient, booking: string) {
  await rpc(db, 'cancel_booking', { b: booking });
}

export async function requestSeat(db: SupabaseClient, lobby: string, note: string) {
  return { id: await rpc<string>(db, 'request_seat', { l: lobby, note }) };
}

/** A pre-approved invite: the player only has to pay. Null when it can't reach them. */
export async function inviteToSlot(db: SupabaseClient, lobby: string, player: string) {
  return { id: await rpc<string | null>(db, 'invite_to_slot', { l: lobby, p: player }) };
}

/** The booker's yes (the new seat to pay for) or no (null). */
export async function answerSeatRequest(db: SupabaseClient, request: string, approve: boolean) {
  return { share: await rpc<string | null>(db, 'answer_seat_request', { r: request, approve }) };
}

export async function withdrawSeatRequest(db: SupabaseClient, request: string) {
  await rpc(db, 'withdraw_seat_request', { r: request });
}

/** Saves the search; a game that fits now is asked straight away, the rest on each tick. */
export async function saveAutoJoin(db: SupabaseClient, a: { night: string; lat: number; lng: number; radiusKm: number; format: string | null; party: string[] }) {
  return { id: await rpc<string>(db, 'save_auto_join', { n: a.night, lat: a.lat, lng: a.lng, km: a.radiusKm, f: a.format, party: a.party }) };
}

/** Runs the saved-search matcher now (as the server; players can't) and pushes each ask it makes. */
export function matchSearches(): void {
  const admin = asServer();
  if (!admin) return;
  void admin.rpc('fire_auto_joins').then(({ data, error }) => {
    // A failure here only delays the asks to the next tick.
    if (!error) onSeatsAsked(data as string[]);
  });
}

export async function cancelAutoJoin(db: SupabaseClient, id: string) {
  await rpc(db, 'cancel_auto_join', { id });
}
