import type { Game, Lobby, MatchEvent, PayMethod } from '@/data/types';
import type { SoloEvent } from '@/store/solo';

/**
 * Events that travel over the real-time channel.
 *
 * In production these come from the backend (e.g. Supabase Realtime channels
 * `match:<id>`, `lobby:<id>`, `chat:<id>`, or a WebSocket gateway). The app only
 * depends on this union and the `RealtimeClient` interface, so swapping the
 * mock for a real transport touches one file.
 */
export type RealtimeEvent =
  | { kind: 'match.tick'; matchId: string }
  | { kind: 'match.event'; matchId: string; event: MatchEvent }
  | { kind: 'lobby.joined'; lobbyId: string; playerId: string }
  /** Someone nearby opened a game for an empty slot (`area:<id>` channel). */
  | { kind: 'lobby.opened'; lobby: Lobby }
  /** A host asked a player to join their game. */
  | { kind: 'lobby.invite'; lobbyId: string; playerId: string }
  /** A slot was booked or freed at a turf (`turf:<id>` channel). Drives the live map. */
  | { kind: 'slot.changed'; turfId: string; hour: number; status: 'open' | 'booked'; teamId?: string }
  | { kind: 'chat.message'; chatId: string; fromId: string; text: string }
  | { kind: 'connection.accepted'; playerId: string }
  /** A player confirmed they're at the turf (`booking:<id>` channel). */
  | { kind: 'booking.checkin'; bookingId: string; playerId: string }
  /** The referee's latest game state, for everyone following (`game:<id>` channel). */
  | { kind: 'game.update'; game: Game }
  /** Both captains confirmed the referee's result, so it counts towards stats. */
  | { kind: 'game.confirmed'; gameId: string }
  /** A member paid through the turf's registration page or app (`turf:<id>` channel). */
  | { kind: 'payment.received'; memberId: string; method: PayMethod }
  /** Shared slots: a booker answered, someone asked to join yours, someone paid a share. */
  | SoloEvent;

export type Listener = (event: RealtimeEvent) => void;

export interface RealtimeClient {
  connect(): void;
  disconnect(): void;
  subscribe(listener: Listener): () => void;
  /** Send an event to other clients (score updates by the match referee, chat, etc.). */
  publish(event: RealtimeEvent): void;
  /** Demo only: plays the other player answering a connection request. The real one arrives as `connection.accepted`. */
  requestConnection?(playerId: string): void;
}
