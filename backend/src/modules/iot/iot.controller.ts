/**
 * Thin HTTP layer for vending: parse and validate the request, call the
 * service, send its result. No business logic lives here.
 */
import type { Request, Response } from 'express';
import { userDb } from '../../middleware/auth.js';
import { HttpError } from '../../middleware/error.js';
import { commandBody, devSettleBody, orderParam, pollBody, relayBody, vendBody } from './iot.schema.js';
import * as iot from './iot.service.js';

const db = (req: Request) => {
  const d = userDb(req);
  if (!d) throw new HttpError(401, 'Sign in first.');
  return d;
};

/**
 * POST /api/iot/poll — a machine checks in every couple of seconds.
 *   x-lineup-machine: vm-kala
 *   x-lineup-ts:      <unix seconds>
 *   x-lineup-sig:     hex HMAC-SHA256(key, "poll|vm-kala|<ts>|<raw body>")
 *   { "fw": "1.0.0", "nonce": "...", "events": [ ...signed MachineEvents ] }
 */
export async function poll(req: Request, res: Response): Promise<void> {
  // The signature covers the exact bytes sent, so check it before parsing.
  const raw = req.rawBody ?? (typeof req.body === 'string' ? req.body : '');
  const machine = await iot.authMachine({
    id: req.get('x-lineup-machine') ?? '',
    ts: Number(req.get('x-lineup-ts')),
    sig: req.get('x-lineup-sig') ?? '',
    body: raw,
  });
  let json: unknown;
  try {
    json = JSON.parse(raw || '{}');
  } catch {
    throw new HttpError(400, 'Body must be JSON.');
  }
  const msg = pollBody.safeParse(json);
  if (!msg.success) throw new HttpError(400, 'nonce is required.');
  res.json(await iot.poll(machine, msg.data));
}

/** POST /api/iot/vend — a player starts buying a drink. */
export async function vend(req: Request, res: Response): Promise<void> {
  const b = vendBody.safeParse(req.body);
  if (!b.success) throw new HttpError(400, 'machine and item are required.');
  res.json(await iot.startVend(db(req), b.data));
}

/** POST /api/iot/command — the signed command the phone carries over Bluetooth. */
export async function command(req: Request, res: Response): Promise<void> {
  const b = commandBody.safeParse(req.body);
  if (!b.success) throw new HttpError(400, 'order and nonce are required.');
  res.json(await iot.commandForOrder(db(req), b.data.order, b.data.nonce));
}

/** POST /api/iot/relay — machine events a phone carried back. */
export async function relay(req: Request, res: Response): Promise<void> {
  const b = relayBody.safeParse(req.body);
  if (!b.success) throw new HttpError(400, 'events from one machine are required.');
  res.json(await iot.relay(b.data.events));
}

/** GET /api/iot/orders/:id — where a drinks order has got to. */
export async function orderStatus(req: Request, res: Response): Promise<void> {
  const id = orderParam.safeParse(req.params.id);
  if (!id.success) throw new HttpError(400, 'Order id is required.');
  res.json(await iot.orderStatus(db(req), id.data));
}

/** POST /api/iot/orders/:id/cancel — release an unpaid order's can. */
export async function cancel(req: Request, res: Response): Promise<void> {
  const id = orderParam.safeParse(req.params.id);
  if (!id.success) throw new HttpError(400, 'Order id is required.');
  res.json(await iot.cancelVend(db(req), id.data));
}

/** POST /api/iot/dev-settle — development only; 404 unless LINEUP_DEV_SETTLE=1 and not production. */
export async function devSettle(req: Request, res: Response): Promise<void> {
  if (!iot.devSettleEnabled()) throw new HttpError(404, 'Not found.');
  const b = devSettleBody.safeParse(req.body);
  if (!b.success) throw new HttpError(400, 'txn is required.');
  res.json(await iot.devSettle(b.data.txn));
}
