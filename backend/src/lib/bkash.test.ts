import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import { createApp } from '../app.js';
import { NOTIFY_SKEW_S, notificationOk, signNotification } from './banglaqr.js';
import { Bkash, memoryTokenStore, readPayment, readRefund, readRefundStatus, type BkashConfig } from './bkash.js';

const c: BkashConfig = { appKey: 'key', appSecret: 'secret', username: 'merchant', password: 'pw', baseUrl: 'https://tokenized.sandbox.bka.sh/v2/tokenized-checkout' };
const TXN = '2611221830001234567';

/** A pretend bKash: answers by path, counts calls. */
function fakeBkash(answers: Record<string, (body: Record<string, unknown>, headers: Headers) => { status?: number; body: unknown }>) {
  const calls: { path: string; body: Record<string, unknown>; headers: Headers }[] = [];
  const f = (async (url: string, init?: RequestInit) => {
    const path = String(url).replace(`${c.baseUrl}/`, '');
    const body = JSON.parse(String(init?.body ?? '{}'));
    const headers = new Headers(init?.headers);
    calls.push({ path, body, headers });
    const a = answers[path]?.(body, headers) ?? { status: 404, body: { statusCode: '404', statusMessage: 'no route' } };
    return new Response(JSON.stringify(a.body), { status: a.status ?? 200, headers: { 'Content-Type': 'application/json' } });
  }) as typeof fetch;
  return { f, calls, count: (p: string) => calls.filter((x) => x.path === p).length };
}

const grant = () => ({ body: { statusCode: '0000', statusMessage: 'Successful', id_token: 'tok-1', refresh_token: 'ref-1', expires_in: '3600', token_type: 'Bearer' } });

test('one token is granted, shared and reused (bKash allows two grants an hour)', async () => {
  const store = memoryTokenStore();
  const b = fakeBkash({ 'auth/grant-token': grant });
  const a1 = new Bkash(c, store, b.f);
  const a2 = new Bkash(c, store, b.f);
  assert.equal(await a1.token(), 'tok-1');
  assert.equal(await a2.token(), 'tok-1');
  assert.equal(b.count('auth/grant-token'), 1);
  const g = b.calls[0];
  assert.equal(g.headers.get('username'), 'merchant');
  assert.equal(g.headers.get('password'), 'pw');
  assert.deepEqual(g.body, { app_key: 'key', app_secret: 'secret' });
});

test('an expired token is renewed with the refresh token, not granted again', async () => {
  let t = 0;
  const store = memoryTokenStore();
  const b = fakeBkash({
    'auth/grant-token': grant,
    'auth/refresh-token': (body) => ({ body: { statusCode: '0000', id_token: `tok-r-${String(body.refresh_token)}`, refresh_token: 'ref-1', expires_in: '3600' } }),
  });
  const bk = new Bkash(c, store, b.f, () => t);
  await bk.token();
  t = 55 * 60_000; // past the 50-minute mark
  assert.equal(await bk.token(), 'tok-r-ref-1');
  assert.equal(b.count('auth/grant-token'), 1);
  assert.equal(b.count('auth/refresh-token'), 1);
});

test('create sends our id as the invoice and the token with the app key', async () => {
  const b = fakeBkash({
    'auth/grant-token': grant,
    'payment/create': () => ({ body: { paymentId: 'PAY1', bkashURL: 'https://sandbox.payment.bkash.com/?paymentId=PAY1&mode=0011', transactionStatus: 'Initiated', statusCode: '0000' } }),
  });
  const r = await new Bkash(c, memoryTokenStore(), b.f).create({ txn: TXN, amount: 500, payerReference: '01711<1>', callbackURL: 'https://api.lineup.test/cb' });
  assert.deepEqual(r, { paymentId: 'PAY1', bkashURL: 'https://sandbox.payment.bkash.com/?paymentId=PAY1&mode=0011' });
  const call = b.calls.find((x) => x.path === 'payment/create')!;
  assert.equal(call.headers.get('authorization'), 'tok-1');
  assert.equal(call.headers.get('x-app-key'), 'key');
  assert.deepEqual(call.body, { payerReference: '017111', callbackURL: 'https://api.lineup.test/cb', amount: '500.00', currency: 'BDT', intent: 'sale', merchantInvoiceNumber: TXN });
});

test("bKash's own error message comes back", async () => {
  const b = fakeBkash({ 'auth/grant-token': grant, 'payment/create': () => ({ body: { statusCode: '2006', statusMessage: 'Invalid amount' } }) });
  await assert.rejects(new Bkash(c, memoryTokenStore(), b.f).create({ txn: TXN, amount: 1, payerReference: 'x', callbackURL: 'u' }), /Invalid amount/);
});

