/**
 * Identity: your own profile and card photo, owner verification (KYC),
 * referee invites, blocking, reporting, and deleting your account. Every call
 * runs as the caller; RLS and the SQL functions decide what's allowed.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { z } from 'zod';
import { done, rpc } from '../../lib/http.js';
import { HttpError } from '../../middleware/error.js';
import type { kycBody, profileBody, pushTokenBody, reportBody, uploadBody } from './identity.schema.js';

export async function updateProfile(db: SupabaseClient, uid: string, p: z.infer<typeof profileBody>) {
  // A missing key means "leave it"; PostgREST leaves undefined keys out of the update.
  if (!Object.keys(p).length) return;
  done(await db.from('profiles').update(p).eq('id', uid));
}

/**
 * A one-time URL the app uploads a photo to (PUT, the image bytes as the
 * body). The path is always in the caller's own folder, which is all the
 * storage policies allow, so the photo can't land anywhere else. The bytes go
 * straight to storage, not through this server.
 */
export async function uploadUrl(db: SupabaseClient, uid: string, { bucket, kind }: z.infer<typeof uploadBody>) {
  if ((bucket === 'avatars') !== (kind === 'card' || kind === 'turf')) throw new HttpError(400, 'Card and turf photos go in avatars, ID photos in kyc.');
  const path = `${uid}/${kind}-${Date.now()}.jpg`;
  const { data, error } = await db.storage.from(bucket).createSignedUploadUrl(path);
  if (error || !data) throw new HttpError(400, `Couldn't get somewhere to upload your photo. ${error?.message ?? ''}`.trim());
  const publicUrl = bucket === 'avatars' ? db.storage.from(bucket).getPublicUrl(path).data.publicUrl : null;
  return { path, uploadUrl: data.signedUrl, publicUrl };
}

export async function submitKyc(db: SupabaseClient, k: z.infer<typeof kycBody>) {
  const id = await rpc<string>(db, 'submit_kyc', {
    t: k.turf,
    legal_name: k.legalName,
    nid: k.nid,
    docs: k.docs,
    payout_method: k.payoutMethod,
    payout_account: k.payoutAccount,
    payout_name: k.payoutName,
  });
  return { id };
}

/** A referee a turf added under the caller's number, before they've set up a profile. */
export async function refereeInvite(db: SupabaseClient) {
  const r = await rpc<{ id: string; name: string; turfs: string[] }[]>(db, 'my_referee_invite');
  const row = Array.isArray(r) ? r[0] : null;
  return { invite: row ? { id: row.id, name: row.name, turfs: row.turfs ?? [] } : null };
}

/** Once, before your first game: whoever invited you gets points when you play it. */
export async function setReferrer(db: SupabaseClient, handle: string) {
  await rpc(db, 'set_referrer', { h: handle });
}

export async function block(db: SupabaseClient, player: string) {
  await rpc(db, 'block_user', { p: player });
}

export async function report(db: SupabaseClient, uid: string, r: z.infer<typeof reportBody>) {
  done(await db.from('reports').insert({ reporter_id: uid, kind: r.kind, ref_id: r.ref, reason: r.reason }));
}

export async function registerPushToken(db: SupabaseClient, uid: string, p: z.infer<typeof pushTokenBody>) {
  done(await db.from('push_tokens').upsert({ user_id: uid, token: p.token, platform: p.platform }, { onConflict: 'user_id,token' }));
}

export async function removePushToken(db: SupabaseClient, uid: string, token: string) {
  done(await db.from('push_tokens').delete().eq('user_id', uid).eq('token', token));
}

export async function deleteAccount(db: SupabaseClient) {
  await rpc(db, 'delete_my_account');
}
