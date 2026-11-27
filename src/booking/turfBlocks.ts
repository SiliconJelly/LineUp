/**
 * The owner's own walk-ins and blocks, kept on the phone and, with a backend,
 * in turf_blocks. Changes show at once and are put back if the server says no
 * (a clash, or a walk-in that isn't one of the turf's slot lengths).
 */
import type { RealtimeChannel } from '@supabase/supabase-js';
import { useEffect } from 'react';

import { backendEnabled, db, problem, rows } from '@/backend/client';
import { useSync } from '@/backend/sync';
import type { TurfBlock } from '@/data/types';
import { useLineUp } from '@/store/useLineUp';

import { loadBook } from './actions';
import { useBook } from './useBook';

type BlockRow = { id: string; turf_id: string; starts_at: string; ends_at: string; title: string; source: TurfBlock['source']; kind: TurfBlock['kind'] | null; price: number | null };

const iso = (t: number) => new Date(t).toISOString();
const toast = (m: string) => useLineUp.getState().showToast(m);

/** Puts the server's blocks for the turf in the store. */
export async function pullBlocks(turfId: string) {
  const list = await db()
    .from('turf_blocks')
    .select('id, turf_id, starts_at, ends_at, title, source, kind, price')
    .eq('turf_id', turfId)
    .gte('ends_at', iso(Date.now() - 7 * 24 * 3600_000))
    .then(rows<BlockRow>);
  useBook.setState((s) => ({
    blocks: [
      ...s.blocks.filter((b) => b.turfId !== turfId),
      ...list.map((b) => ({ id: b.id, turfId: b.turf_id, startsAt: Date.parse(b.starts_at), endsAt: Date.parse(b.ends_at), title: b.title, source: b.source, kind: b.kind ?? 'block', price: b.price ?? undefined })),
    ],
  }));
}

export async function addTurfBlock(b: Omit<TurfBlock, 'id' | 'source'>): Promise<string | null> {
  const id = useBook.getState().addBlock(b);
  if (!backendEnabled) return id;
  const { data, error } = await db()
    .from('turf_blocks')
    .insert({ turf_id: b.turfId, starts_at: iso(b.startsAt), ends_at: iso(b.endsAt), title: b.title, kind: b.kind ?? 'block' })
    .select('id, price')
    .single<{ id: string; price: number | null }>();
  if (error || !data) {
    useBook.getState().removeBlock(id);
    toast(problem(error));
    return null;
  }
  useBook.setState((s) => ({ blocks: s.blocks.map((x) => (x.id === id ? { ...x, id: data.id, price: data.price ?? x.price } : x)) }));
  return data.id;
}

export async function changeTurfBlock(id: string, patch: Partial<Pick<TurfBlock, 'startsAt' | 'endsAt' | 'title' | 'kind' | 'price'>>) {
  const before = useBook.getState().blocks.find((b) => b.id === id);
  if (!before || before.source !== 'owner') return;
  useBook.getState().updateBlock(id, patch);
  if (!backendEnabled) return;
  const row: Record<string, unknown> = {};
  if (patch.startsAt != null) row.starts_at = iso(patch.startsAt);
  if (patch.endsAt != null) row.ends_at = iso(patch.endsAt);
  if (patch.title != null) row.title = patch.title;
  if (patch.kind != null) row.kind = patch.kind;
  const { data, error } = await db().from('turf_blocks').update(row).eq('id', id).select('price').single<{ price: number | null }>();
  if (error) {
    useBook.getState().updateBlock(id, before);
    toast(problem(error));
    return;
  }
  if (data?.price != null) useBook.getState().updateBlock(id, { price: data.price });
}

export async function deleteTurfBlock(id: string) {
  const before = useBook.getState().blocks.find((b) => b.id === id);
  if (!before || before.source !== 'owner') return;
  useBook.getState().removeBlock(id);
  if (!backendEnabled) return;
  const { error } = await db().from('turf_blocks').delete().eq('id', id);
  if (error) {
    useBook.setState((s) => ({ blocks: [...s.blocks, before] }));
    toast(problem(error));
  }
}

/**
 * Keeps the turf's schedule current while the owner has it open: bookings,
 * players paying, open games and blocks, as they change. Without a backend
 * the on-phone engine already updates the stores.
 */
export function useTurfLive(turfId: string | undefined) {
  useEffect(() => {
    if (!backendEnabled || !turfId) return;
    let gone = false;
    let soon: ReturnType<typeof setTimeout> | null = null;
    const pull = () => {
      if (gone) return;
      void Promise.all([pullBlocks(turfId), loadBook()]).catch((e) => useSync.setState({ error: `Couldn’t load the schedule. ${problem(e)}` }));
    };
    const kick = () => {
      if (soon) clearTimeout(soon);
      soon = setTimeout(pull, 600);
    };
    pull();
    const on = (table: string, filter?: string) => ({ event: '*' as const, schema: 'public', table, ...(filter ? { filter } : {}) });
    const channel: RealtimeChannel = db()
      .channel(`turf-schedule-${turfId}`)
      .on('postgres_changes', on('bookings', `turf_id=eq.${turfId}`), kick)
      .on('postgres_changes', on('lobbies', `turf_id=eq.${turfId}`), kick)
      // Players have no turf column, and deletes can't be filtered: row level security keeps these to the owner's turfs.
      .on('postgres_changes', on('booking_players'), kick)
      .on('postgres_changes', on('turf_blocks'), kick)
      .subscribe();
    // In case an event is missed while the phone sleeps.
    const poll = setInterval(pull, 60_000);
    return () => {
      gone = true;
      if (soon) clearTimeout(soon);
      clearInterval(poll);
      void db().removeChannel(channel);
    };
  }, [turfId]);
}