test('an execute that was already done falls back to the status query', async () => {
  const b = fakeBkash({
    'auth/grant-token': grant,
    'payment/execute': () => ({ body: { statusCode: '2062', statusMessage: 'The payment has already been completed' } }),
    'query/payment': () => ({ body: { paymentId: 'PAY1', transactionStatus: 'Completed', trxId: 'TRX9', amount: '500', currency: 'BDT', merchantInvoice: TXN } }),
  });
  const p = await new Bkash(c, memoryTokenStore(), b.f).executeOrQuery('PAY1');
  assert.deepEqual(readPayment(p, TXN), { status: 'paid', amount: 500, providerRef: 'TRX9', method: 'bKash' });
  assert.equal(b.count('payment/execute'), 1);
  assert.equal(b.count('query/payment'), 1);
});

test('only Completed, for our invoice, in taka, is paid', () => {
  assert.equal(readPayment({ transactionStatus: 'Initiated', merchantInvoiceNumber: TXN, amount: '500' }, TXN).status, 'pending');
  const other = readPayment({ transactionStatus: 'Completed', merchantInvoiceNumber: '999', amount: '500', trxId: 'T' }, TXN);
  assert.equal(other.status, 'pending');
  assert.match(other.held ?? '', /different invoice/);
  assert.equal(readPayment({ transactionStatus: 'Completed', merchantInvoiceNumber: TXN, amount: '5', currency: 'USD' }, TXN).status, 'pending');
  assert.equal(readPayment({ transactionStatus: 'Completed', merchantInvoiceNumber: TXN, amount: '500.00', trxId: 'T1' }, TXN).status, 'paid');
});

test('a Bangla QR notification needs a fresh, matching signature', () => {
  const secret = 'acquirer-shared-secret';
  const raw = JSON.stringify({ reference: TXN, amount: 500, status: 'success', acquirerRef: 'AQ1' });
  const now = 1_800_000_000;
  const sig = signNotification(secret, now, raw);
  assert.equal(notificationOk(secret, { ts: String(now), sig, raw }, now), 'ok');
  assert.equal(notificationOk(secret, { ts: String(now), sig, raw: raw.replace('500', '5000') }, now), 'bad-signature');
  assert.equal(notificationOk('another-secret', { ts: String(now), sig, raw }, now), 'bad-signature');
  assert.equal(notificationOk(secret, { ts: String(now), sig: 'nope', raw }, now), 'bad-signature');
  assert.equal(notificationOk(secret, { ts: String(now - NOTIFY_SKEW_S - 1), sig: signNotification(secret, now - NOTIFY_SKEW_S - 1, raw), raw }, now), 'stale');
});

