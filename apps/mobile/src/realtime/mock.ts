import { distanceM } from '@/data/game';
import { areaCoords, freeSlots, formatSize, lobbyOpen, playerSpot, slotJoinable } from '@/data/nearby';
import { holdsSeat, hourWord, openSeats, slotShares, slotWords } from '@/data/solo';
import type { Format, Lobby } from '@/data/types';
import { notifyLocal } from '@/iot/notify';
import { useLineUp, ME_ID } from '@/store/useLineUp';

import type { Listener, RealtimeClient, RealtimeEvent } from './client';

/**
 * A stand-in for the backend that makes the demo feel alive: match clocks run
 * (one match minute every 4 seconds), goals and cards arrive, open games fill
 * up, slots get booked and freed, new games appear nearby, and the people you
 * message answer back.
 */
export class MockRealtime implements RealtimeClient {
  private listeners = new Set<Listener>();
  private timers: ReturnType<typeof setInterval>[] = [];
  private pending: ReturnType<typeof setTimeout>[] = [];
  private seq = 0;
  private confirming = new Set<string>();

  connect() {
    if (this.timers.length) return;
    this.timers.push(setInterval(() => this.tickMatches(), 4000));
    this.timers.push(setInterval(() => this.fillLobbies(), 15000));
    this.timers.push(setInterval(() => this.fillHosted(), 2200));
    this.timers.push(setInterval(() => this.churnSlots(), 16000));
    this.timers.push(setInterval(() => this.openGames(), 40000));
    this.timers.push(setInterval(() => this.memberPays(), 35000));
    this.timers.push(setInterval(() => useLineUp.getState().soloTick(), 4000));
    this.timers.push(setInterval(() => this.sharedCity(), 7000));
  }

  disconnect() {
    this.timers.forEach(clearInterval);
    this.pending.forEach(clearTimeout);
    this.timers = [];
    this.pending = [];
  }

  subscribe(listener: Listener) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  publish(event: RealtimeEvent) {
    // Simulate the other side reacting to what you sent.
    if (event.kind === 'chat.message' && event.fromId === ME_ID) this.replyTo(event.chatId);
    if (event.kind === 'booking.checkin' && event.playerId === ME_ID) this.arriveAfter(event.bookingId);
    // Captains confirm a submitted result a few seconds later.
    if (event.kind === 'game.update' && event.game.result === 'submitted' && !this.confirming.has(event.game.id)) {
      this.confirming.add(event.game.id);
      this.later(3500 + Math.random() * 2500, { kind: 'game.confirmed', gameId: event.game.id });
    }
    // Most people say yes to a direct invite.
    if (event.kind === 'lobby.invite' && Math.random() < 0.85) {
      this.later(2500 + Math.random() * 3000, { kind: 'lobby.joined', lobbyId: event.lobbyId, playerId: event.playerId });
    }
  }

  /** Once you check in, most of the others turn up over the next few seconds. Two are late. */
  private arriveAfter(bookingId: string) {
    const b = useLineUp.getState().bookings[bookingId];
    if (!b) return;
    const coming = b.rosterIds.filter((id) => id !== ME_ID && !b.checkedInIds.includes(id)).slice(0, -2);
    coming.forEach((playerId, i) => this.later(1200 + i * 900 + Math.random() * 600, { kind: 'booking.checkin', bookingId, playerId }));
  }

  /** Called when you send a connect request; most people accept within seconds. */
  requestConnection(playerId: string) {
    if (Math.random() < 0.85) this.later(3500 + Math.random() * 3000, { kind: 'connection.accepted', playerId });
  }

  private emit(event: RealtimeEvent) {
    this.listeners.forEach((l) => l(event));
    this.maybePush(event);
  }

