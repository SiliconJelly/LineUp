/**
 * Matchmaking routes, mounted at /api/matchmaking. All need the caller's Bearer token.
 *
 *   POST /lobbies                   { turf, night, hour, format, size, needed, level?, note?, wants? } → { id }
 *   POST /lobbies/:lobby/join       → { status }   ("booked" when the last player joined)
 *   POST /lobbies/:lobby/leave
 *   POST /lobbies/:lobby/cancel     the host
 *   POST /lobbies/:lobby/invites    { player }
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

matchmakingRoutes.post('/connections', c.connect);
matchmakingRoutes.post('/connections/accept', c.accept);
matchmakingRoutes.post('/team-requests', c.requestTeam);

matchmakingRoutes.post('/chats/dm', c.openDm);
matchmakingRoutes.post('/chats/:chat/messages', c.send);
matchmakingRoutes.post('/chats/:chat/read', c.markRead);
