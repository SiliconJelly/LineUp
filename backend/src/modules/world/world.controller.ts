/** Thin HTTP layer for the read model: validate, call the service, send. */
import { handle } from '../../lib/http.js';
import { sessionQuery, worldQuery } from './world.schema.js';
import * as world from './world.service.js';

/** GET /api/world/session */
export const session = handle(sessionQuery, 'Sign in first.', ({ db, uid }) => world.session(db, uid));

/** GET /api/world?night=YYYY-MM-DD&turf=… */
export const load = handle(worldQuery, 'Pick a night.', ({ db, uid, input }) => world.world(db, uid, input));
