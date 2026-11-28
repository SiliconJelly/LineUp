import assert from 'node:assert/strict';
import test from 'node:test';
import { sendRefunds, type Checked, type RefundGateway, type RefundRow, type Sent } from './refunds.service.js';

const row = (over: Partial<RefundRow> = {}): RefundRow => ({
  id: 'r1',
  payment_id: 'p1',
  share_id: 's1',
  amount: 150,
  via: 'sslcommerz',
  attempts: 0,
  provider: 'sslcommerz',
  provider_txn_id: 'BT9',
  gateway_ref: null,
  merchant_txn_id: '2611221830001234567',
  ...over,
});

/** A pretend database: claim_refunds and refunds_to_check answer with the given rows; every call is recorded. */
function fakeDb(claimed: RefundRow[], toCheck: RefundRow[] = []) {
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  const db = {
    rpc: async (fn: string, args: Record<string, unknown>) => {
      calls.push({ fn, args });
      if (fn === 'claim_refunds') return { data: claimed, error: null };
      if (fn === 'refunds_to_check') return { data: toCheck, error: null };
      return { data: null, error: null };
    },
  };
  const of = (fn: string) => calls.filter((c) => c.fn === fn).map((c) => c.args);
  return { db: db as never, calls, of };
}

function gateway(send: (r: RefundRow) => Promise<Sent> | Sent, check: (r: RefundRow) => Promise<Checked> | Checked = () => ({ state: 'pending' })) {
  let sends = 0;
  const g: RefundGateway = {
    send: async (r) => {
      sends++;
      return send(r);
    },
    check: async (r) => check(r),
  };
  return { g, sends: () => sends };
}

test('a claimed refund is sent once and recorded as sent, done or refused', async () => {
  const ssl = gateway(() => ({ outcome: 'sent', ref: 'REF1' }));
  const bk = gateway((r) => (r.id === 'r2' ? { outcome: 'done', ref: 'RF2' } : { outcome: 'refused', error: 'Refund amount not valid', retry: false }));
  const d = fakeDb([row(), row({ id: 'r2', via: 'bkash', provider: 'bkash' }), row({ id: 'r3', via: 'bkash', provider: 'bkash' })]);
  const out = await sendRefunds({}, { db: d.db, gateways: { sslcommerz: ssl.g, bkash: bk.g }, demo: false });
  assert.deepEqual(d.of('refund_sent'), [{ refund: 'r1', ref: 'REF1' }]);
  assert.deepEqual(d.of('refund_done'), [{ refund: 'r2', ref: 'RF2', by: 'refunds job' }]);
  assert.deepEqual(d.of('refund_failed'), [{ refund: 'r3', error: 'Refund amount not valid', retry: false }]);
  assert.equal(ssl.sends() + bk.sends(), 3);
  assert.deepEqual({ sent: out.sent, done: out.done, failed: out.failed, errors: out.errors }, { sent: 1, done: 1, failed: 1, errors: 0 });
});

test('a send with no answer is left alone: never marked, never sent again in the same run', async () => {
  const ssl = gateway(() => {
    throw new Error('socket hang up');
  });
  const d = fakeDb([row()]);
  const out = await sendRefunds({}, { db: d.db, gateways: { sslcommerz: ssl.g, bkash: null }, demo: false });
  assert.equal(ssl.sends(), 1);
  assert.equal(d.calls.filter((c) => /^refund_/.test(c.fn)).length, 0);
  assert.equal(out.errors, 1);
  assert.match(out.firstError ?? '', /socket hang up/);
});

test('sent refunds are followed up until the gateway says the money is back', async () => {
  const ssl = gateway(
    () => ({ outcome: 'sent' }),
    (r) => (r.id === 'c1' ? { state: 'done', ref: 'REF1' } : r.id === 'c2' ? { state: 'cancelled', error: 'SSLCommerz cancelled the refund' } : { state: 'pending' }),
  );
  const d = fakeDb([], [row({ id: 'c1', status: 'sent', gateway_ref: 'REF1' }), row({ id: 'c2', status: 'sent', gateway_ref: 'REF2' }), row({ id: 'c3', status: 'sent', gateway_ref: 'REF3' })]);
  const out = await sendRefunds({}, { db: d.db, gateways: { sslcommerz: ssl.g, bkash: null }, demo: false });
  assert.deepEqual(d.of('refund_done'), [{ refund: 'c1', ref: 'REF1', by: 'refunds job' }]);
  assert.deepEqual(d.of('refund_failed'), [{ refund: 'c2', error: 'SSLCommerz cancelled the refund', retry: false }]);
  assert.equal(out.checked, 3);
  assert.equal(ssl.sends(), 0);
});

