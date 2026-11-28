/** Thin HTTP layer for games: validate, call the service, send. */
import { handle } from '../../lib/http.js';
import * as s from './games.schema.js';
import * as games from './games.service.js';

export const get = handle(s.gameParam, 'Pick a game.', ({ db, input }) => games.get(db, input.game));
export const sync = handle(s.syncBody, "Couldn't read that game update.", ({ db, uid, input }) => games.sync(db, uid, input));
export const submit = handle(s.gameParam, 'Pick a game.', ({ db, input }) => games.submit(db, input.game));
export const pickBest = handle(s.bestBody, 'Pick the best player.', ({ db, input }) => games.pickBest(db, input.game, input.player));
export const confirm = handle(s.confirmBody, 'Confirm or dispute the result.', ({ db, input }) => games.confirm(db, input.game, input.verdict, input.note));
export const assignFixtureReferee = handle(s.fixtureRefereeBody, 'Pick a referee.', ({ db, input }) => games.assignFixtureReferee(db, input.fixture, input.referee));
export const registerTeam = handle(s.registerTeamBody, 'Pick your team.', ({ db, input }) => games.registerTeam(db, input.tournament, input.team));
