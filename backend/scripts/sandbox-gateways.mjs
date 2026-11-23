/**
 * Checks the real payment gateways' sandboxes, through this backend's own
 * API, against the Supabase project in backend/.env.
 *
 *   npm run sandbox:gateways -- --yes          automatic checks only
 *   npm run sandbox:gateways -- --yes --pay    then waits while you pay in a browser
 *   npm run sandbox:gateways -- --yes --pay --refund   then gives each paid one back through the gateway's refund API
 *
 * Unlike smoke:hosted (which strips gateway keys and runs them in test mode),
 * this keeps SSLCOMMERZ_* and BKASH_* from backend/.env, so every checkout and
 * every status check is a real call to the gateway's sandbox. A gateway
 * without keys is skipped. LINEUP_DEV_SETTLE is forced off: only the gateway's
 * own answer can settle anything here.
 *
 * Automatic: the checkout opens on the gateway; its status check says not paid;
 * a forged IPN, a forged return and a forged bKash callback each settle nothing.
 * With --pay: it prints each checkout link and waits (10 minutes) while you pay
 * with the sandbox's test card or wallet. Your browser comes back to this
 * server (PUBLIC_URL, or this machine if PUBLIC_URL isn't https), which asks the
 * gateway and settles. Then it checks the top-up is credited exactly once, and
 * stays that way after the IPN, the return and verify are all repeated.
 * With --refund as well: each payment that was paid is refunded through the
 * gateway's own refund API (src/lib/sslcommerz.ts refund / bkash.ts refund),
 * then asked about with its refund status call. Without --pay nothing was paid,
 * so it only prints what it would send.
 *
 * It makes one throwaway account (smoke-sandbox-*@lineup.test) and removes it,
 * with its payments, at the end, also on failure.
 */
import { createClient } from '@supabase/supabase-js';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';

if (existsSync(new URL('../.env', import.meta.url))) process.loadEnvFile(new URL('../.env', import.meta.url));
if (!process.argv.includes('--yes')) {
  console.error('This writes a test account and payments to the Supabase project in backend/.env, then removes them. Run with --yes.');
  process.exit(2);
}
const PAY = process.argv.includes('--pay');
const REFUND = process.argv.includes('--refund');
const URL_ = process.env.SUPABASE_URL;
const SECRET = process.env.SUPABASE_SECRET_KEY;
if (!URL_ || !SECRET) {
  console.error('Set SUPABASE_URL and SUPABASE_SECRET_KEY in backend/.env.');
  process.exit(2);
}
if (process.env.SSLCOMMERZ_SANDBOX === 'false') {
  console.error('SSLCOMMERZ_SANDBOX is "false": this would take real money. It only runs against the sandbox.');
  process.exit(2);
}
if (process.env.BKASH_APP_KEY && !/sandbox/.test(process.env.BKASH_BASE_URL ?? 'sandbox')) {
  console.error('BKASH_BASE_URL isn’t bKash’s sandbox: this would take real money. It only runs against the sandbox.');
  process.exit(2);
}
const hasSsl = !!(process.env.SSLCOMMERZ_STORE_ID && process.env.SSLCOMMERZ_STORE_PASSWORD);
const hasBkash = !!(process.env.BKASH_APP_KEY && process.env.BKASH_APP_SECRET && process.env.BKASH_USERNAME && process.env.BKASH_PASSWORD);
if (!hasSsl && !hasBkash) {
  console.error('No gateway keys in backend/.env (SSLCOMMERZ_STORE_ID/PASSWORD or BKASH_*): nothing to check.');
  process.exit(2);
}

// Only the gateway's answer settles anything in this run.
process.env.LINEUP_DEV_SETTLE = '';
if (process.env.NODE_ENV === 'production') process.env.NODE_ENV = 'development';
// The browser comes back to PUBLIC_URL. A tunnel (https) reaches this server on PORT; otherwise this machine.
const tunnel = /^https:\/\//.test(process.env.PUBLIC_URL ?? '');
const port = tunnel ? Number(process.env.PORT || 8080) : 0;
// Only failures from the in-process server; this script prints its own results.
process.env.LOG_LEVEL ??= 'error';
const { createApp } = await import('../src/app.ts');
const server = createApp().listen(port);
await new Promise((r, j) => server.once('listening', r).once('error', j));
const BASE = `http://127.0.0.1:${server.address().port}`;
if (!tunnel) process.env.PUBLIC_URL = BASE;
// env.ts read PUBLIC_URL at import; set it there too.
const { env } = await import('../src/config/env.ts');
if (!tunnel) env.publicUrl = BASE;
console.log(`Gateway sandboxes against ${new URL(URL_).host}; the browser comes back to ${env.publicUrl}\n`);

