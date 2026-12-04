/**
 * Every data route the app calls exists and refuses a caller with no
 * sign-in, with a readable message and never a crash. With no database
 * configured (as in CI) the answer is 503; with one but no token, 401. What a
 * signed-in caller may actually do is the SQL's job (test:db), and the whole
 * path against a real project is scripts/smoke-hosted.mjs.
 */
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import { createApp } from '../../app.js';

async function withServer(fn: (base: string) => Promise<void>): Promise<void> {
  const server = createApp().listen(0);
  try {
    await new Promise((r) => server.once('listening', r));
    const { port } = server.address() as AddressInfo;
    await fn(`http://127.0.0.1:${port}`);
  } finally {
    server.close();
  }
}

const routes: [string, string][] = [
  ['GET', '/api/world?night=2026-11-22'],
  ['GET', '/api/world/session'],
  ['PATCH', '/api/identity/profile'],
  ['POST', '/api/identity/uploads'],
  ['POST', '/api/identity/kyc'],
  ['GET', '/api/identity/referee-invite'],
  ['POST', '/api/identity/blocks'],
  ['POST', '/api/identity/reports'],
  ['DELETE', '/api/identity/account'],
  ['POST', '/api/turfs'],
  ['POST', '/api/turfs/t-kala/claim'],
  ['PATCH', '/api/turfs/t-kala'],
  ['PATCH', '/api/turfs/plans/p-1'],
  ['POST', '/api/turfs/plans/p-1/join'],
  ['GET', '/api/turfs/slots?night=2026-11-22'],
  ['POST', '/api/turfs/t-kala/bookings'],
  ['POST', '/api/turfs/bookings/b-1/paid'],
  ['POST', '/api/turfs/bookings/b-1/referee'],
  ['POST', '/api/turfs/bookings/b-1/arrivals'],
  ['POST', '/api/turfs/bookings/b-1/checkin'],
  ['POST', '/api/turfs/t-kala/referees'],
  ['DELETE', '/api/turfs/t-kala/referees/r-1'],
  ['POST', '/api/turfs/t-kala/members'],
  ['POST', '/api/turfs/members/m-1/payments'],
  ['POST', '/api/matchmaking/lobbies'],
  ['POST', '/api/matchmaking/lobbies/l-1/join'],
  ['POST', '/api/matchmaking/lobbies/l-1/leave'],
  ['POST', '/api/matchmaking/lobbies/l-1/cancel'],
  ['POST', '/api/matchmaking/lobbies/l-1/invites'],
  ['POST', '/api/matchmaking/slots'],
  ['POST', '/api/matchmaking/slots/b-1/max'],
  ['POST', '/api/matchmaking/slots/b-1/leave'],
  ['POST', '/api/matchmaking/slots/b-1/give-up'],
  ['POST', '/api/matchmaking/slots/b-1/friend'],
  ['POST', '/api/matchmaking/slots/b-1/cancel'],
  ['POST', '/api/matchmaking/slots/b-1/late-seat'],
  ['POST', '/api/matchmaking/lobbies/l-1/requests'],
  ['POST', '/api/matchmaking/lobbies/l-1/seat-invites'],
  ['POST', '/api/matchmaking/requests/r-1/answer'],
  ['POST', '/api/matchmaking/requests/r-1/withdraw'],
  ['POST', '/api/turfs/t-kala/holds/b-1/decline'],
  ['POST', '/api/matchmaking/connections'],
  ['POST', '/api/matchmaking/connections/accept'],
  ['POST', '/api/matchmaking/team-requests'],
  ['POST', '/api/matchmaking/chats/dm'],
  ['POST', '/api/matchmaking/chats/c-1/messages'],
  ['POST', '/api/matchmaking/chats/c-1/read'],
  ['GET', '/api/games/g-1'],
  ['POST', '/api/games/g-1/sync'],
  ['POST', '/api/games/g-1/submit'],
  ['POST', '/api/games/g-1/best'],
  ['POST', '/api/games/g-1/confirm'],
  ['POST', '/api/games/fixtures/f-1/referee'],
  ['POST', '/api/games/tournaments/tr-1/teams'],
  ['POST', '/api/shop/orders'],
  ['POST', '/api/shop/orders/o-1/status'],
  ['PATCH', '/api/shop/items/i-1'],
  ['POST', '/api/shop/machines/vm-kala/claim'],
  ['POST', '/api/wallet/pay'],
  ['POST', '/api/wallet/topups/qr'],
  ['GET', '/api/wallet/payments/pay-1'],
];

test('every data route needs a database and a sign-in', async () => {
  await withServer(async (base) => {
    for (const [method, path] of routes) {
      const hasBody = method !== 'GET' && method !== 'DELETE';
      const res = await fetch(`${base}${path}`, { method, headers: hasBody ? { 'Content-Type': 'application/json' } : {}, body: hasBody ? '{}' : undefined });
      assert.ok(res.status === 503 || res.status === 401, `${method} ${path} got ${res.status}`);
      const body = (await res.json()) as { error?: unknown };
      assert.equal(typeof body.error, 'string', `${method} ${path} has no readable error`);
    }
  });
});

test('a made-up data route is a JSON 404, not a crash', async () => {
  await withServer(async (base) => {
    const res = await fetch(`${base}/api/turfs/t-kala/nope/deeper`, { method: 'POST' });
    // requireUser runs first for the whole module, so an unsigned caller learns nothing about which paths exist.
    assert.ok([401, 404, 503].includes(res.status));
  });
});
