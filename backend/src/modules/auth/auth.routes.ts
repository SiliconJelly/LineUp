/**
 * Auth routes, mounted at /api/auth (docs/AUTH.md). Sign-in routes are open
 * and rate-limited per client; the rest need the caller's Bearer token.
 *
 *   POST /otp              { phone }                 text a code
 *   POST /otp/verify       { phone, code }           → { session, user }
 *   POST /email/signup     { email, password }       → { session, user } | { needsConfirmation }
 *   POST /email/signin     { email, password }       → { session, user }
 *   POST /idtoken          { provider, idToken }     Google / Apple → { session, user }
 *   POST /refresh          { refreshToken }          → { session, user }
 *   POST /signout          Bearer                    revoke this device's session
 *   GET  /me               Bearer                    → { user, profile | null }
 *   POST /onboarding       Bearer { role, name, … }  create the profile (role set once)
 *   POST /identity/sync    Bearer                    copy a linked phone onto the profile
 *   POST /email/link       Bearer { email, password } add email sign-in to this account
 */
import { Router } from 'express';
import { requireUser } from '../../middleware/auth';
import { otpSendLimiter, signInLimiter } from '../../middleware/rateLimit';
import * as c from './auth.controller';

export const authRoutes = Router();

authRoutes.post('/otp', otpSendLimiter, c.sendOtp);
authRoutes.post('/otp/verify', signInLimiter, c.verifyOtp);
authRoutes.post('/email/signup', signInLimiter, c.emailSignUp);
authRoutes.post('/email/signin', signInLimiter, c.emailSignIn);
authRoutes.post('/idtoken', signInLimiter, c.idToken);
authRoutes.post('/refresh', signInLimiter, c.refresh);

authRoutes.post('/signout', requireUser, c.signOut);
authRoutes.get('/me', requireUser, c.me);
authRoutes.post('/onboarding', requireUser, c.onboarding);
authRoutes.post('/identity/sync', requireUser, c.syncIdentity);
authRoutes.post('/email/link', signInLimiter, requireUser, c.linkEmail);
