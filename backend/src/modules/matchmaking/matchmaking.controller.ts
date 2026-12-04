/** Thin HTTP layer for matchmaking: validate, call the service, send. */
import { handle } from '../../lib/http.js';
import { onAutoJoinSaved, onChatMessage, onSeatAnswered, onSeatAsked, onSeatInvited, onSlotReleased } from '../../lib/push-events.js';
import * as s from './matchmaking.schema.js';
import * as mm from './matchmaking.service.js';

export const host = handle(s.hostBody, 'Pick a turf, an hour and a format.', ({ db, input }) => mm.host(db, input));
export const join = handle(s.lobbyParam, 'Pick a game.', ({ db, input }) => mm.join(db, input.lobby));
export const leave = handle(s.lobbyParam, 'Pick a game.', ({ db, input }) => mm.leave(db, input.lobby));
export const cancel = handle(s.lobbyParam, 'Pick a game.', ({ db, input }) => mm.cancel(db, input.lobby));
export const invite = handle(s.inviteBody, 'Pick who to invite.', ({ db, input }) => mm.invite(db, input.lobby, input.player));

export const connect = handle(s.playerBody, "That person couldn't be found.", ({ db, uid, input }) => mm.connect(db, uid, input.player));
export const accept = handle(s.playerBody, "That person couldn't be found.", ({ db, uid, input }) => mm.accept(db, uid, input.player));
export const requestTeam = handle(s.teamRequestBody, 'Pick a team.', ({ db, uid, input }) => mm.requestTeam(db, uid, input.team));

export const openDm = handle(s.playerBody, "That person couldn't be found.", ({ db, input }) => mm.openDm(db, input.player));
export const send = handle(s.messageBody, 'Write a message.', async ({ db, uid, input }) => {
  const r = await mm.send(db, uid, input.chat, input.body);
  onChatMessage(uid, input.chat);
  return r;
});
export const markRead = handle(s.chatParam, 'Pick a chat.', ({ db, uid, input }) => mm.markRead(db, uid, input.chat));

export const holdSlot = handle(s.holdBody, 'Pick a turf and an hour.', async ({ db, input }) => {
  const r = await mm.holdSlot(db, input);
  // A new game: saved searches ask now, not at the next tick.
  mm.matchSearches();
  return r;
});
export const setMaxPlayers = handle(s.maxPlayersBody, 'Pick a number of players.', ({ db, input }) => mm.setMaxPlayers(db, input.booking, input.players));
export const leaveSlot = handle(s.bookingParam, 'Pick a game.', ({ db, input }) => mm.leaveSlot(db, input.booking));
export const giveUpSeat = handle(s.bookingParam, 'Pick a game.', ({ db, input }) => mm.giveUpSeat(db, input.booking));
export const payForFriend = handle(s.friendBody, "Add your friend's name.", ({ db, input }) => mm.payForFriend(db, input.booking, input.guestName));
export const openLateSeat = handle(s.lateSeatBody, 'Pick who to let in.', ({ db, input }) => mm.openLateSeat(db, input.booking, input.player));
export const cancelSlot =handle(s.bookingParam, 'Pick a game.', async ({ db, input }) => {
  await mm.cancelSlot(db, input.booking);
  onSlotReleased(input.booking, 'The booker cancelled it');
});
export const requestSeat = handle(s.seatRequestBody, 'Pick a game.', async ({ db, input }) => {
  const r = await mm.requestSeat(db, input.lobby, input.note);
  onSeatAsked(r.id);
  return r;
});
export const inviteToSlot = handle(s.seatInviteBody, 'Pick who to invite.', async ({ db, uid, input }) => {
  const r = await mm.inviteToSlot(db, input.lobby, input.player);
  if (r.id) onSeatInvited(uid, input.lobby, input.player);
  return r;
});
export const answerSeatRequest = handle(s.answerBody, 'Say yes or no.', async ({ db, input }) => {
  const r = await mm.answerSeatRequest(db, input.id, input.approve);
  onSeatAnswered(input.id, input.approve);
  return r;
});
export const withdrawSeatRequest = handle(s.requestParam, 'Pick a request.', ({ db, input }) => mm.withdrawSeatRequest(db, input.id));
export const saveAutoJoin = handle(s.autoJoinBody, 'Pick a night and how far.', async ({ db, input }) => {
  const r = await mm.saveAutoJoin(db, input);
  onAutoJoinSaved(r.id);
  return r;
});
export const cancelAutoJoin = handle(s.requestParam, 'Pick a search.', ({ db, input }) => mm.cancelAutoJoin(db, input.id));
