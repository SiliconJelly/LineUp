/** Thin HTTP layer for matchmaking: validate, call the service, send. */
import { handle } from '../../lib/http.js';
import * as s from './matchmaking.schema.js';
import * as mm from './matchmaking.service.js';

export const host = handle(s.hostBody, 'Pick a turf, an hour and a format.', ({ db, input }) => mm.host(db, input));
export const join = handle(s.lobbyParam, 'Pick a game.', ({ db, input }) => mm.join(db, input.lobby));
export const leave = handle(s.lobbyParam, 'Pick a game.', ({ db, input }) => mm.leave(db, input.lobby));
export const cancel = handle(s.lobbyParam, 'Pick a game.', ({ db, input }) => mm.cancel(db, input.lobby));
export const invite = handle(s.inviteBody, 'Pick who to invite.', ({ db, input }) => mm.invite(db, input.lobby, input.player));

export const connect = handle(s.playerBody, 'That person couldn’t be found.', ({ db, uid, input }) => mm.connect(db, uid, input.player));
export const accept = handle(s.playerBody, 'That person couldn’t be found.', ({ db, uid, input }) => mm.accept(db, uid, input.player));
export const requestTeam = handle(s.teamRequestBody, 'Pick a team.', ({ db, uid, input }) => mm.requestTeam(db, uid, input.team));

export const openDm = handle(s.playerBody, 'That person couldn’t be found.', ({ db, input }) => mm.openDm(db, input.player));
export const send = handle(s.messageBody, 'Write a message.', ({ db, uid, input }) => mm.send(db, uid, input.chat, input.body));
export const markRead = handle(s.chatParam, 'Pick a chat.', ({ db, uid, input }) => mm.markRead(db, uid, input.chat));
