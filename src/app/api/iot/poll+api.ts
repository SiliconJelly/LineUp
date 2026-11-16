import type { MachineEvent } from '@/iot/protocol';
import { admin, authMachine, commandFor, recordEvents, type NextRow } from '@/server/iot';

/**
 * A machine checks in every couple of seconds over HTTPS:
 *
 *   POST /api/iot/poll
 *   x-lineup-machine: vm-kala
 *   x-lineup-ts:      <unix seconds>
 *   x-lineup-sig:     hex HMAC-SHA256(key, "poll|vm-kala|<ts>|<body>")
 *   { "fw": "1.0.0", "nonce": "...", "events": [ ...signed MachineEvents ] }
 *
 * It hands in anything it did since last time, and gets back the one thing
 * to do now, signed with its key and bound to its current nonce: show a QR,
 * drop a drink, or nothing.
 */
export async function POST(request: Request) {
  const body = await request.text();
  try {
    const auth = await authMachine(request, body);
    if (auth instanceof Response) return auth;
    let msg: { fw?: string; nonce?: string; events?: MachineEvent[] };
    try {
      msg = JSON.parse(body || '{}');
    } catch {
      return Response.json({ error: 'Body must be JSON.' }, { status: 400 });
    }
    if (typeof msg.nonce !== 'string' || !/^[a-z0-9]{6,32}$/i.test(msg.nonce)) return Response.json({ error: 'nonce is required.' }, { status: 400 });
    const recorded = msg.events?.length ? await recordEvents(auth.id, auth.secret, msg.events) : [];
    const { data, error } = await admin().rpc('machine_next', { m: auth.id, fw: msg.fw ?? null });
    if (error) return Response.json({ error: error.message }, { status: 500 });
    const reply = await commandFor(auth.id, auth.secret, msg.nonce, (data as NextRow[])[0]);
    return Response.json({ ...reply, recorded, now: Math.floor(Date.now() / 1000) });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : 'Poll failed.' }, { status: 500 });
  }
}
