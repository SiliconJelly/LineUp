/**
 * Matchmaking: open games (lobbies) and invites, connections between
 * players, chat, and asking to join a team. Every call runs as the caller;
 * the SQL functions (host_lobby, join_lobby, open_dm…) and RLS decide what's
 * allowed. Other people hear about changes through Supabase Realtime.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { z } from 'zod';
import { done, rpc } from '../../lib/http.js';
import { HttpError } from '../../middleware/error.js';
import type { hostBody } from './matchmaking.schema.js';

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
  if (player === uid) throw new HttpError(400, 'You can’t connect with yourself.');
  const r = await db.from('connections').insert({ requester_id: uid, addressee_id: player });
  // Asking twice is fine: the request is already there.
  if (r.error?.code === '23505') return;
  done(r);
}

/** Accepts a request someone sent the caller. */
export async function accept(db: SupabaseClient, uid: string, player: string) {
  const r = await db.from('connections').update({ status: 'accepted' }).match({ requester_id: player, addressee_id: uid }).select('requester_id');
  done(r);
  if (!r.data?.length) throw new HttpError(404, 'That request isn’t there any more.');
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
