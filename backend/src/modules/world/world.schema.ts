/** Request shapes for the read model. */
import { z } from 'zod';
import { id, night } from '../../lib/http.js';

export const sessionQuery = z.object({});
/** `turf` is the caller's own turf, when they run one: it adds their referees' numbers. */
export const worldQuery = z.object({ night, turf: id.optional() });
