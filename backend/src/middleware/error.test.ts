/**
 * The error shape: our own messages go out as written; anything else becomes
 * plain words plus the request id that finds its log line.
 */
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import express, { type Express } from 'express';
import { errorHandler, HttpError } from './error.js';

async function serve(app: Express, fn: (base: string) => Promise<void>) {
  const server = app.listen(0);
  try {
    await new Promise((r) => server.once('listening', r));
    await fn(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  } finally {
    server.close();
  }
}

function app(): Express {
  const a = express();
  a.use((req, _res, next) => {
    (req as express.Request & { id?: string }).id = 'req-test-1';
    next();
  });
  a.get('/ours', () => {
    throw new HttpError(409, 'That slot was just booked.');
  });
  a.get('/ours-5xx', () => {
    throw new HttpError(503, "Payments aren't set up on this server yet.");
  });
  a.get('/crash', () => {
    throw new Error('connect ECONNREFUSED 10.0.0.5:5432 password=hunter2');
  });
  a.use(errorHandler);
  return a;
}

test('our own errors go out word for word', async () => {
  await serve(app(), async (base) => {
    const res = await fetch(`${base}/ours`);
    assert.equal(res.status, 409);
    assert.deepEqual(await res.json(), { error: 'That slot was just booked.' });
  });
});

test('a deliberate 5xx keeps its words and adds the request id', async () => {
  await serve(app(), async (base) => {
    const res = await fetch(`${base}/ours-5xx`);
    assert.equal(res.status, 503);
    assert.deepEqual(await res.json(), { error: "Payments aren't set up on this server yet.", requestId: 'req-test-1' });
  });
});

test('an unexpected error never shows its text, only plain words and the request id', async () => {
  const quiet = console.error;
  console.error = () => {};
  try {
    await serve(app(), async (base) => {
      const res = await fetch(`${base}/crash`);
      assert.equal(res.status, 500);
      const body = (await res.json()) as { error: string; requestId: string };
      assert.equal(body.error, 'Something went wrong on our side. Try again.');
      assert.equal(body.requestId, 'req-test-1');
      assert.doesNotMatch(JSON.stringify(body), /ECONNREFUSED|hunter2/);
    });
  } finally {
    console.error = quiet;
  }
});
