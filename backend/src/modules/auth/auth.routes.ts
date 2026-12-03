/**
 * Auth routes, mounted at /api/auth (docs/AUTH.md). Sign-in routes are open
 * and rate-limited per client; the rest need the caller's Bearer token.
 *
 *   POST /otp              { phone }                 text a code
 *   POST /otp/verify       { phone, code }           → { session, user }
 *   POST /email/signup     { email, password }       → { session, user } | { needsConfirmation }
 *   POST /email/signin     { email, password }       → { session, user }
 *   POST /email/reset      { email }                 send a password-reset link
 *   POST /email/magic      { email }                 send a magic sign-in link
 *   POST /idtoken          { provider, idToken }     Google / Apple → { session, user }
 *   POST /refresh          { refreshToken }          → { session, user }
 *   POST /signout          Bearer                    revoke this device's session
 *   GET  /me               Bearer                    → { user, profile | null }
 *   POST /onboarding       Bearer { role, name, … }  create the profile (role set once)
 *   POST /identity/sync    Bearer                    copy a linked phone onto the profile
 *   POST /email/link       Bearer { email, password } add email sign-in to this account
 *   GET  /callback          Supabase → app deep link redirect
 */
import { Router } from 'express';
import { requireUser, requireUserStrict } from '../../middleware/auth.js';
import { otpSendLimiter, refreshLimiter, signInLimiter } from '../../middleware/rateLimit.js';
import { requireTurnstile } from '../../middleware/turnstile.js';
import * as c from './auth.controller.js';

export const authRoutes = Router();

authRoutes.post('/otp', otpSendLimiter, requireTurnstile, c.sendOtp);
authRoutes.post('/otp/verify', signInLimiter, c.verifyOtp);
authRoutes.post('/email/signup', signInLimiter, requireTurnstile, c.emailSignUp);
authRoutes.post('/email/signin', signInLimiter, requireTurnstile, c.emailSignIn);
authRoutes.post('/email/reset', signInLimiter, requireTurnstile, c.resetPassword);
authRoutes.post('/email/magic', signInLimiter, requireTurnstile, c.magicLink);
authRoutes.post('/idtoken', signInLimiter, c.idToken);
authRoutes.post('/refresh', refreshLimiter, c.refresh);

// These ask Supabase Auth itself (a session ended elsewhere is refused at once); the rest check the token here.
authRoutes.post('/signout', requireUserStrict, c.signOut);
authRoutes.get('/me', requireUserStrict, c.me);
authRoutes.post('/onboarding', requireUser, c.onboarding);
authRoutes.post('/identity/sync', requireUser, c.syncIdentity);
authRoutes.post('/email/link', signInLimiter, requireUserStrict, c.linkEmail);

// Supabase redirects here after email confirmation; we forward to the app's deep link.
authRoutes.get('/callback', c.callback);
