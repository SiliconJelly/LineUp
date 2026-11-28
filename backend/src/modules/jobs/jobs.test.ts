import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import test from 'node:test';

// env.ts reads process.env once, when it's first imported: set the secret first.
process.env.CRON_SECRET = 'test-cron-secret-0123456789';
const { createApp } = await import('../../app.js');
const { jobParam } = await import('./jobs.schema.js');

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

test("jobs refuse a caller without the scheduler's secret", async () => {
  await withServer(async (base) => {
    for (const headers of [{}, { Authorization: 'Bearer nope' }, { Authorization: 'test-cron-secret-0123456789' }] as Record<string, string>[]) {
      const res = await fetch(`${base}/api/jobs/tick`, { method: 'POST', headers });
      assert.equal(res.status, 401);
      assert.equal(((await res.json()) as { error: string }).error, "Send the scheduler's secret.");
    }
    const list = await fetch(`${base}/api/jobs`);
    assert.equal(list.status, 401);
  });
});

test("a player's sign-in token isn't the scheduler's secret", async () => {
  await withServer(async (base) => {
    const res = await fetch(`${base}/api/jobs/refunds`, { headers: { Authorization: 'Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4In0.x' } });
    assert.equal(res.status, 401);
  });
});

test("with the secret but no database, a job says why it can't run", async () => {
  await withServer(async (base) => {
    const res = await fetch(`${base}/api/jobs/tick`, { method: 'POST', headers: { Authorization: 'Bearer test-cron-secret-0123456789' } });
    assert.equal(res.status, 503);
    assert.match(((await res.json()) as { error: string }).error, /no database/);
  });
});

test('health says whether jobs can run', async () => {
  await withServer(async (base) => {
    const body = (await (await fetch(`${base}/health`)).json()) as { jobs: unknown };
    assert.equal(body.jobs, true);
  });
});

test('only the known jobs can be named', () => {
  for (const job of ['tick', 'refunds', 'reconcile', 'payouts']) assert.equal(jobParam.safeParse({ job }).success, true);
  for (const job of ['', 'drop_table', 'TICK', '../world']) assert.equal(jobParam.safeParse({ job }).success, false);
});
