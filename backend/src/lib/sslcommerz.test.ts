import assert from 'node:assert/strict';
import test from 'node:test';
import { initialize, readTransactions, verify, type GatewayConfig } from './sslcommerz.js';
import { payMethodFrom } from './supabase.js';
import { returnDestination } from '../modules/payments/payments.service.js';

const c: GatewayConfig = { storeId: 'lineup0test', storePassword: 'secret@ssl', sandbox: true, publicUrl: 'https://api.lineup.test' };
const TXN = '2611221830001234567';

/** A stand-in for fetch that records the request and answers with `body`. */
function fake(body: unknown, status = 200) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const f = (async (url: string, init?: RequestInit) => {
    calls.push({ url: String(url), init });
    return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  }) as typeof fetch;
  return { f, calls };
}

test('initialize posts the order form-encoded to the sandbox and returns the checkout page', async () => {
  const { f, calls } = fake({ status: 'SUCCESS', GatewayPageURL: 'https://sandbox.sslcommerz.com/EasyCheckOut/abc', sessionkey: 'abc' });
  const r = await initialize(
    c,
    {
      tranId: TXN,
      amount: 500,
      productName: 'LineUp balance top-up',
      category: 'topup',
      customer: { name: 'Rafi', phone: '01711111111' },
      returnUrl: (o) => `https://api.lineup.test/api/payments/return?outcome=${o}`,
      ipnUrl: 'https://api.lineup.test/api/payments/ipn',
    },
    f,
  );
  assert.equal(r.redirectUrl, 'https://sandbox.sslcommerz.com/EasyCheckOut/abc');
  assert.equal(calls[0].url, 'https://sandbox.sslcommerz.com/gwprocess/v4/api.php');
  assert.equal(calls[0].init?.method, 'POST');
  const form = new URLSearchParams(String(calls[0].init?.body));
  assert.equal(form.get('store_id'), 'lineup0test');
  assert.equal(form.get('total_amount'), '500.00');
  assert.equal(form.get('currency'), 'BDT');
  assert.equal(form.get('tran_id'), TXN);
  assert.equal(form.get('success_url'), 'https://api.lineup.test/api/payments/return?outcome=success');
  assert.equal(form.get('cancel_url'), 'https://api.lineup.test/api/payments/return?outcome=cancel');
  assert.equal(form.get('ipn_url'), 'https://api.lineup.test/api/payments/ipn');
  assert.equal(form.get('shipping_method'), 'NO');
});

test('initialize passes on SSLCommerz’s own reason when it refuses', async () => {
  const { f } = fake({ status: 'FAILED', failedreason: 'Store Credential Error Or Store is De-active' });
  await assert.rejects(
    initialize(c, { tranId: TXN, amount: 50, productName: 'x', category: 'x', customer: { name: '', phone: '' }, returnUrl: () => 'u', ipnUrl: 'u' }, f),
    /Store Credential Error/,
  );
});

test('verify asks by tran_id on the live host when sandbox is off', async () => {
  const { f, calls } = fake({ APIConnect: 'DONE', no_of_trans_found: 0, element: [] });
  const v = await verify({ ...c, sandbox: false }, TXN, f);
  assert.equal(v.status, 'pending');
  const u = new URL(calls[0].url);
  assert.equal(u.origin + u.pathname, 'https://securepay.sslcommerz.com/validator/api/merchantTransIDvalidationAPI.php');
  assert.equal(u.searchParams.get('tran_id'), TXN);
  assert.equal(u.searchParams.get('format'), 'json');
});

test('a VALID or VALIDATED attempt means paid, even after a failed one', () => {
  const v = readTransactions(
    {
      APIConnect: 'DONE',
      element: [
        { status: 'FAILED', tran_id: TXN, amount: '500.00', currency_type: 'BDT' },
        { status: 'VALIDATED', tran_id: TXN, val_id: 'V1', amount: '500.00', currency_amount: '500.00', currency_type: 'BDT', card_type: 'BKash', bank_tran_id: 'BT9', risk_level: '0' },
      ],
    },
    TXN,
  );
  assert.deepEqual(v, { status: 'paid', amount: 500, providerRef: 'BT9', method: 'BKash' });
});

test('failed, pending or no attempts are never final', () => {
  assert.equal(readTransactions({ APIConnect: 'DONE', element: [{ status: 'FAILED', tran_id: TXN }] }, TXN).status, 'pending');
  assert.equal(readTransactions({ APIConnect: 'DONE', element: [{ status: 'PENDING', tran_id: TXN }] }, TXN).status, 'pending');
  assert.equal(readTransactions({ APIConnect: 'DONE', no_of_trans_found: 0 } as never, TXN).status, 'pending');
});

test('another payment’s success doesn’t count for this one', () => {
  assert.equal(readTransactions({ APIConnect: 'DONE', element: [{ status: 'VALID', tran_id: '999', amount: '500.00' }] }, TXN).status, 'pending');
});

test('high-risk and non-taka payments are held, not settled', () => {
  const risky = readTransactions({ APIConnect: 'DONE', element: [{ status: 'VALID', tran_id: TXN, amount: '500.00', currency_type: 'BDT', risk_level: '1' }] }, TXN);
  assert.equal(risky.status, 'pending');
  assert.match(risky.held ?? '', /review/);
  const usd = readTransactions({ APIConnect: 'DONE', element: [{ status: 'VALID', tran_id: TXN, amount: '500.00', currency_type: 'USD', currency_amount: '4.10' }] }, TXN);
  assert.equal(usd.status, 'pending');
  assert.match(usd.held ?? '', /USD/);
});

test('a refused status check is an error, not "pending"', () => {
  assert.throws(() => readTransactions({ APIConnect: 'FAILED' }, TXN), /FAILED/);
});

test('card types read as LineUp’s pay methods', () => {
  assert.equal(payMethodFrom('BKash'), 'bKash');
  assert.equal(payMethodFrom('BKASH-BKash'), 'bKash');
  assert.equal(payMethodFrom('NAGAD-Nagad'), 'Nagad');
  assert.equal(payMethodFrom('DBBL Mobile Banking'), 'Rocket');
  assert.equal(payMethodFrom('VISA-Dutch Bangla'), 'Card');
  assert.equal(payMethodFrom('NEXUS'), 'Card');
  assert.equal(payMethodFrom('IBBL'), 'Bank');
  assert.equal(payMethodFrom(''), null);
});

test('the return only bounces to LineUp’s own destinations', () => {
  const origin = 'https://api.lineup.test';
  assert.equal(returnDestination({ outcome: 'success', txn: TXN, to: 'lineup://payments/return', origin }), `lineup://payments/return?status=success&merchantTransactionId=${TXN}`);
  assert.match(returnDestination({ outcome: 'cancel', txn: TXN, to: 'https://evil.example/steal', origin }), /^lineup:\/\/payments\/return\?status=cancel/);
  assert.match(returnDestination({ outcome: 'weird', txn: TXN, to: 'exp://192.168.0.2:8081/--/payments/return', origin }), /^exp:.*status=fail/);
});
