/** Request shapes for turfs, slots, bookings, plans, members and turf referees. */
import { z } from 'zod';
import { hour, id, lat, lng, night, payMethod, personId, taka } from '../../lib/http.js';

export const format = z.enum(['5-a-side', '6-a-side', '7-a-side']);
const bdPhone = z.string().trim().min(10, 'Enter a mobile number.').max(20);

export const registerTurfBody = z.object({
  name: z.string().trim().min(2, 'Give the turf a name.').max(80),
  area: z.string().trim().min(2, 'Pick the area.').max(60),
  address: z.string().trim().min(4, 'Enter the address.').max(200),
  pricePerHour: taka,
  hours: z.array(hour).max(24).optional(),
  lat,
  lng,
  formats: z.array(format).min(1, 'Pick at least one format.').max(3),
  rooftop: z.boolean().default(false),
  photoUrl: z.string().url().nullish(),
});

export const turfParam = z.object({ turf: id });
export const turfPhotoBody = turfParam.extend({ photoUrl: z.string().url('Enter the photo URL.') });
export const turfPriceBody = turfParam.extend({ pricePerHour: taka });
export const planPriceBody = z.object({ plan: id, price: taka });
export const joinPlanBody = z.object({ plan: id, name: z.string().trim().min(1, 'Tell us your name.').max(60) });

export const slotsQuery = z.object({ night });

export const bookBody = turfParam.extend({ night, hour, team: id.nullish() });
export const bookingParam = z.object({ booking: id });
export const paidBody = bookingParam.extend({ method: payMethod });
export const assignRefereeBody = bookingParam.extend({ referee: id });
export const arrivedBody = bookingParam.extend({ player: personId });
export const checkInBody = bookingParam.extend({ lat, lng });

export const addRefereeBody = turfParam.extend({ name: z.string().trim().min(1, "Enter the referee's name.").max(60), phone: bdPhone, fee: taka.default(400) });
export const removeRefereeBody = turfParam.extend({ referee: id });

export const addMemberBody = turfParam.extend({
  plan: id,
  name: z.string().trim().min(1, "Enter the member's name.").max(60),
  phone: bdPhone,
  player: personId.nullish(),
  method: payMethod,
});
export const memberPaymentBody = z.object({ member: id, method: payMethod });

/** The turf can't take a held slot after all (closed, maintenance). The players see the reason. */
export const declineHoldBody = z.object({
  turf: id,
  booking: id,
  reason: z.string().trim().min(3, 'Say why in a few words. The players see it.').max(200, 'Keep it under 200 letters.'),
});
