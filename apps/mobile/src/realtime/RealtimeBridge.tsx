import { useEffect } from 'react';

import { hourLabel } from '@/components/ui';
import { distanceM } from '@/data/game';
import { areaCoords, spotsLeft } from '@/data/nearby';
import { ME_ID, useLineUp } from '@/store/useLineUp';

import { realtime } from '.';

/** Connects the real-time client and folds incoming events into the store. */
export function RealtimeBridge() {
  useEffect(() => {
    realtime.connect();
    const off = realtime.subscribe((e) => {
      const s = useLineUp.getState();
      switch (e.kind) {
        case 'match.tick':
          s.tickMatch(e.matchId);
          break;
        case 'match.event': {
          s.applyMatchEvent(e.matchId, e.event);
          // Goal alerts are for signed-in players following the match.
          if (e.event.type === 'goal' && s.session?.role === 'player') {
            const m = useLineUp.getState().matches[e.matchId];
            const home = s.teams[m.homeId]?.short;
            const away = s.teams[m.awayId]?.short;
            const scorer = e.event.playerId ? s.players[e.event.playerId]?.name.split(' ')[0] : s.teams[e.event.teamId]?.short;
            s.showToast(`${scorer} scores. ${home} ${m.homeScore}–${m.awayScore} ${away}, ${e.event.minute}′`);
          }
          break;
        }
        case 'lobby.joined': {
          s.lobbyJoinedBy(e.lobbyId, e.playerId);
          const l = useLineUp.getState().lobbies.find((x) => x.id === e.lobbyId);
          // Your open game books itself the moment it's full.
          if (l && l.hostId === ME_ID && l.status !== 'booked' && spotsLeft(l) === 0) {
            s.confirmLobby(l.id);
            s.showToast(`Your ${hourLabel(l.hour)} game is full and booked at ${s.turfs[l.turfId]?.name}`);
          }
          break;
        }
        case 'lobby.opened': {
          s.lobbyOpened(e.lobby);
          if (s.session?.role !== 'player' || !useLineUp.getState().lobbies.some((l) => l.id === e.lobby.id)) break;
          const turf = s.turfs[e.lobby.turfId];
          const me = s.here?.coords ?? areaCoords(s.players[ME_ID].area);
          const km = distanceM(me, turf.coords) / 1000;
          if (km <= 6) s.showToast(`New game near you: ${hourLabel(e.lobby.hour)} at ${turf.name}, ${km.toFixed(1)} km`);
          break;
        }
        case 'slot.changed': {
          if (e.status === 'booked' && e.teamId) s.slotTaken(e.turfId, e.hour, e.teamId);
          else s.slotFreed(e.turfId, e.hour);
          // Turf staff see bookings land and fall through as they happen.
          if (s.session?.role === 'owner' && s.session.turfId === e.turfId) {
            const after = useLineUp.getState().turfs[e.turfId]?.slots.find((sl) => sl.hour === e.hour)?.status;
            if (e.status === 'booked' && after === 'booked') s.showToast(`New booking: ${hourLabel(e.hour)} by ${s.teams[e.teamId!]?.name}`);
            if (e.status === 'open' && after === 'open') s.showToast(`${hourLabel(e.hour)} is free again. The booking was cancelled`);
          }
          break;
        }
        case 'lobby.invite':
          break;
        case 'chat.message':
          s.sendMessage(e.chatId, e.text, e.fromId);
          break;
        case 'booking.checkin':
          s.checkIn(e.bookingId, e.playerId);
          break;
        case 'game.update':
          // Games refereed elsewhere. This device only referees its own in the demo.
          break;
        case 'game.confirmed': {
          s.confirmResult(e.gameId);
          const g = useLineUp.getState().games[e.gameId];
          if (g?.result === 'confirmed') s.showToast('Both captains confirmed the result. Stats are live');
          break;
        }
        case 'payment.received': {
          const m = s.members[e.memberId];
          if (!m) break;
          s.recordPayment(e.memberId, e.method);
          s.showToast(`${m.name.split(' ')[0]} paid ৳${s.plans[m.planId]?.price.toLocaleString('en-IN') ?? ''} by ${e.method}`);
          break;
        }
        case 'slot.answered':
        case 'slot.asked':
        case 'slot.paid':
          s.soloEvent(e);
          break;
        case 'connection.accepted':
          s.acceptConnection(e.playerId);
          s.showToast(`${s.players[e.playerId]?.name.split(' ')[0]} accepted. You can message now.`);
          break;
      }
    });
    // Every change the referee makes goes out to everyone following the game.
    const offGames = useLineUp.subscribe((state, prev) => {
      if (state.games === prev.games) return;
      for (const g of Object.values(state.games)) {
        if (g.refereeId === (state.session?.userId ?? ME_ID) && g !== prev.games[g.id]) realtime.publish({ kind: 'game.update', game: g });
      }
    });
    return () => {
      off();
      offGames();
      realtime.disconnect();
    };
  }, []);
  return null;
}