const admin = createClient(URL_, SECRET, { auth: { persistSession: false, autoRefreshToken: false } });

let passed = 0;
let failed = 0;
function ok(name, cond, detail) {
  if (cond) {
    passed++;
    console.log(`✓ ${name}`);
  } else {
    failed++;
    console.log(`✗ ${name}${detail === undefined ? '' : `\n    ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`}`);
  }
}

async function call(token, method, path, body, query) {
  const qs = query ? `?${new URLSearchParams(query)}` : '';
  const hasBody = method !== 'GET' && method !== 'DELETE';
  const res = await fetch(`${BASE}${path}${qs}`, {
    method,
    headers: { ...(hasBody ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: hasBody ? JSON.stringify(body ?? {}) : undefined,
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}
/** What SSLCommerz posts to the IPN URL: form-encoded. */
async function ipn(fields) {
  const res = await fetch(`${BASE}/api/payments/ipn`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields).toString() });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}
async function back(path) {
  const res = await fetch(`${BASE}${path}`, { redirect: 'manual' });
  return { status: res.status, location: res.headers.get('location') ?? '' };
}

const EMAIL = `smoke-sandbox-${randomBytes(3).toString('hex')}@lineup.test`;
const PASSWORD = 'smoke-Test-2026!';
let uid = null;
const rowsFor = async (txn) => {
  const p = (await admin.from('payments').select('id, status, provider, method, provider_txn_id').eq('merchant_txn_id', txn).single()).data;
  const n = p ? ((await admin.from('wallet_ledger').select('id').eq('payment_id', p.id)).data?.length ?? 0) : 0;
  return { payment: p, credits: n };
};
const balance = async () => ((await admin.from('wallet_ledger').select('amount').eq('profile_id', uid)).data ?? []).reduce((a, r) => a + r.amount, 0);

async function waitPaid(token, txn, label) {
  const until = Date.now() + 10 * 60_000;
  while (Date.now() < until) {
    const v = await call(token, 'GET', '/api/payments/verify', undefined, { merchantTransactionId: txn });
    if (v.body.status === 'paid') return v.body;
    if (v.body.held) return v.body;
    await new Promise((r) => setTimeout(r, 4000));
  }
  console.log(`  (gave up waiting for the ${label} payment after 10 minutes)`);
  return null;
}

try {
  const made = await admin.auth.admin.createUser({ email: EMAIL, password: PASSWORD, email_confirm: true });
  if (made.error) throw new Error(`Couldn't make ${EMAIL}: ${made.error.message}`);
  uid = made.data.user.id;
  const s = await call(null, 'POST', '/api/auth/email/signin', { email: EMAIL, password: PASSWORD });
  const token = s.body.session?.access_token;
  ok('a throwaway player signs in', s.status === 200 && !!token, s.body);
  const onb = await call(token, 'POST', '/api/auth/onboarding', { role: 'player', name: 'Sandbox Player', area: 'Mirpur', position: 'MID', availability: ['Fri'] });
  ok('and onboards', onb.status === 200, onb.body);

  const offered = await call(null, 'GET', '/api/payments/methods');
  ok('the server offers the gateways with keys as live', (!hasSsl || offered.body.sslcommerz === 'live') && (!hasBkash || offered.body.bkash === 'live'), offered.body);

  const toPay = [];
  const paidOnes = [];

  /* ---------- SSLCommerz ---------- */
  if (!hasSsl) console.log('- SSLCommerz: no keys in backend/.env, skipped');
  else {
    const init = await call(token, 'POST', '/api/payments/initiate', { amount: 200, purpose: 'Top up', order: { purpose: 'topup' }, customer: { name: 'Sandbox Player', phone: '01700000000' } });
    const txn = init.body.merchantTransactionId;
    let host = '';
    try {
      host = new URL(init.body.redirectUrl).host;
    } catch {}
    ok('sslcommerz: a real sandbox checkout opens', init.status === 200 && init.body.mode === 'gateway' && host === 'sandbox.sslcommerz.com', init.body);
    if (txn) {
      const r0 = await rowsFor(txn);
      ok('sslcommerz: recorded as SSLCommerz’s, pending', r0.payment?.provider === 'sslcommerz' && r0.payment?.status === 'pending', r0.payment);
      const v0 = await call(token, 'GET', '/api/payments/verify', undefined, { merchantTransactionId: txn });
      ok('sslcommerz: the sandbox’s status check says not paid yet', v0.status === 200 && v0.body.mode === 'gateway' && v0.body.status === 'pending', v0.body);
      const v0test = await call(token, 'GET', '/api/payments/verify', undefined, { merchantTransactionId: txn, test: '1' });
      ok('sslcommerz: asking for test mode doesn’t settle a real checkout', v0test.body.status === 'pending', v0test.body);
      const forged = await ipn({ tran_id: txn, status: 'VALID', amount: '200.00', currency: 'BDT', val_id: 'FORGED', bank_tran_id: 'FORGED' });
      ok('sslcommerz: a forged IPN is checked with the sandbox, and settles nothing', forged.status === 200 && forged.body.status === 'pending', forged.body);
      const ret = await back(`/api/payments/return?outcome=success&txn=${txn}&to=${encodeURIComponent('lineup://payments/return')}`);
      ok('sslcommerz: a forged “success” return bounces to the app', ret.status === 303 && ret.location.startsWith('lineup://payments/return?status=success'), ret);
      const r1 = await rowsFor(txn);
      ok('sslcommerz: and still nothing is credited', r1.payment?.status === 'pending' && r1.credits === 0, r1);
      toPay.push({ gateway: 'sslcommerz', txn, url: init.body.redirectUrl, amount: 200 });
    }
  }

  /* ---------- bKash ---------- */
  if (!hasBkash) console.log('- bKash: no keys in backend/.env, skipped');
  else {
    const bk = await call(token, 'POST', '/api/payments/bkash/initiate', { amount: 150, purpose: 'Top up', order: { purpose: 'topup' }, customer: { phone: '01770618575' } });
    const txn = bk.body.merchantTransactionId;
    ok('bkash: a real sandbox checkout opens (token granted, payment created)', bk.status === 200 && bk.body.mode === 'gateway' && /^https:\/\//.test(bk.body.redirectUrl ?? ''), bk.body);
    if (txn && bk.body.mode === 'gateway') {
      const r0 = await rowsFor(txn);
      const ref = (await admin.from('payments').select('gateway_ref').eq('merchant_txn_id', txn).single()).data?.gateway_ref;
      ok('bkash: recorded as bKash’s, with bKash’s payment id', r0.payment?.provider === 'bkash' && !!ref, { ...r0.payment, ref });
      const tok = (await admin.from('gateway_tokens').select('gateway').eq('gateway', 'bkash').maybeSingle()).data;
      ok('bkash: its token is kept for the next payment', !!tok, tok);
      const v0 = await call(token, 'GET', '/api/payments/verify', undefined, { merchantTransactionId: txn });
      ok('bkash: the sandbox’s status check says not paid yet', v0.status === 200 && v0.body.status === 'pending', v0.body);
      const wrong = await back(`/api/payments/bkash/callback?txn=${txn}&paymentID=TR0011FORGED&status=success`);
      ok('bkash: a callback for another payment id is refused', wrong.status === 303 && /status=fail/.test(wrong.location), wrong);
      const early = await back(`/api/payments/bkash/callback?txn=${txn}&paymentID=${ref}&status=success`);
      ok('bkash: a “success” callback before the wallet approved it fails', early.status === 303 && /status=fail/.test(early.location), early);
      const r1 = await rowsFor(txn);
      ok('bkash: and nothing is credited', r1.payment?.status === 'pending' && r1.credits === 0, r1);
      // An unapproved payment can't be executed later, so --pay opens a fresh one.
      if (PAY) {
        const again = await call(token, 'POST', '/api/payments/bkash/initiate', { amount: 150, purpose: 'Top up', order: { purpose: 'topup' }, customer: { phone: '01770618575' } });
        if (again.body.mode === 'gateway') toPay.push({ gateway: 'bkash', txn: again.body.merchantTransactionId, url: again.body.redirectUrl, amount: 150 });
      }
    }
  }

  /* ---------- --pay: a person pays in a browser ---------- */
  if (PAY && toPay.length) {
    console.log('\nPay each of these in a browser on this machine (it waits up to 10 minutes each):');
    for (const p of toPay) {
      console.log(`\n  ${p.gateway}, ৳${p.amount}:\n  ${p.url}`);
      if (p.gateway === 'sslcommerz') console.log('  Sandbox: pick a test card (e.g. VISA 4111 1111 1111 1111, any future expiry, any CVV) or a mobile wallet; OTP 111111 if asked.');
      if (p.gateway === 'bkash') console.log('  Sandbox wallet: 01770618575, OTP 123456, PIN 12121 (bKash’s published test account).');
      const before = await balance();
      const paid = await waitPaid(token, p.txn, p.gateway);
      ok(`${p.gateway}: the sandbox says it’s paid, and the server recorded it`, paid?.status === 'paid', paid);
      if (paid?.status !== 'paid') continue;
      const r = await rowsFor(p.txn);
      ok(`${p.gateway}: credited ৳${p.amount} once, with the gateway’s reference`, r.payment?.status === 'paid' && r.credits === 1 && (await balance()) === before + p.amount && !!r.payment?.provider_txn_id, { ...r, balance: await balance() });
      // Everything at once, as a slow IPN, a reopened app and a retrying gateway would.
      await Promise.all([
        call(token, 'GET', '/api/payments/verify', undefined, { merchantTransactionId: p.txn }),
        call(token, 'GET', '/api/payments/verify', undefined, { merchantTransactionId: p.txn }),
        p.gateway === 'sslcommerz' ? ipn({ tran_id: p.txn, status: 'VALID' }) : Promise.resolve(),
        p.gateway === 'sslcommerz' ? ipn({ tran_id: p.txn, status: 'VALID' }) : Promise.resolve(),
        p.gateway === 'sslcommerz' ? back(`/api/payments/return?outcome=success&txn=${p.txn}`) : Promise.resolve(),
      ]);
      const r2 = await rowsFor(p.txn);
      ok(`${p.gateway}: confirmed again from every side at once, still credited once`, r2.credits === 1 && (await balance()) === before + p.amount, { ...r2, balance: await balance() });
      paidOnes.push(p);
    }
  } else if (toPay.length) {
    console.log('\n(Run with --pay to pay these in a browser and check they settle once.)');
  }

  /* ---------- --refund: give the paid ones back through the gateway ---------- */
  if (REFUND) {
    const { gatewayConfig, refund, refundStatus } = await import('../src/lib/sslcommerz.ts');
    const { Bkash, bkashConfig } = await import('../src/lib/bkash.ts');
    if (!paidOnes.length) {
      console.log('\n--refund: nothing was paid in this run (add --pay), so nothing is refunded. It would send:');
      for (const p of toPay) {
        console.log(
          p.gateway === 'sslcommerz'
            ? `  sslcommerz: merchantTransIDvalidationAPI.php?bank_tran_id=<the payment's>&refund_trans_id=R${p.txn}&refund_amount=${p.amount}.00&refund_remarks=…&refe_id=…`
            : `  bkash: refund/payment/transaction { paymentId: <the payment's>, trxId: <the payment's>, refundAmount: "${p.amount}.00", sku: "lineup-share", reason: "…" }`,
        );
      }
    }
    for (const p of paidOnes) {
      const row = (await admin.from('payments').select('provider_txn_id, gateway_ref, amount').eq('merchant_txn_id', p.txn).single()).data;
      if (p.gateway === 'sslcommerz') {
        const sent = await refund(gatewayConfig(), { bankTranId: row.provider_txn_id, amount: row.amount, remarks: 'LineUp sandbox check', refId: `sandbox-${p.txn}`, refundTransId: `R${p.txn}` });
        ok('sslcommerz: the sandbox takes the refund', sent.outcome === 'sent' || sent.outcome === 'done', sent);
        const again = await refund(gatewayConfig(), { bankTranId: row.provider_txn_id, amount: row.amount, remarks: 'LineUp sandbox check', refId: `sandbox-${p.txn}`, refundTransId: `R${p.txn}` });
        ok('sslcommerz: asking twice is “already under way”, not a second refund', again.outcome === 'sent' || again.outcome === 'refused', again);
        if (sent.ref) {
          const st = await refundStatus(gatewayConfig(), sent.ref);
          ok('sslcommerz: its refund status answers (refunded or processing)', st.state === 'done' || st.state === 'pending', st);
        }
      } else {
        const client = new Bkash(bkashConfig());
        const sent = await client.refund({ paymentId: row.gateway_ref, trxId: row.provider_txn_id, amount: row.amount, reason: 'LineUp sandbox check', sku: 'lineup-share' });
        ok('bkash: the sandbox takes the refund', sent.outcome === 'sent' || sent.outcome === 'done', sent);
        const st = await client.refundStatus({ paymentId: row.gateway_ref, trxId: row.provider_txn_id });
        ok('bkash: its refund status lists it', st.state === 'done' || st.state === 'pending', st);
      }
    }
  }
} catch (e) {
  failed++;
  console.log(`✗ the run stopped: ${e instanceof Error ? e.stack : e}`);
} finally {
  if (uid) {
    await admin.from('payments').delete().eq('profile_id', uid);
    const r = await admin.auth.admin.deleteUser(uid);
    if (r.error) console.log(`  (couldn't remove ${EMAIL}: ${r.error.message})`);
  }
  server.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
