/**
 * Games: the referee's console uploading a game as it's played, results
 * (submit, best player, captains' sign-off), referees for cup fixtures, and
 * entering a team in a cup. Every call runs as the caller: RLS (can_edit_game)
 * and the SQL functions decide who may change what. Score totals and stats
 * are kept by database triggers, never computed here.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { z } from 'zod';
import { dbError, done, rows, rpc } from '../../lib/http.js';
import { HttpError } from '../../middleware/error.js';
import { EVENT_COLS, GAME_COLS } from '../world/world.service.js';
import type { syncBody } from './games.schema.js';

/** One game with its timeline, for when Realtime says it changed. */
export async function get(db: SupabaseClient, game: string) {
  const [g, events] = await Promise.all([
    db.from('games').select(GAME_COLS).eq('id', game).maybeSingle(),
    db.from('game_events').select(EVENT_COLS).eq('game_id', game).then(rows<Record<string, unknown>>),
  ]);
  if (g.error) throw dbError(g.error);
  if (!g.data) throw new HttpError(404, 'That game isn’t there.');
  return { game: g.data, events };
}

/**
 * Applies one upload from the console, in order: make the game (first time
 * only), update it, then add and remove events. A retried upload is harmless:
 * ids are made on the phone, so a repeat is a duplicate and is skipped.
 */
export async function sync(db: SupabaseClient, uid: string, s: z.infer<typeof syncBody>) {
  let add = s.add;
  let remove = s.remove;
  let made = false;

  if (s.first) {
    if (!s.create) throw new HttpError(400, 'The first upload needs the whole game.');
    // A new game can't arrive with a best player or an end time (the insert
    // column grants leave them out), so those two go in with the update below.
    const { best_id, ended_at, ...start } = s.fields;
    const r = await db.from('games').insert({ id: s.game, ...s.create, run_by: uid, ...start });
    if (r.error && r.error.code !== '23505') throw dbError(r.error);
    made = !r.error && !best_id && !ended_at;
    if (r.error) {
      // Already there from an earlier launch: line the server's timeline up with the phone's.
      const have = rows(await db.from('game_events').select('id').eq('game_id', s.game)).map((e) => (e as { id: string }).id);
      const keep = new Set(add.map((e) => e.id));
      const had = new Set(have);
      add = add.filter((e) => !had.has(e.id));
      remove = [...remove, ...have.filter((x) => !keep.has(x))];
    }
  }

  // Just made with all of these fields: nothing to update.
  if (s.update && !made) {
    const r = await db.from('games').update(s.fields).eq('id', s.game).select('id');
    done(r);
    if (!r.data?.length) throw new HttpError(403, 'You can’t change this game.');
  }

  if (add.length) {
    // ON CONFLICT DO NOTHING: an event already uploaded (a retry) is skipped, the rest still go in.
    done(await db.from('game_events').upsert(add.map((e) => ({ ...e, game_id: s.game })), { onConflict: 'id', ignoreDuplicates: true }));
  }
  if (remove.length) done(await db.from('game_events').delete().eq('game_id', s.game).in('id', remove));
}

export async function submit(db: SupabaseClient, game: string) {
  await rpc(db, 'submit_result', { g: game });
}

export async function pickBest(db: SupabaseClient, game: string, player: string) {
  await rpc(db, 'pick_best', { g: game, p: player });
}

/** A captain confirms or disputes the result: → confirmed | disputed | waiting for the other captain. */
export async function confirm(db: SupabaseClient, game: string, verdict: string, note?: string) {
  return { status: await rpc<string>(db, 'confirm_result', { g: game, verdict, note: note ?? null }) };
}

export async function assignFixtureReferee(db: SupabaseClient, fixture: string, referee: string) {
  await rpc(db, 'assign_fixture_referee', { f: fixture, r: referee });
}

/** A captain enters their team; the place is held while they pay the entry fee. */
export async function registerTeam(db: SupabaseClient, tournament: string, team: string) {
  await rpc(db, 'register_team', { tr: tournament, team });
}
