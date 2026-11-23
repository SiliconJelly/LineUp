/**
 * Runs the scheduled jobs once, in this process, against the Supabase
 * project in backend/.env, the same way POST /api/jobs/<name> does on the
 * deployed server (and records each run in `jobs`).
 *
 *   npm run jobs -- --yes                   tick, refunds, reconcile, payouts
 *   npm run jobs -- --yes refunds           one of them
 *   npm run jobs -- --status                last runs only, changes nothing
 *
 * Needs SUPABASE_URL, the publishable key and SUPABASE_SECRET_KEY, and
 * migration 011 on that project. These change real data (refunds give
 * points back), hence --yes.
 */
import { existsSync } from 'node:fs';

if (existsSync(new URL('../.env', import.meta.url))) process.loadEnvFile(new URL('../.env', import.meta.url));
const args = process.argv.slice(2);
const statusOnly = args.includes('--status');
if (!statusOnly && !args.includes('--yes')) {
  console.error('This runs the jobs against the Supabase project in backend/.env (refunds give real points back). Run with --yes, or --status to only look.');
  process.exit(2);
}
if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SECRET_KEY) {
  console.error('Set SUPABASE_URL and SUPABASE_SECRET_KEY in backend/.env.');
  process.exit(2);
}

const { JOBS } = await import('../src/modules/jobs/jobs.schema.ts');
const { jobStatus, runJob } = await import('../src/modules/jobs/jobs.service.ts');
const names = Object.keys(JOBS);
const asked = args.filter((a) => !a.startsWith('--'));
const unknown = asked.filter((a) => !names.includes(a));
if (unknown.length) {
  console.error(`No job called ${unknown.join(', ')}. Jobs: ${names.join(', ')}.`);
  process.exit(2);
}
console.log(`Jobs against ${new URL(process.env.SUPABASE_URL).host}\n`);

let failed = 0;
if (!statusOnly) {
  for (const name of asked.length ? asked : names) {
    try {
      const r = await runJob(name);
      console.log(`✓ ${name} (${r.ms} ms) ${JSON.stringify(r.result)}`);
    } catch (e) {
      failed++;
      console.log(`✗ ${name}: ${e instanceof Error ? e.message : e}`);
    }
  }
  console.log('');
}
const status = await jobStatus().catch((e) => {
  const behind = /public\.jobs|schema cache/.test(e.message);
  console.error(behind ? 'This project doesn’t have the jobs table yet: apply backend/supabase/migrations/20261123000011_jobs.sql first.' : e.message);
  process.exit(2);
});
for (const j of status) {
  const last = j.lastOkAt ? `last worked ${j.lastOkAt}` : 'never worked';
  console.log(`${j.late ? '!' : ' '} ${j.name.padEnd(10)} every ${j.everyMinutes} min, ${last}, ${j.runs} runs, ${j.failures} failed${j.lastError ? `; last error: ${j.lastError}` : ''}`);
}
process.exit(failed ? 1 : 0);