  private maybePush(e: RealtimeEvent) {
    const s = useLineUp.getState();
    if (e.kind === 'slot.answered') {
      const r = s.seatRequests[e.requestId];
      if (!r || r.playerId !== ME_ID) return;
      const slot = s.slots[r.slotId];
      if (!slot) return;
      const where = slotWords(slot, s.turfs[slot.turfId]?.name);
      if (e.approve) {
        void notifyLocal('You\'re in! Pay to keep your seat', `Approved for ${where}. Pay your share in 30 min.`, '/requests');
      } else {
        void notifyLocal('Seat request declined', `${where} — swipe for more games nearby.`, '/solo/deck');
      }
    } else if (e.kind === 'slot.asked') {
      const slot = s.slots[e.slotId];
      if (!slot || slot.bookerId !== ME_ID) return;
      const name = s.players[e.playerId]?.name.split(' ')[0] ?? 'Someone';
      void notifyLocal(`${name} wants to join`, `${name} asked to join your ${hourWord(slot.hour)} game. Open to approve.`, '/requests');
    } else if (e.kind === 'chat.message' && e.fromId !== ME_ID) {
      const name = s.players[e.fromId]?.name.split(' ')[0] ?? 'Someone';
      void notifyLocal(name, 'Sent you a message', '/messages');
    } else if (e.kind === 'lobby.joined') {
      const lobby = s.lobbies.find((l) => l.id === e.lobbyId);
      if (lobby?.hostId === ME_ID && e.playerId !== ME_ID) {
        const name = s.players[e.playerId]?.name.split(' ')[0] ?? 'Someone';
        void notifyLocal(`${name} joined your game`, `${lobby.joinedIds.length + 1} of ${lobby.needed + 1} players`, `/lobby/${e.lobbyId}`);
      }
    }
  }

  private later(ms: number, event: RealtimeEvent) {
    this.pending.push(setTimeout(() => this.emit(event), ms));
  }

  private tickMatches() {
    const { matches, teams } = useLineUp.getState();
    for (const m of Object.values(matches)) {
      // A fixture with a referee in the app is driven by their game, not simulated.
      if (m.status !== 'live' || m.gameId) continue;
      this.emit({ kind: 'match.tick', matchId: m.id });
      const minute = m.minute + 1;

      if (minute === Math.floor(m.durationMin / 2)) {
        this.emit({ kind: 'match.event', matchId: m.id, event: this.ev(minute, 'halftime', m.homeId) });
        continue;
      }
      if (minute >= m.durationMin) {
        this.emit({ kind: 'match.event', matchId: m.id, event: this.ev(minute, 'fulltime', m.homeId) });
        continue;
      }

      const roll = Math.random();
      if (roll < 0.11) {
        const teamId = Math.random() < 0.5 ? m.homeId : m.awayId;
        const squad = teams[teamId]?.memberIds ?? [];
        const scorer = squad[Math.floor(Math.random() * squad.length)];
        const assist = squad.find((id) => id !== scorer);
        this.emit({
          kind: 'match.event',
          matchId: m.id,
          event: { ...this.ev(minute, 'goal', teamId), playerId: scorer, assistId: Math.random() < 0.6 ? assist : undefined },
        });
      } else if (roll < 0.15) {
        const teamId = Math.random() < 0.5 ? m.homeId : m.awayId;
        this.emit({ kind: 'match.event', matchId: m.id, event: { ...this.ev(minute, 'yellow', teamId), playerId: teams[teamId]?.captainId } });
      } else if (roll < 0.2) {
        const teamId = Math.random() < 0.5 ? m.homeId : m.awayId;
        this.emit({ kind: 'match.event', matchId: m.id, event: this.ev(minute, 'save', teamId) });
      }
    }
  }

  /** Other people's open games fill slowly. */
  private fillLobbies() {
    const { lobbies, players } = useLineUp.getState();
    const open = lobbies.filter((l) => l.hostId !== ME_ID && lobbyOpen(l));
    if (!open.length) return;
    const lobby = pick(open);
    const candidates = Object.keys(players).filter((id) => id !== ME_ID && !lobby.joinedIds.includes(id));
    if (candidates.length) this.emit({ kind: 'lobby.joined', lobbyId: lobby.id, playerId: pick(candidates) });
  }

