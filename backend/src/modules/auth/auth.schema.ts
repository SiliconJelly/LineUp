/** Request shapes for the auth module, validated at the edge with zod. */
import { z } from 'zod';

/** +880 and the 10 digits after the leading 0; any spacing or prefix the person typed is dropped. */
export const e164 = (input: string) => `+880${input.replace(/\D/g, '').slice(-10)}`;

/** A Bangladeshi mobile number (01[3-9]…), however it was typed, normalised to +8801XXXXXXXXX. */
export const bdPhone = z
  .string()
  .max(20)
  .transform(e164)
  .refine((p) => /^\+8801[3-9]\d{8}$/.test(p), 'Enter a Bangladeshi mobile number, like 01712 345678.');

export const otpBody = z.object({ phone: bdPhone });
export const verifyBody = z.object({ phone: bdPhone, code: z.string().regex(/^\d{6}$/, 'Enter the 6-digit code.') });

const email = z.string().trim().toLowerCase().email('Enter a valid email address.').max(254);
const password = z.string().min(8, 'Use at least 8 characters for your password.').max(72);

export const emailSignInBody = z.object({ email, password: z.string().min(1).max(72) });
export const emailSignUpBody = z.object({
  email,
  password,
  /** Where the confirmation link should land (the app's deep link or the web callback). */
  redirectTo: z.string().max(512).optional(),
});
export const linkEmailBody = z.object({ email, password });

export const idTokenBody = z.object({
  provider: z.enum(['google', 'apple']),
  idToken: z.string().min(20).max(8192),
  /** The raw nonce the app used when asking Apple/Google for the token, if any. */
  nonce: z.string().max(256).optional(),
});

export const refreshBody = z.object({ refreshToken: z.string().min(10).max(2048) });

/** The columns onboarding sets on a new profile. `role` is chosen once, here. */
export const onboardingBody = z.object({
  role: z.enum(['player', 'owner', 'referee']),
  name: z.string().trim().min(1, 'Tell us your name.').max(60),
  area: z.string().max(60).nullish(),
  position: z.string().max(20).nullish(),
  foot: z.enum(['Left', 'Right', 'Both']).nullish(),
  availability: z.array(z.string().max(20)).max(14).optional(),
  kit: z.string().regex(/^#[0-9A-Fa-f]{6}$/, 'Pick a kit colour.').nullish(),
  number: z.number().int().min(0).max(99).nullish(),
});

export type OnboardingBody = z.infer<typeof onboardingBody>;

/** The first readable message zod found, for the `{ error }` reply. */
export function firstIssue(e: z.ZodError, fallback: string): string {
  const msg = e.issues[0]?.message;
  // zod's own defaults ("Invalid input…") aren't written for people; ours are.
  return msg && !/^(Invalid|Required|Expected|Too (small|big))/i.test(msg) ? msg : fallback;
}
