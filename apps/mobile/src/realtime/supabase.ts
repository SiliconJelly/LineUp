import type { RealtimeChannel } from '@supabase/supabase-js';

import { db, problem } from '@/backend/client';
import { myUid, toLocal } from '@/backend/ids';
import * as map from '@/backend/map';
import { checkIn, fetchGame, inviteToLobby, markArrived, phoneId, pushGame, refreshSoon, sendMessage, turfNights } from '@/backend/sync';
import { nightKey } from '@/data/game';
import { ME_ID } from '@/data/seed';
import { currentUserId, useLineUp } from '@/store/useLineUp';

import type { Listener, RealtimeClient, RealtimeEvent } from './client';

/**
 * Live updates from Supabase. Database changes (filtered by row level
 * security, so you only hear about what you can see) become the same events
 * the demo sends.
 *
 * The subscription is the one thing the app still opens on Supabase itself:
 * it only carries signals ("this game changed"). Fetching what changed, and
 * everything the app publishes, goes through the backend API like every
 * other read and write (src/backend/sync.ts).
 */
export class SupabaseRealtime implements RealtimeClient {
  private listeners = new Set<Listener>();
  private channel: RealtimeChannel | null = null;
  private poll: ReturnType<typeof setInterval> | null = null;
  private fetching = new Map<string, ReturnType<typeof setTimeout>>();

  connect() {
    if (this.channel || !myUid()) return;
    const sb = db();
    this.channel = sb
      .channel('lineup-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'games' }, (p) => this.game((p.new as { id?: string })?.id))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'game_confirmations' }, (p) => this.game((p.new as { game_id?: string })?.game_id))
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, (p) => this.message(p.new as map.MessageRow))
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'lobbies' }, (p) => this.lobby(p.new as map.LobbyRow))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'lobby_players' }, (p) => this.lobbyPlayer(p.new as map.LobbyPlayerRow))
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'connections' }, (p) => this.connection(p.new as { requester_id: string; addressee_id: string; status: string }))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'bookings' }, () => refreshSoon())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'booking_players' }, () => refreshSoon())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'lobbies' }, (p) => (p.eventType === 'UPDATE' ? refreshSoon() : undefined))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'fixtures' }, () => refreshSoon())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'payments' }, () => refreshSoon())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'team_requests' }, () => refreshSoon())
      // Stock on the shelf, orders at the desk, and an owner's verification coming back.
      .on('postgres_changes', { event: '*', schema: 'public', table: 'turf_items' }, () => refreshSoon())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'shop_orders' }, () => refreshSoon())
      // A machine coming online, going quiet or reporting a fault.
      .on('postgres_changes', { event: '*', schema: 'public', table: 'vending_machines' }, () => refreshSoon())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'owner_kyc' }, () => refreshSoon())
      // Shared slots: shares paid, asks answered, refunds and payouts moving on.
      .on('postgres_changes', { event: '*', schema: 'public', table: 'booking_shares' }, () => refreshSoon())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'seat_requests' }, () => refreshSoon())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'refunds' }, () => refreshSoon())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'payouts' }, () => refreshSoon())
      .subscribe();
    // Other people's bookings are private, so free and taken slots come from a public summary.
    this.poll = setInterval(() => void this.slots(), 60_000);
  }

  disconnect() {
    if (this.channel) void db().removeChannel(this.channel);
    this.channel = null;
    if (this.poll) clearInterval(this.poll);
    this.poll = null;
  }

  subscribe(listener: Listener) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(e: RealtimeEvent) {
    for (const l of this.listeners) l(e);
  }

  publish(e: RealtimeEvent) {
    const fail = (err: unknown) => useLineUp.getState().showToast(problem(err));
    switch (e.kind) {
      case 'game.update':
        void pushGame(e.game);
        break;
      case 'chat.message':
        sendMessage(e.chatId, e.text).catch(fail);
        break;
      case 'lobby.invite':
        inviteToLobby(e.lobbyId, e.playerId).catch(fail);
        break;
      case 'booking.checkin': {
        const here = useLineUp.getState().here;
        if (e.playerId !== ME_ID) markArrived(e.bookingId, e.playerId).catch(fail);
        else if (here) checkIn(e.bookingId, here.coords.lat, here.coords.lng).catch(fail);
        break;
      }
      default:
        // Cup ticks and seeded match events only exist in the demo.
        break;
    }
  }

  /** One game changed: fetch it with its timeline. Bursts of events become one fetch. */
  private game(id: string | undefined) {
    if (!id) return;
    clearTimeout(this.fetching.get(id));
    this.fetching.set(
      id,
      setTimeout(async () => {
        this.fetching.delete(id);
        const got = await fetchGame(id).catch(() => null);
        if (!got) return;
        const s = useLineUp.getState();
        const uid = myUid();
        const row = got.game;
        const game = map.game(row, got.events, (runBy, refId) => (runBy === uid ? currentUserId(s) : (refId ?? toLocal(runBy) ?? '')));
        const was = s.games[id]?.result;
        s.receiveGame({ ...game, bookingId: game.bookingId && phoneId(game.bookingId) });
        if (row.result === 'confirmed' && was === 'submitted') this.emit({ kind: 'game.confirmed', gameId: id });
      }, 250),
    );
  }

  private message(m: map.MessageRow) {
    if (!m || m.from_id === myUid()) return;
    const chatId = phoneId(m.chat_id);
    if (!useLineUp.getState().chats[chatId]) {
      refreshSoon(0);
      return;
    }
    this.emit({ kind: 'chat.message', chatId, fromId: toLocal(m.from_id) ?? '', text: m.body });
  }

  private lobby(l: map.LobbyRow) {
    if (!l || l.host_id === myUid() || l.night !== nightKey()) return;
    this.emit({ kind: 'lobby.opened', lobby: map.lobby(l, [{ lobby_id: l.id, profile_id: l.host_id, invited: false, joined_at: new Date().toISOString() }]) });
  }

  private lobbyPlayer(p: map.LobbyPlayerRow) {
    if (!p) return;
    const lobbyId = phoneId(p.lobby_id);
    if (p.joined_at && p.profile_id !== myUid()) this.emit({ kind: 'lobby.joined', lobbyId, playerId: toLocal(p.profile_id)! });
    else if (p.invited && p.profile_id === myUid()) refreshSoon(0);
  }

  private connection(c: { requester_id: string; addressee_id: string; status: string }) {
    if (c?.status === 'accepted' && c.requester_id === myUid()) this.emit({ kind: 'connection.accepted', playerId: toLocal(c.addressee_id)! });
    else refreshSoon();
  }

  private async slots() {
    try {
      const rows = await turfNights(nightKey());
      const s = useLineUp.getState();
      const turfs = { ...s.turfs };
      for (const t of Object.values(turfs)) {
        const mine = t.slots.filter((x) => x.status === 'mine').map((x) => x.hour);
        const row = { id: t.id, name: t.name, area: t.area, address: t.address, rooftop: t.rooftop, formats: t.formats, price_per_hour: t.pricePerHour, rating: t.rating, amenities: t.amenities, slot_hours: t.slots.map((x) => x.hour), lat: t.coords.lat, lng: t.coords.lng };
        turfs[t.id] = map.turf(row, rows, new Set(mine));
      }
      useLineUp.setState({ turfs });
    } catch {
      // Next minute.
    }
  }
}

