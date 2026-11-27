import type { RealtimeChannel } from '@supabase/supabase-js';

import { db, problem, rpc } from '@/backend/client';
import { myUid, toLocal, toRemote } from '@/backend/ids';
import * as map from '@/backend/map';
import { phoneId, pushGame, refresh, refreshSoon, serverId } from '@/backend/sync';
import { loadBook } from '@/booking/actions';
import { nightKey } from '@/data/game';
import { ME_ID } from '@/data/seed';
import { currentUserId, useLineUp } from '@/store/useLineUp';

import type { Listener, RealtimeClient, RealtimeEvent } from './client';

const gameCols =
  'id, booking_id, turf_id, run_by, format, mode, teams, status, period, banked_ms, running_since, best_id, result, started_at, ended_at, submitted_at, confirmed_at';

/**
 * Live updates from Supabase. Database changes (filtered by row level
 * security, so you only hear about what you can see) become the same events
 * the demo sends, and what the app publishes is written to the database.
 */
export class SupabaseRealtime implements RealtimeClient {
  private listeners = new Set<Listener>();
  private channel: RealtimeChannel | null = null;
  private poll: ReturnType<typeof setInterval> | null = null;
  private fetching = new Map<string, ReturnType<typeof setTimeout>>();
  /** The live connection dropped since it last said SUBSCRIBED. */
  private dropped = false;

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
      .on('postgres_changes', { event: '*', schema: 'public', table: 'friends' }, (p) => this.connection(p.new as { profile_id: string; friend_id: string; status: string }))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'bookings' }, () => refreshSoon())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'booking_players' }, () => refreshSoon())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'lobbies' }, (p) => (p.eventType === 'UPDATE' ? refreshSoon() : undefined))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'payments' }, () => refreshSoon())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'team_requests' }, () => refreshSoon())
      // Stock on the shelf, orders at the desk, and an owner's verification coming back.
      .on('postgres_changes', { event: '*', schema: 'public', table: 'turf_items' }, () => refreshSoon())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'shop_orders' }, () => refreshSoon())
      // A machine coming online, going quiet or reporting a fault.
      .on('postgres_changes', { event: '*', schema: 'public', table: 'vending_machines' }, () => refreshSoon())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'owner_kyc' }, () => refreshSoon())
      .subscribe((status) => {
        // Changes made while the connection was down never arrive, so reload everything once it's back.
        if (status === 'SUBSCRIBED' && this.dropped) {
          this.dropped = false;
          void refresh();
          void loadBook();
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          this.dropped = true;
        }
      });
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
        void db()
          .from('messages')
          .insert({ chat_id: serverId(e.chatId), from_id: myUid(), body: e.text })
          .then(({ error }) => error && fail(error));
        break;
      case 'lobby.invite':
        rpc('invite_to_lobby', { l: serverId(e.lobbyId), p: toRemote(e.playerId) }).catch(fail);
        break;
      case 'booking.checkin': {
        const here = useLineUp.getState().here;
        if (e.playerId !== ME_ID) rpc('mark_arrived', { b: serverId(e.bookingId), p: toRemote(e.playerId) }).catch(fail);
        else if (here) rpc('check_in', { b: serverId(e.bookingId), lat: here.coords.lat, lng: here.coords.lng }).catch(fail);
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
        const sb = db();
        const [g, gp, ev] = await Promise.all([
          sb.from('games').select(gameCols).eq('id', id).maybeSingle(),
          sb.from('game_players').select('game_id, profile_id, side').eq('game_id', id),
          sb.from('game_events').select('id, game_id, type, side, player_id, assist_id, victim_id, in_id, detail, period, clock_ms').eq('game_id', id),
        ]);
        if (!g.data) return;
        const s = useLineUp.getState();
        const uid = myUid();
        const row = g.data as map.GameRow;
        const game = map.game(row, (gp.data ?? []) as map.GamePlayerRow[], (ev.data ?? []) as map.EventRow[], (runBy) => (runBy === uid ? currentUserId(s) : (toLocal(runBy) ?? '')));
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

  /** A friendship row changed. Accepting writes your row back as accepted, which is how you hear your request was taken. */
  private connection(c: { profile_id: string; friend_id: string; status: string }) {
    if (c?.status === 'accepted' && c.friend_id === myUid()) this.emit({ kind: 'connection.accepted', playerId: toLocal(c.profile_id)! });
    else refreshSoon();
  }

  private async slots() {
    try {
      const rows = await rpc<map.SlotRow[]>('turf_nights', { n: nightKey() });
      const s = useLineUp.getState();
      const turfs = { ...s.turfs };
      for (const t of Object.values(turfs)) {
        const mine = t.slots.filter((x) => x.status === 'mine').map((x) => x.hour);
        const row = { id: t.id, name: t.name, area: t.area, address: t.address, rooftop: t.rooftop, formats: t.formats, rate_60: t.rates?.[60] ?? t.pricePerHour, rate_90: t.rates?.[90] ?? t.pricePerHour, rate_120: t.rates?.[120] ?? t.pricePerHour, rating: t.rating, amenities: t.amenities, slot_hours: t.slots.map((x) => x.hour), lat: t.coords.lat, lng: t.coords.lng };
        turfs[t.id] = map.turf(row, rows, new Set(mine));
      }
      useLineUp.setState({ turfs });
    } catch {
      // Next minute.
    }
  }
}

