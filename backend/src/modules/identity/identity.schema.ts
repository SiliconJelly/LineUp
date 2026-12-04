/** Request shapes for profiles, card photos, owner verification and safety. */
import { z } from 'zod';
import { id, personId } from '../../lib/http.js';

const hex = z.string().regex(/^#[0-9A-Fa-f]{6}$/, 'Pick a kit colour.');

/** The parts of a profile its owner can change. Role is set once, at onboarding (POST /api/auth/onboarding). */
export const profileBody = z
  .object({
    name: z.string().trim().min(1, 'Tell us your name.').max(60),
    area: z.string().max(60).nullable(),
    position: z.enum(['GK', 'DEF', 'MID', 'FWD']).nullable(),
    foot: z.enum(['Left', 'Right', 'Both']).nullable(),
    bio: z.string().max(280),
    availability: z.array(z.string().max(20)).max(14),
    kit: hex.nullable(),
    number: z.number().int().min(0).max(99).nullable(),
    /** A URL from POST /uploads (bucket "avatars"), or null to remove the photo. */
    photo_url: z.string().url().max(1024).nullable(),
  })
  .partial()
  .strict();

/** Where a photo goes. Card photos are public; ID photos are private to the owner and LineUp. */
export const uploadBody = z.object({
  bucket: z.enum(['avatars', 'kyc']),
  kind: z.enum(['card', 'turf', 'nid_front', 'nid_back', 'selfie', 'licence']),
});

export const kycBody = z.object({
  turf: id,
  legalName: z.string().trim().min(2, 'Enter your name as it is on your NID.').max(120),
  nid: z.string().trim().min(10, 'Enter your NID number.').max(20),
  /** Storage paths from POST /uploads (bucket "kyc"), by document. */
  docs: z.partialRecord(z.enum(['nid_front', 'nid_back', 'selfie', 'licence']), z.string().max(300)),
  payoutMethod: z.string().max(30),
  payoutAccount: z.string().max(60),
  payoutName: z.string().max(120),
});

export const blockBody = z.object({ player: personId });

export const reportBody = z.object({
  kind: z.enum(['profile', 'message', 'team', 'game']),
  ref: id,
  reason: z.string().trim().min(1, "Say what's wrong.").max(500),
});

export const pushTokenBody = z.object({
  token: z.string().trim().min(1, 'Missing push token.').max(200),
  platform: z.enum(['ios', 'android', 'web']),
});

/** Who invited you to LineUp, by their handle (with or without the @). */
export const referrerBody = z.object({ handle: z.string().trim().min(3, "Enter your friend's handle.").max(25) });

export const empty = z.object({});
