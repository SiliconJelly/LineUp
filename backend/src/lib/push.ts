/**
 * Push notifications via Expo's Push API. Looks up the person's tokens in
 * push_tokens, fires the message, and silently drops failures (a stale token
 * is removed). Disabled when EXPO_PUSH_ACCESS_TOKEN isn't set.
 */
import { env } from '../config/env.js';
import { asServer } from './supabase.js';

const API = 'https://exp.host/--/api/v2/push/send';

export interface PushMessage {
  title: string;
  body: string;
  /** Deep-link path inside the app, e.g. '/requests' or '/booking/slot-123'. */
  url?: string;
  /** Channel on Android; defaults to 'default'. */
  channelId?: string;
}

export const hasPushConfig = () => !!env.expoPushToken;

/**
 * Sends a push notification to every device a user has registered.
 * Silently no-ops when push isn't configured or the user has no tokens.
 */
export async function pushToUser(userId: string, msg: PushMessage): Promise<void> {
  if (!hasPushConfig()) return;
  const admin = asServer();
  if (!admin) return;
  const { data: rows } = await admin.from('push_tokens').select('token').eq('user_id', userId);
  if (!rows?.length) return;
  await sendPush(rows.map((r) => r.token), msg);
}

/**
 * Sends a push notification to multiple users at once.
 * Collects all their tokens and sends in one batch.
 */
export async function pushToUsers(userIds: string[], msg: PushMessage): Promise<void> {
  if (!hasPushConfig() || !userIds.length) return;
  const admin = asServer();
  if (!admin) return;
  const { data: rows } = await admin.from('push_tokens').select('token, user_id').in('user_id', userIds);
  if (!rows?.length) return;
  await sendPush(rows.map((r) => r.token), msg);
}

async function sendPush(tokens: string[], msg: PushMessage): Promise<void> {
  const messages = tokens.map((token) => ({
    to: token,
    title: msg.title,
    body: msg.body,
    data: msg.url ? { url: msg.url } : undefined,
    channelId: msg.channelId ?? 'default',
    sound: 'default' as const,
  }));
  try {
    const res = await fetch(API, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${env.expoPushToken}`,
      },
      body: JSON.stringify(messages),
    });
    if (!res.ok) return;
    const { data } = (await res.json()) as { data: { status: string; details?: { error?: string } }[] };
    // Clean up tokens Expo says are invalid.
    const bad = data
      .map((d, i) => (d.status === 'error' && d.details?.error === 'DeviceNotRegistered' ? tokens[i] : null))
      .filter(Boolean) as string[];
    if (bad.length) {
      const admin = asServer();
      if (admin) await admin.from('push_tokens').delete().in('token', bad);
    }
  } catch {
    // Push is best-effort; a network blip doesn't break the action.
  }
}
