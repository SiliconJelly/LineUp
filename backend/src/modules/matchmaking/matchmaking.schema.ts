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
