import assert from 'node:assert/strict';
import test from 'node:test';
import { initialize, readRefund, readRefundStatus, readTransactions, refund, refundStatus, verify, type GatewayConfig } from './sslcommerz.js';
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

test("initialize passes on SSLCommerz's own reason when it refuses", async () => {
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

// The shape the sandbox actually returned on 2026-12-22 (gw_version 4): one flat record, no `element`
// list, and empty strings, not missing fields, for currency_type and currency_amount.
test('a single flat record from the status check is read, and empty currency fields mean taka', () => {
  const v = readTransactions(
    {
      status: 'VALID', tran_id: TXN, val_id: 'VAL1', amount: '2600.00', store_amount: '2470.00', currency: 'BDT',
      bank_tran_id: 'BANK1', card_type: 'NAGAD-Nagad', currency_type: '', currency_amount: '', currency_rate: '',
      risk_title: 'Safe', risk_level: '0', APIConnect: 'DONE', validated_on: '', gw_version: 4,
    } as never,
    TXN,
  );
  assert.deepEqual(v, { status: 'paid', amount: 2600, providerRef: 'BANK1', method: 'NAGAD-Nagad' });
  assert.equal(readTransactions({ APIConnect: 'DONE', status: 'FAILED', tran_id: TXN, amount: '2600.00' } as never, TXN).status, 'pending');
  assert.equal(readTransactions({ APIConnect: 'DONE', status: 'VALID', tran_id: '999', amount: '2600.00' } as never, TXN).status, 'pending');
});

test("another payment's success doesn't count for this one", () => {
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

test("card types read as LineUp's pay methods", () => {
  assert.equal(payMethodFrom('BKash'), 'bKash');
  assert.equal(payMethodFrom('BKASH-BKash'), 'bKash');
  assert.equal(payMethodFrom('NAGAD-Nagad'), 'Nagad');
  assert.equal(payMethodFrom('DBBL Mobile Banking'), 'Rocket');
  assert.equal(payMethodFrom('VISA-Dutch Bangla'), 'Card');
  assert.equal(payMethodFrom('NEXUS'), 'Card');
  assert.equal(payMethodFrom('IBBL'), 'Bank');
  assert.equal(payMethodFrom(''), null);
});

test("the return only bounces to LineUp's own destinations", () => {
  const origin = 'https://api.lineup.test';
  assert.equal(returnDestination({ outcome: 'success', txn: TXN, to: 'lineup://payments/return', origin }), `lineup://payments/return?status=success&merchantTransactionId=${TXN}`);
  assert.match(returnDestination({ outcome: 'cancel', txn: TXN, to: 'https://evil.example/steal', origin }), /^lineup:\/\/payments\/return\?status=cancel/);
  assert.match(returnDestination({ outcome: 'weird', txn: TXN, to: 'exp://192.168.0.2:8081/--/payments/return', origin }), /^exp:.*status=fail/);
});

test('a refund is asked for by bank_tran_id, with our unique refund id', async () => {
  const { f, calls } = fake({ APIConnect: 'DONE', bank_tran_id: 'BT9', trans_id: TXN, refund_ref_id: '59bd63fea5455', status: 'success', errorReason: '' });
  const r = await refund(c, { bankTranId: 'BT9', amount: 150, remarks: "The game didn't fill in time", refId: 'refund-1', refundTransId: `R${TXN}` }, f);
  assert.deepEqual(r, { outcome: 'sent', ref: '59bd63fea5455' });
  const u = new URL(calls[0].url);
  assert.equal(u.origin + u.pathname, 'https://sandbox.sslcommerz.com/validator/api/merchantTransIDvalidationAPI.php');
  assert.equal(u.searchParams.get('bank_tran_id'), 'BT9');
  assert.equal(u.searchParams.get('refund_trans_id'), `R${TXN}`);
  assert.equal(u.searchParams.get('refund_amount'), '150.00');
  assert.equal(u.searchParams.get('refund_remarks'), "The game didn't fill in time");
  assert.equal(u.searchParams.get('refe_id'), 'refund-1');
  assert.equal(u.searchParams.get('store_id'), 'lineup0test');
  assert.equal(u.searchParams.get('format'), 'json');
});

test('a refund already under way counts as sent, never as a reason to send again', () => {
  assert.deepEqual(readRefund({ APIConnect: 'DONE', status: 'processing', refund_ref_id: 'R1' }), { outcome: 'sent', ref: 'R1' });
  assert.deepEqual(readRefund({ APIConnect: 'DONE', status: 'processing' }), { outcome: 'sent', ref: undefined });
});

test('a refused refund says why, and whether asking again can help', () => {
  assert.deepEqual(readRefund({ APIConnect: 'DONE', status: 'failed', errorReason: 'Refund amount exceeds' }), { outcome: 'refused', error: 'Refund amount exceeds', retry: false });
  const auth = readRefund({ APIConnect: 'FAILED' });
  assert.equal(auth.outcome === 'refused' && auth.retry, true);
  const bad = readRefund({ APIConnect: 'INVALID_REQUEST' });
  assert.equal(bad.outcome === 'refused' && bad.retry, false);
});

test('a refund that got no answer is an error, not a refusal', async () => {
  const { f } = fake({}, 502);
  await assert.rejects(refund(c, { bankTranId: 'BT9', amount: 150, remarks: 'x', refId: 'r', refundTransId: 'R1' }, f), /502/);
});

test('refund status is asked by refund_ref_id and reads refunded, processing and cancelled', async () => {
  const { f, calls } = fake({ APIConnect: 'DONE', bank_tran_id: 'BT9', refund_ref_id: 'R1', status: 'refunded', refunded_on: '2026-11-24 10:00:00' });
  assert.deepEqual(await refundStatus({ ...c, sandbox: false }, 'R1', f), { state: 'done', ref: 'R1' });
  const u = new URL(calls[0].url);
  assert.equal(u.origin, 'https://securepay.sslcommerz.com');
  assert.equal(u.searchParams.get('refund_ref_id'), 'R1');
  assert.equal(readRefundStatus({ APIConnect: 'DONE', status: 'processing', refund_ref_id: 'R1' }).state, 'pending');
  assert.equal(readRefundStatus({ APIConnect: 'DONE', status: 'cancelled', refund_ref_id: 'R1' }).state, 'cancelled');
  assert.throws(() => readRefundStatus({ APIConnect: 'INACTIVE' }), /INACTIVE/);
});
