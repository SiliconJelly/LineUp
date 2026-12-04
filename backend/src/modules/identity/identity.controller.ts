/** Thin HTTP layer for identity: validate, call the service, send. */
import { handle } from '../../lib/http.js';
import { blockBody, empty, kycBody, profileBody, pushTokenBody, referrerBody, reportBody, uploadBody } from './identity.schema.js';
import * as identity from './identity.service.js';

export const updateProfile = handle(profileBody, 'Check your card details.', ({ db, uid, input }) => identity.updateProfile(db, uid, input));
export const uploadUrl = handle(uploadBody, 'Pick a photo to upload.', ({ db, uid, input }) => identity.uploadUrl(db, uid, input));
export const submitKyc = handle(kycBody, 'Fill in every verification detail.', ({ db, input }) => identity.submitKyc(db, input));
export const refereeInvite = handle(empty, 'Sign in first.', ({ db }) => identity.refereeInvite(db));
export const setReferrer = handle(referrerBody, "Enter your friend's handle.", ({ db, input }) => identity.setReferrer(db, input.handle));
export const block = handle(blockBody, "That person couldn't be found.", ({ db, input }) => identity.block(db, input.player));
export const report = handle(reportBody, "Say what's wrong.", ({ db, uid, input }) => identity.report(db, uid, input));
export const registerPushToken = handle(pushTokenBody, 'Send your push token.', ({ db, uid, input }) => identity.registerPushToken(db, uid, input));
export const removePushToken = handle(pushTokenBody, 'Send the token to remove.', ({ db, uid, input }) => identity.removePushToken(db, uid, input.token));
export const deleteAccount = handle(empty, 'Sign in first.', ({ db }) => identity.deleteAccount(db));