  /**
   * A game you open is pushed to players near the turf who are free tonight,
   * and they join over the next half a minute, nearest first.
   */
  private fillHosted() {
    const { lobbies, players, turfs } = useLineUp.getState();
    for (const lobby of lobbies) {
      if (lobby.hostId !== ME_ID || !lobbyOpen(lobby) || Math.random() < 0.3) continue;
      const turf = turfs[lobby.turfId];
      const nearest = Object.values(players)
        .filter((p) => p.id !== ME_ID && !lobby.joinedIds.includes(p.id))
        .sort((a, b) => distanceM(playerSpot(a), turf.coords) - distanceM(playerSpot(b), turf.coords))
        .slice(0, 4);
      if (nearest.length) this.emit({ kind: 'lobby.joined', lobbyId: lobby.id, playerId: pick(nearest).id });
    }
  }

  /** Teams book empty slots and now and then one falls through. The map shows both as they happen. */
  private churnSlots() {
    const { turfs, lobbies, teams, bookings } = useLineUp.getState();
    const list = Object.values(turfs);
    const turf = pick(list);
    if (Math.random() < 0.6) {
      const free = freeSlots(turf, lobbies);
      const team = pick(Object.values(teams).filter((t) => t.captainId !== ME_ID));
      if (free.length && team) this.emit({ kind: 'slot.changed', turfId: turf.id, hour: pick(free), status: 'booked', teamId: team.id });
    } else {
      const cancellable = turf.slots.filter((sl) => {
        const b = bookings[`b-${turf.id}-${sl.hour}`];
        const held = lobbies.some((l) => l.turfId === turf.id && l.hour === sl.hour);
        return sl.status === 'booked' && !held && slotJoinable(sl.hour) && (!b || (!b.paid && !b.gameIds.length && !b.checkedInIds.length));
      });
      if (cancellable.length) this.emit({ kind: 'slot.changed', turfId: turf.id, hour: pick(cancellable).hour, status: 'open' });
    }
  }

  /** Someone nearby opens a game for an empty slot. */
  private openGames() {
    const { turfs, lobbies, players } = useLineUp.getState();
    if (lobbies.filter((l) => lobbyOpen(l)).length >= 7) return;
    const turf = pick(Object.values(turfs));
    const free = freeSlots(turf, lobbies);
    const hosts = Object.values(players).filter((p) => p.id !== ME_ID && !lobbies.some((l) => l.hostId === p.id));
    if (!free.length || !hosts.length) return;
    const host = [...hosts].sort((a, b) => distanceM(areaCoords(a.area), turf.coords) - distanceM(areaCoords(b.area), turf.coords))[0];
    const format: Format = turf.formats[0];
    const size = formatSize(format);
    const lobby: Lobby = {
      id: `l-rt-${Date.now()}-${this.seq++}`,
      turfId: turf.id,
      hostId: host.id,
      hour: pick(free),
      format,
      size,
      needed: 2 + Math.floor(Math.random() * 4),
      joinedIds: [host.id],
      level: Math.random() < 0.6 ? 'Casual' : 'Competitive',
      splitPerHead: Math.ceil(turf.pricePerHour / size / 10) * 10,
      note: pick(['Few of us from work, need a couple more.', 'Regular game, two dropped out last minute.', 'Anyone welcome, we just want a full game.']),
      status: 'open',
    };
    this.emit({ kind: 'lobby.opened', lobby });
  }

  private answered = new Set<string>();