async function withServer(fn: (base: string) => Promise<void>): Promise<void> {
  const server = createApp().listen(0);
  try {
    await new Promise((r) => server.once('listening', r));
    await fn(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  } finally {
    server.close();
  }
}

test('the server says which ways to pay it offers', async () => {
  await withServer(async (base) => {
    const res = await fetch(`${base}/api/payments/methods`);
    const body = (await res.json()) as Record<string, string>;
    assert.equal(res.status, 200);
    for (const g of ['sslcommerz', 'bkash', 'banglaqr']) assert.ok(['live', 'test', 'off'].includes(body[g]), `${g}: ${body[g]}`);
  });
});

test('a Bangla QR notification is refused when the server has no acquirer set up', async () => {
  await withServer(async (base) => {
    const res = await fetch(`${base}/api/payments/banglaqr/notify`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    assert.ok(res.status === 503 || res.status === 401, `got ${res.status}`);
  });
});

test("bKash's callback never settles on its own word, and bounces only to the app", async () => {
  await withServer(async (base) => {
    const res = await fetch(`${base}/api/payments/bkash/callback?txn=${TXN}&to=${encodeURIComponent('https://evil.example')}&paymentID=PAY1&status=success`, { redirect: 'manual' });
    assert.equal(res.status, 200);
    assert.match(await res.text(), /href="lineup:\/\/payments\/return\?status=fail&amp;merchantTransactionId=/);
  });
});

// Chrome on Android drops a redirect to an app link that no tap started (SSLCommerz's
// "Please wait" page submits itself), so app links get a page with a button to tap.
test('back from SSLCommerz: an app link gets a page with an Open LineUp button', async () => {
  await withServer(async (base) => {
    const res = await fetch(`${base}/api/payments/return?outcome=success&txn=${TXN}&to=${encodeURIComponent('lineup://payments/return')}`, { method: 'POST', redirect: 'manual' });
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type') ?? '', /text\/html/);
    const html = await res.text();
    assert.match(html, new RegExp(`<a [^>]*href="lineup://payments/return\\?status=success&amp;merchantTransactionId=${TXN}"[^>]*>Open LineUp</a>`));
    assert.match(html, /http-equiv="refresh" content="0;url=lineup:\/\/payments\/return/);
  });
});

test('back from SSLCommerz: a link on this server is still a plain redirect', async () => {
  await withServer(async (base) => {
    const res = await fetch(`${base}/api/payments/return?outcome=cancel&txn=${TXN}&to=${encodeURIComponent(`${base}/done`)}`, { redirect: 'manual' });
    assert.equal(res.status, 303);
    assert.equal(res.headers.get('location'), `${base}/done?status=cancel&merchantTransactionId=${TXN}`);
  });
});

test("a refund goes to v2 refund/payment/transaction with the payment's ids", async () => {
  const b = fakeBkash({
    'auth/grant-token': grant,
    'refund/payment/transaction': () => ({ body: { originalTrxId: 'TRX1', refundTrxId: 'RF1', refundTransactionStatus: 'Completed', refundAmount: '150.00', currency: 'BDT' } }),
  });
  const r = await new Bkash(c, memoryTokenStore(), b.f).refund({ paymentId: 'PAY1', trxId: 'TRX1', amount: 150, reason: "The game didn't fill in time", sku: 'lineup-share' });
  assert.deepEqual(r, { outcome: 'done', ref: 'RF1' });
  const call = b.calls.find((x) => x.path === 'refund/payment/transaction')!;
  assert.deepEqual(call.body, { paymentId: 'PAY1', trxId: 'TRX1', refundAmount: '150.00', sku: 'lineup-share', reason: "The game didn't fill in time" });
  assert.equal(call.headers.get('x-app-key'), 'key');
  assert.equal(call.headers.get('authorization'), 'tok-1');
});

test('bKash refusing a refund is final or worth retrying, by its code', async () => {
  const answer = (code: string, msg: string) =>
    fakeBkash({ 'auth/grant-token': grant, 'refund/payment/transaction': () => ({ status: 400, body: { externalCode: code, errorMessageEn: msg } }) });
  const ask = { paymentId: 'P', trxId: 'T', amount: 1, reason: 'x', sku: 'x' };
  assert.deepEqual(await new Bkash(c, memoryTokenStore(), answer('2072', 'Refund amount not valid').f).refund(ask), { outcome: 'refused', error: 'Refund amount not valid', retry: false });
  assert.deepEqual(await new Bkash(c, memoryTokenStore(), answer('2023', 'Insufficient Balance').f).refund(ask), { outcome: 'refused', error: 'Insufficient Balance', retry: true });
});

test('a refund with no answer throws, so it is never sent twice blind', async () => {
  const f = (async (url: string) => {
    if (String(url).endsWith('auth/grant-token')) return new Response(JSON.stringify(grant().body));
    throw Object.assign(new Error('timed out'), { name: 'TimeoutError' });
  }) as typeof fetch;
  await assert.rejects(new Bkash(c, memoryTokenStore(), f).refund({ paymentId: 'P', trxId: 'T', amount: 1, reason: 'x', sku: 'x' }), /timed out/);
});

test('refund status lists the refunds against a payment', async () => {
  const b = fakeBkash({
    'auth/grant-token': grant,
    'refund/payment/status': () => ({ body: { originalTrxId: 'TRX1', refundTransactions: [{ refundTrxId: 'RF1', refundTransactionStatus: 'Completed', refundAmount: '150.00' }] } }),
  });
  assert.deepEqual(await new Bkash(c, memoryTokenStore(), b.f).refundStatus({ paymentId: 'PAY1', trxId: 'TRX1' }), { state: 'done', ref: 'RF1' });
  assert.deepEqual(b.calls.find((x) => x.path === 'refund/payment/status')!.body, { paymentId: 'PAY1', trxId: 'TRX1' });
  assert.deepEqual(readRefundStatus({ refundTransactions: [] }), { state: 'none' });
  assert.deepEqual(readRefundStatus({ refundTransactions: [{ refundTrxId: 'RF2', refundTransactionStatus: 'Initiated' }] }), { state: 'pending', ref: 'RF2' });
  assert.deepEqual(readRefund({ refundTrxId: 'RF3', refundTransactionStatus: 'Initiated' }), { outcome: 'sent', ref: 'RF3' });
});
