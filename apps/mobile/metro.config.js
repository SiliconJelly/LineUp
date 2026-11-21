// Metro, configured for the isolated-install monorepo (each project has its own
// node_modules; there is no root one — see docs/MONOREPO.md). The app imports the
// local packages (@lineup/theme, @lineup/shared) from their TS source, resolved
// below. See https://docs.expo.dev/guides/monorepos/
const { getDefaultConfig } = require('expo/metro-config');
const path = require('path');
const fs = require('fs');

const projectRoot = __dirname;
const monorepoRoot = path.resolve(projectRoot, '../..');

const config = getDefaultConfig(projectRoot);

// 1. Watch the packages so changes in packages/* are picked up during bundling.
config.watchFolders = [path.resolve(monorepoRoot, 'packages')];

// 2. Resolve modules from this app's own node_modules (there is no root one).
config.resolver.nodeModulesPaths = [path.resolve(projectRoot, 'node_modules')];

// 3. Resolve the @lineup/* workspace packages to their real folders under
// packages/, so Metro serves their TS source directly regardless of how npm
// hoists or symlinks them (symlink resolution is unreliable on Windows).
const workspacePackages = path.resolve(monorepoRoot, 'packages');
config.resolver.extraNodeModules = new Proxy(
  {},
  {
    get(_target, name) {
      if (typeof name === 'string' && name.startsWith('@lineup/')) {
        const dir = path.join(workspacePackages, name.slice('@lineup/'.length));
        if (fs.existsSync(dir)) return dir;
      }
      return path.join(projectRoot, 'node_modules', String(name));
    },
  },
);

module.exports = config;
