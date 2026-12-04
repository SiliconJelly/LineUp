/** Request shapes for open games (lobbies), connections, chat and team requests. */
import { z } from 'zod';
import { hour, id, night, personId } from '../../lib/http.js';

const position = z.enum(['GK', 'DEF', 'MID', 'FWD']);

export const hostBody = z.object({
  turf: id,
  night,
  hour,
  format: z.enum(['5-a-side', '6-a-side', '7-a-side']),
  size: z.number().int().min(2).max(22),
  needed: z.number().int().min(0).max(21),
  level: z.enum(['Casual', 'Competitive']).default('Casual'),
  note: z.string().max(200).default(''),
  wants: z.array(position).max(4).default([]),
});

export const lobbyParam = z.object({ lobby: id });
export const inviteBody = lobbyParam.extend({ player: personId });

export const playerBody = z.object({ player: personId });

export const chatParam = z.object({ chat: id });
export const messageBody = chatParam.extend({ body: z.string().trim().min(1, 'Write a message.').max(2000) });

export const teamRequestBody = z.object({ team: id });

/* ---------- Shared slots (docs/SOLO-PLAY.md) ---------- */

export const holdBody = z.object({
  turf: id,
  night,
  hour,
  format: z.enum(['5-a-side', '6-a-side', '7-a-side']).optional(),
  level: z.enum(['Casual', 'Competitive']).default('Casual'),
  wants: z.array(position).max(4).default([]),
  note: z.string().max(200).default(''),
});

export const bookingParam = z.object({ booking: id });
export const maxPlayersBody = bookingParam.extend({ players: z.coerce.number().int('Pick a number of players.').min(2).max(22) });
export const friendBody = bookingParam.extend({
  guestName: z.string().trim().min(1, "Add your friend's name.").max(40, 'Keep the name under 40 letters.'),
});

export const seatRequestBody = lobbyParam.extend({ note: z.string().max(140, 'Keep the note under 140 letters.').default('') });
export const seatInviteBody = lobbyParam.extend({ player: personId });
export const lateSeatBody = bookingParam.extend({ player: personId });
export const requestParam = z.object({ id });
export const answerBody = requestParam.extend({ approve: z.boolean({ message: 'Say yes or no.' }) });
