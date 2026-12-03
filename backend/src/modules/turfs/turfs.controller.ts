/** Thin HTTP layer for turfs: validate, call the service, send. */
import { handle } from '../../lib/http.js';
import * as s from './turfs.schema.js';
import * as turfs from './turfs.service.js';

export const register = handle(s.registerTurfBody, "Fill in the turf's details.", ({ db, input }) => turfs.register(db, input));
export const setPhoto = handle(s.turfPhotoBody, 'Upload a photo first.', ({ db, input }) => turfs.setPhoto(db, input.turf, input.photoUrl));
export const claim = handle(s.turfParam, 'Pick a turf.', ({ db, input }) => turfs.claim(db, input.turf));
export const setPrice = handle(s.turfPriceBody, 'Enter a price in taka.', ({ db, input }) => turfs.setPrice(db, input.turf, input.pricePerHour));
export const setPlanPrice = handle(s.planPriceBody, 'Enter a price in taka.', ({ db, input }) => turfs.setPlanPrice(db, input.plan, input.price));
export const joinPlan = handle(s.joinPlanBody, 'Pick a plan.', ({ db, input }) => turfs.joinPlan(db, input.plan, input.name));
export const slots = handle(s.slotsQuery, 'Pick a night.', ({ db, input }) => turfs.slots(db, input.night));

export const book = handle(s.bookBody, 'Pick a turf and an hour.', ({ db, input }) => turfs.book(db, input));
export const markPaid = handle(s.paidBody, 'Pick how they paid.', ({ db, input }) => turfs.markPaid(db, input.booking, input.method));
export const assignReferee = handle(s.assignRefereeBody, 'Pick a referee.', ({ db, input }) => turfs.assignReferee(db, input.booking, input.referee));
export const markArrived = handle(s.arrivedBody, 'Pick who arrived.', ({ db, input }) => turfs.markArrived(db, input.booking, input.player));
export const checkIn = handle(s.checkInBody, 'Turn on location to check in.', ({ db, input }) => turfs.checkIn(db, input.booking, input.lat, input.lng));

export const addReferee = handle(s.addRefereeBody, "Enter the referee's name and number.", ({ db, input }) => turfs.addReferee(db, input));
export const removeReferee = handle(s.removeRefereeBody, 'Pick a referee.', ({ db, input }) => turfs.removeReferee(db, input.turf, input.referee));

export const addMember = handle(s.addMemberBody, "Enter the member's name, number and plan.", ({ db, input }) => turfs.addMember(db, input));
export const recordPayment = handle(s.memberPaymentBody, 'Pick how they paid.', ({ db, input }) => turfs.recordPayment(db, input.member, input.method));
export const declineHold = handle(s.declineHoldBody, 'Say why in a few words.', ({ db, input }) => turfs.declineHold(db, input.booking, input.reason));
