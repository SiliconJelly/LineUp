/**
 * Turf routes, mounted at /api/turfs. All need the caller's Bearer token.
 *
 *   POST   /                               { name, area, address, pricePerHour, lat, lng, formats, … } → { id }
 *   POST   /:turf/claim                    → { status: approved | pending }
 *   PATCH  /:turf                          { pricePerHour }                        staff
 *   PATCH  /:turf/photo                   { photoUrl }                            staff
 *   PATCH  /plans/:plan                    { price }                               staff
 *   POST   /plans/:plan/join               { name }                → { id }        a player joins a plan
 *   GET    /slots?night=YYYY-MM-DD         → turf_nights rows
 *
 *   POST   /:turf/bookings                 { night, hour, team? }  → { id }
 *   POST   /bookings/:booking/paid         { method }                              staff
 *   POST   /bookings/:booking/referee      { referee }                             staff
 *   POST   /bookings/:booking/arrivals     { player }                              staff
 *   POST   /bookings/:booking/checkin      { lat, lng }                            the player, at the turf
 *
 *   POST   /:turf/holds/:booking/decline   { reason }                              staff, an exception: everyone refunded
 *
 *   POST   /:turf/referees                 { name, phone, fee? }   → { id }        staff
 *   DELETE /:turf/referees/:referee                                                staff
 *   POST   /:turf/members                  { plan, name, phone, player?, method } → { id }   staff
 *   POST   /members/:member/payments       { method }                              staff
 */
import { Router } from 'express';
import { requireUser } from '../../middleware/auth.js';
import * as c from './turfs.controller.js';

export const turfsRoutes = Router();

turfsRoutes.use(requireUser);

turfsRoutes.get('/slots', c.slots);
turfsRoutes.patch('/plans/:plan', c.setPlanPrice);
turfsRoutes.post('/plans/:plan/join', c.joinPlan);
turfsRoutes.post('/bookings/:booking/paid', c.markPaid);
turfsRoutes.post('/bookings/:booking/referee', c.assignReferee);
turfsRoutes.post('/bookings/:booking/arrivals', c.markArrived);
turfsRoutes.post('/bookings/:booking/checkin', c.checkIn);
turfsRoutes.post('/members/:member/payments', c.recordPayment);

turfsRoutes.post('/', c.register);
turfsRoutes.patch('/:turf', c.setPrice);
turfsRoutes.patch('/:turf/photo', c.setPhoto);
turfsRoutes.post('/:turf/claim', c.claim);
turfsRoutes.post('/:turf/bookings', c.book);
turfsRoutes.post('/:turf/holds/:booking/decline', c.declineHold);
turfsRoutes.post('/:turf/referees', c.addReferee);
turfsRoutes.delete('/:turf/referees/:referee', c.removeReferee);
turfsRoutes.post('/:turf/members', c.addMember);
