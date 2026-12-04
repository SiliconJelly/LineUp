/**
 * Matchmaking routes, mounted at /api/matchmaking. All need the caller's Bearer token.
 *
 *   POST /lobbies                   { turf, night, hour, format, size, needed, level?, note?, wants? } → { id }
 *   POST /lobbies/:lobby/join       → { status }   ("booked" when the last player joined)
 *   POST /lobbies/:lobby/leave
 *   POST /lobbies/:lobby/cancel     the host
 *   POST /lobbies/:lobby/invites    { player }
 *
 *   Shared slots (docs/SOLO-PLAY.md): hold by paying a share; the booker approves everyone.
 *   POST /slots                     { turf, night, hour, format?, level?, wants?, note? } → { booking, lobby, share, amount }
 *   POST /slots/:booking/max        { players }    the booker: between those paid and the minimum + 8
 *   POST /slots/:booking/leave      before it's confirmed: your share back the way you paid
 *   POST /slots/:booking/give-up    after: back when someone takes your seat
 *   POST /slots/:booking/friend     { guestName }  → { share }   a seat for a friend, to pay for
 *   POST /slots/:booking/cancel     the booker, before it's confirmed: everyone refunded
 *   POST /slots/:booking/late-seat  { player }     → { share }   the booker, 15+ min after kick-off: half price for them to pay
 *   POST /lobbies/:lobby/requests   { note? }      → { id }      ask to join
 *   POST /lobbies/:lobby/seat-invites { player }   → { id }      the booker; pre-approved
 *   POST /requests/:id/answer       { approve }    → { share }   the booker (null for a no)
 *   POST /requests/:id/withdraw     the asker
 *   POST /auto-joins                { night, lat, lng, radiusKm, format?, party? } → { id }   ask for me when a game fits;
 *                                   party = up to 5 connected friends (a half-squad), seated when the booker says yes
 *   POST /auto-joins/:id/cancel
 *   Pay a share with purpose 'share', ref = the share id: /api/wallet/pay, /api/payments/initiate, /api/payments/bkash/initiate.
 *
 *   POST /connections               { player }     ask to connect
 *   POST /connections/accept        { player }     accept their request
 *   POST /team-requests             { team }       ask to join a team
 *
 *   POST /chats/dm                  { player }     → { id }
 *   POST /chats/:chat/messages      { body }       → { id, created_at }
 *   POST /chats/:chat/read
 */
import { Router } from 'express';
import { requireUser } from '../../middleware/auth.js';
import * as c from './matchmaking.controller.js';

export const matchmakingRoutes = Router();

matchmakingRoutes.use(requireUser);

matchmakingRoutes.post('/lobbies', c.host);
matchmakingRoutes.post('/lobbies/:lobby/join', c.join);
matchmakingRoutes.post('/lobbies/:lobby/leave', c.leave);
matchmakingRoutes.post('/lobbies/:lobby/cancel', c.cancel);
matchmakingRoutes.post('/lobbies/:lobby/invites', c.invite);

matchmakingRoutes.post('/slots', c.holdSlot);
matchmakingRoutes.post('/slots/:booking/max', c.setMaxPlayers);
matchmakingRoutes.post('/slots/:booking/leave', c.leaveSlot);
matchmakingRoutes.post('/slots/:booking/give-up', c.giveUpSeat);
matchmakingRoutes.post('/slots/:booking/friend', c.payForFriend);
matchmakingRoutes.post('/slots/:booking/cancel', c.cancelSlot);
matchmakingRoutes.post('/slots/:booking/late-seat', c.openLateSeat);
matchmakingRoutes.post('/lobbies/:lobby/requests', c.requestSeat);
matchmakingRoutes.post('/lobbies/:lobby/seat-invites', c.inviteToSlot);
matchmakingRoutes.post('/requests/:id/answer', c.answerSeatRequest);
matchmakingRoutes.post('/requests/:id/withdraw', c.withdrawSeatRequest);
matchmakingRoutes.post('/auto-joins', c.saveAutoJoin);
matchmakingRoutes.post('/auto-joins/:id/cancel', c.cancelAutoJoin);

matchmakingRoutes.post('/connections', c.connect);
matchmakingRoutes.post('/connections/accept', c.accept);
matchmakingRoutes.post('/team-requests', c.requestTeam);

matchmakingRoutes.post('/chats/dm', c.openDm);
matchmakingRoutes.post('/chats/:chat/messages', c.send);
matchmakingRoutes.post('/chats/:chat/read', c.markRead);
