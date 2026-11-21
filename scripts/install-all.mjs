// Installs every project in the monorepo into its OWN node_modules, in
// dependency order (leaves first), so the local file: links resolve. There is
// no root node_modules and no workspace hoisting — each project is standalone
// (see docs/MONOREPO.md). Run from the repo root: `npm run install:all`.
//
// We spawn `npm install` with cwd set to each project rather than using
// `npm install --prefix <dir>`, because --prefix (with the root as cwd) makes
// npm add the root package as a spurious `file:..` dependency of the target.
//
// Pass `ci` (or set CI=1) to use `npm ci` instead — the reproducible,
// lockfile-driven install CI runs.
import { execSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const cmd = process.argv[2] === 'ci' || process.env.CI === '1' || process.env.CI === 'true' ? 'npm ci' : 'npm install';

// Leaves (no local deps) first, then consumers, then the apps and backend.
const projects = [
  'packages/config',
  'packages/shared',
  'packages/theme',
  'packages/sdk',
  'apps/mobile',
  'apps/web',
  'backend',
];

for (const p of projects) {
  const cwd = resolve(root, p);
  console.log(`\n=== ${cmd} (${p}) ===`);
  execSync(cmd, { cwd, stdio: 'inherit' });
}
console.log('\nAll projects installed.');
