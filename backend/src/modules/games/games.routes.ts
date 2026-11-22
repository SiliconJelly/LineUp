/**
 * Game routes, mounted at /api/games. All need the caller's Bearer token.
 *
 *   GET  /:game                               → { game, events }
 *   POST /:game/sync                          { first, create?, fields, update?, add?, remove? }   the referee console
 *   POST /:game/submit                        lock the result for the captains
 *   POST /:game/best                          { player }
 *   POST /:game/confirm                       { verdict: confirm | dispute, note? } → { status }
 *   POST /fixtures/:fixture/referee           { referee }                       turf staff
 *   POST /tournaments/:tournament/teams       { team }                          a captain enters their team
 */
import { Router } from 'express';
import { requireUser } from '../../middleware/auth.js';
import * as c from './games.controller.js';

export const gamesRoutes = Router();

gamesRoutes.use(requireUser);

gamesRoutes.post('/fixtures/:fixture/referee', c.assignFixtureReferee);
gamesRoutes.post('/tournaments/:tournament/teams', c.registerTeam);

gamesRoutes.get('/:game', c.get);
gamesRoutes.post('/:game/sync', c.sync);
gamesRoutes.post('/:game/submit', c.submit);
gamesRoutes.post('/:game/best', c.pickBest);
gamesRoutes.post('/:game/confirm', c.confirm);
