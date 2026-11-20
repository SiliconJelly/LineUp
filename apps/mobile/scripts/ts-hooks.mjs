// Lets Node run the app's TypeScript modules directly in tests: resolves the
// "@/..." alias and extensionless relative imports to .ts files. Node strips
// the types itself. Use with: node --import ./scripts/ts-hooks.mjs <test>
import { register } from 'node:module';
import { fileURLToPath } from 'node:url';

register(
  `data:text/javascript,${encodeURIComponent(`
import { statSync } from 'node:fs';
import { dirname, resolve as join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const root = ${JSON.stringify(fileURLToPath(new URL('..', import.meta.url)))};
const isFile = (p) => { try { return statSync(p).isFile(); } catch { return false; } };
export async function resolve(spec, ctx, next) {
  let base = null;
  if (spec.startsWith('@/')) base = join(root, 'src', spec.slice(2));
  else if ((spec.startsWith('./') || spec.startsWith('../')) && ctx.parentURL && ctx.parentURL.endsWith('.ts')) base = join(dirname(fileURLToPath(ctx.parentURL)), spec);
  if (base) for (const ext of ['', '.ts', '/index.ts']) if (isFile(base + ext)) return next(pathToFileURL(base + ext).href, ctx);
  return next(spec, ctx);
}`)}`,
  import.meta.url,
);
