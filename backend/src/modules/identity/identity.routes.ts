/**
 * Identity routes, mounted at /api/identity. All need the caller's Bearer token.
 *
 *   PATCH  /profile          { name?, area?, position?, …, photo_url? }   your own card
 *   POST   /uploads          { bucket, kind }  → { path, uploadUrl, publicUrl }; PUT the image to uploadUrl
 *   POST   /kyc              { turf, legalName, nid, docs, payout… }       owner verification
 *   GET    /referee-invite   → { invite | null }
 *   POST   /referrer         { handle }        who invited you (once, before your first game)
 *   POST   /blocks           { player }
 *   POST   /reports          { kind, ref, reason }
 *   DELETE /account
 */
import { Router } from 'express';
import { requireUser, requireUserStrict } from '../../middleware/auth.js';
import * as c from './identity.controller.js';

export const identityRoutes = Router();

identityRoutes.use(requireUser);
identityRoutes.patch('/profile', c.updateProfile);
identityRoutes.post('/uploads', c.uploadUrl);
identityRoutes.post('/kyc', c.submitKyc);
identityRoutes.get('/referee-invite', c.refereeInvite);
identityRoutes.post('/referrer', c.setReferrer);
identityRoutes.post('/blocks', c.block);
identityRoutes.post('/reports', c.report);
identityRoutes.post('/push-token', c.registerPushToken);
identityRoutes.delete('/push-token', c.removePushToken);
// Deleting the account asks Supabase Auth itself, so a session ended elsewhere can't.
identityRoutes.delete('/account', requireUserStrict, c.deleteAccount);