test('an SSLCommerz send whose answer never came goes to staff, not out again', async () => {
  const ssl = gateway(() => ({ outcome: 'sent' }));
  const d = fakeDb([], [row({ id: 'c1', status: 'sending', gateway_ref: null })]);
  await sendRefunds({}, { db: d.db, gateways: { sslcommerz: ssl.g, bkash: null }, demo: false });
  assert.deepEqual(d.of('refund_failed'), [{ refund: 'c1', error: 'Outcome unknown: check the SSLCommerz panel', retry: false }]);
  assert.equal(ssl.sends(), 0);
});

test('a bKash send that never arrived is queued again; one that did is recorded', async () => {
  const bk = gateway(
    () => ({ outcome: 'sent' }),
    (r) => (r.id === 'b1' ? { state: 'none' } : { state: 'done', ref: 'RF9' }),
  );
  const d = fakeDb([], [row({ id: 'b1', via: 'bkash', status: 'sending' }), row({ id: 'b2', via: 'bkash', status: 'sending' })]);
  await sendRefunds({}, { db: d.db, gateways: { sslcommerz: null, bkash: bk.g }, demo: false });
  assert.deepEqual(d.of('refund_failed'), [{ refund: 'b1', error: 'bKash has no refund for it; it will be sent again', retry: true }]);
  assert.deepEqual(d.of('refund_done'), [{ refund: 'b2', ref: 'RF9', by: 'refunds job' }]);
});

test('a status check that errors changes nothing', async () => {
  const bk = gateway(
    () => ({ outcome: 'sent' }),
    () => {
      throw new Error('bKash refund status: Invalid app Token');
    },
  );
  const d = fakeDb([], [row({ id: 'b1', via: 'bkash', status: 'sending' })]);
  const out = await sendRefunds({}, { db: d.db, gateways: { sslcommerz: null, bkash: bk.g }, demo: false });
  assert.equal(d.calls.filter((c) => /^refund_/.test(c.fn)).length, 0);
  assert.equal(out.errors, 1);
});

test('without credentials: test refunds on a development server, queued again in production', async () => {
  const dev = fakeDb([row()]);
  await sendRefunds({}, { db: dev.db, gateways: { sslcommerz: null, bkash: null }, demo: true });
  assert.deepEqual(dev.of('refund_done'), [{ refund: 'r1', ref: 'TEST-REFUND-234567', by: 'refunds job' }]);
  const prod = fakeDb([row({ via: 'bkash' })]);
  await sendRefunds({}, { db: prod.db, gateways: { sslcommerz: null, bkash: null }, demo: false });
  assert.deepEqual(prod.of('refund_failed'), [{ refund: 'r1', error: "bKash isn't set up on this server", retry: true }]);
});

test('it stops starting new sends when its time is up', async () => {
  let t = 0;
  const ssl = gateway(() => {
    t += 5_000;
    return { outcome: 'sent' };
  });
  const d = fakeDb([row({ id: 'a' }), row({ id: 'b' }), row({ id: 'c' }), row({ id: 'd' })]);
  await sendRefunds({ parallel: 1, budgetMs: 8_000 }, { db: d.db, gateways: { sslcommerz: ssl.g, bkash: null }, demo: false, now: () => t });
  assert.equal(ssl.sends(), 2);
  // The two it didn't reach were claimed but never sent: back in the queue, not stuck "sending".
  assert.deepEqual(d.of('refund_failed').map((a) => [a.refund, a.retry]), [['c', true], ['d', true]]);
  assert.equal(d.calls.some((c) => c.fn === 'refunds_to_check'), false);
});

test("bKash refunds use the original payment's paymentID, looked up from the payment", async () => {
  const seen: RefundRow[] = [];
  const bk = gateway((r) => {
    seen.push(r);
    return { outcome: 'done', ref: 'RF1' };
  });
  const d = fakeDb([row({ via: 'bkash', provider: 'bkash', provider_txn_id: 'TRX1' })]);
  const asked: string[][] = [];
  const db = {
    ...(d.db as object),
    rpc: (d.db as { rpc: unknown }).rpc,
    from: (table: string) => ({
      select: () => ({
        // payments: the paymentID lookup
        in: async (_col: string, ids: string[]) => {
          asked.push(ids);
          return { data: ids.map((id) => ({ id, gateway_ref: 'PAY1' })), error: null };
        },
        // refunds: the manual count
        eq: () => ({ in: async () => ({ count: table === 'refunds' ? 2 : 0, error: null }) }),
      }),
    }),
  };
  const out = await sendRefunds({}, { db: db as never, gateways: { sslcommerz: null, bkash: bk.g }, demo: false });
  assert.deepEqual(asked, [['p1']]);
  assert.equal(seen[0].payment_gateway_ref, 'PAY1');
  assert.equal(out.manual, 2);
});