  /**
   * Shared slots in the demo city: bookers answer your asks within seconds
   * (usually yes), people you approved or invited pay their share, players
   * nearby ask to join your slot, and other people's slots fill slowly.
   */
  private sharedCity() {
    const { seatRequests, shares, slots, players, session } = useLineUp.getState();
    if (session?.role !== 'player') return;
    const now = Date.now();
    for (const r of Object.values(seatRequests)) {
      if (r.playerId !== ME_ID || r.status !== 'pending' || now - r.createdAt < 5000 || this.answered.has(r.id)) continue;
      this.answered.add(r.id);
      this.later(1000 + Math.random() * 4000, { kind: 'slot.answered', requestId: r.id, approve: Math.random() < 0.8 });
    }
    for (const sh of Object.values(shares)) {
      const slot = slots[sh.slotId];
      if (sh.status !== 'pending' || sh.playerId === ME_ID || !slot || slot.bookerId !== ME_ID || this.answered.has(sh.id)) continue;
      if (Math.random() < 0.5) {
        this.answered.add(sh.id);
        this.later(1500 + Math.random() * 5000, { kind: 'slot.paid', slotId: slot.id, playerId: sh.playerId, shareId: sh.id });
      }
    }
    const mine = Object.values(slots).filter((x) => x.bookerId === ME_ID && (x.status === 'held' || x.status === 'confirmed') && openSeats(x, shares) > 0);
    const waiting = Object.values(seatRequests).filter((r) => r.status === 'pending' && mine.some((x) => x.id === r.slotId)).length;
    if (mine.length && waiting < 4 && Math.random() < 0.35) {
      const slot = pick(mine);
      const inIt = new Set([...slotShares(slot, shares).map((x) => x.playerId), ...Object.values(seatRequests).filter((r) => r.slotId === slot.id).map((r) => r.playerId)]);
      const who = Object.keys(players).filter((id) => id !== ME_ID && !inIt.has(id));
      if (who.length) this.emit({ kind: 'slot.asked', slotId: slot.id, playerId: pick(who), note: pick(['', 'Can play anywhere.', 'Free all evening.', 'Keeper if you need one.', 'Bringing my own ball.']) });
    }
    const others = Object.values(slots).filter((x) => x.bookerId !== ME_ID && x.status === 'held' && openSeats(x, shares) > 0);
    if (others.length && Math.random() < 0.3) {
      const slot = pick(others);
      const inIt = new Set(slotShares(slot, shares).filter(holdsSeat).map((x) => x.playerId));
      const who = Object.keys(players).filter((id) => id !== ME_ID && !inIt.has(id));
      if (who.length) this.emit({ kind: 'slot.paid', slotId: slot.id, playerId: pick(who) });
    }
  }

  /** For turf owners: now and then a member who owes pays from their phone. */
  private memberPays() {
    const { session, members } = useLineUp.getState();
    if (session?.role !== 'owner') return;
    const now = Date.now();
    const owing = Object.values(members).filter((m) => m.turfId === session.turfId && m.paidUntil - now < 5 * 24 * 60 * 60 * 1000);
    const m = owing[Math.floor(Math.random() * owing.length)];
    if (m) this.emit({ kind: 'payment.received', memberId: m.id, method: Math.random() < 0.7 ? 'bKash' : 'Nagad' });
  }

  private replyTo(chatId: string) {
    const { chats, teams } = useLineUp.getState();
    const chat = chats[chatId];
    if (!chat) return;
    const fromId = chat.kind === 'dm' ? chat.withId : teams[chat.withId]?.memberIds.find((id) => id !== ME_ID);
    if (!fromId) return;
    const replies = [
      'Sounds good, see you there',
      'Which turf? I can do after 9',
      'Bhai I’m in. Splitting the fee on bKash?',
      'Done. Bringing an extra ball',
      'Let me check with the others and confirm in 10',
    ];
    this.later(2000 + Math.random() * 2500, {
      kind: 'chat.message',
      chatId,
      fromId,
      text: replies[Math.floor(Math.random() * replies.length)],
    });
  }

  private ev(minute: number, type: import('@/data/types').MatchEventType, teamId: string) {
    return { id: `rt${Date.now()}-${this.seq++}`, minute, type, teamId };
  }
}

function pick<T>(list: T[]): T {
  return list[Math.floor(Math.random() * list.length)];
}

export const mockRealtime = new MockRealtime();
