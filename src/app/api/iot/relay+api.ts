import type { MachineEvent } from '@/iot/protocol';
import { machineSecret, recordEvents } from '@/server/iot';
import { asUser } from '@/server/supabase';

/**
 * Events a machine sent to a phone over Bluetooth, carried to the server:
 *
 *   POST /api/iot/relay   Authorization: Bearer <token>
 *   { "events": [ ...MachineEvents, each signed with the machine's key ] }
 *
 * The phone can carry them but not forge them: each is checked against the
 * machine's own key before it counts.
 */
export async function POST(request: Request) {
  if (!asUser(request)) return Response.json({ error: 'Sign in first.' }, { status: 401 });
  const b = (await request.json().catch(() => ({}))) as { events?: MachineEvent[] };
  const events = Array.isArray(b.events) ? b.events : [];
  const machine = events[0]?.m;
  if (!machine || events.some((e) => e.m !== machine)) return Response.json({ error: 'events from one machine are required.' }, { status: 400 });
  const secret = await machineSecret(machine);
  if (!secret) return Response.json({ error: 'Unknown machine.' }, { status: 404 });
  return Response.json({ recorded: await recordEvents(machine, secret, events) });
}
