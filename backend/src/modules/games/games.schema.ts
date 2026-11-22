/** Request shapes for games (the referee console), results, fixtures and cups. */
import { z } from 'zod';
import { id, personId } from '../../lib/http.js';

const iso = z.iso.datetime({ offset: true }).nullable();
const person = personId.nullable();

export const gameParam = z.object({ game: id });

export const eventBody = z.object({
  /** `<game id>:<the phone's event id>`; ids on the phone are only unique within a game. */
  id: z.string().min(3).max(200),
  type: z.enum(['goal', 'save', 'yellow', 'red', 'foul', 'sub', 'kickoff', 'halftime', 'fulltime']),
  side: z.enum(['A', 'B']).nullable(),
  player_id: person,
  assist_id: person,
  victim_id: person,
  in_id: person,
  detail: z.enum(['penalty', 'own_goal', 'free_kick', 'penalty_kick', 'advantage', 'second_yellow']).nullable(),
  period: z.number().int().min(1).max(4),
  clock_ms: z.number().int().min(0),
});

/** The parts of a game that change while it's played. */
const live = z.object({
  mode: z.record(z.string(), z.unknown()),
  side_a: z.array(personId).max(30),
  side_b: z.array(personId).max(30),
  teams: z.record(z.string(), z.unknown()).nullable(),
  status: z.enum(['live', 'break', 'finished']),
  period: z.number().int().min(1).max(4),
  banked_ms: z.number().int().min(0),
  running_since: iso,
  best_id: person,
  ended_at: iso,
});

/**
 * One upload from the console. `first` is the first upload from this phone
 * since the app started: the game is created if it isn't there, and `add`
 * then holds the whole timeline, so the server can drop anything the phone
 * no longer has. After that, `add` and `remove` are just what changed.
 */
export const syncBody = gameParam.extend({
  first: z.boolean(),
  /** Set when the game is made: which booking or cup fixture it's for. */
  create: z
    .object({
      booking_id: id.nullable(),
      fixture_id: id.nullable(),
      format: z.enum(['5-a-side', '6-a-side', '7-a-side']),
      started_at: iso,
    })
    .optional(),
  fields: live,
  /** False once the result is in: the game is locked then, so only its events are reconciled. */
  update: z.boolean().default(true),
  add: z.array(eventBody).max(500).default([]),
  remove: z.array(z.string().max(200)).max(500).default([]),
});

export const bestBody = gameParam.extend({ player: personId });
export const confirmBody = gameParam.extend({ verdict: z.enum(['confirm', 'dispute']), note: z.string().max(500).optional() });

export const fixtureRefereeBody = z.object({ fixture: id, referee: id });
export const registerTeamBody = z.object({ tournament: id, team: id });
