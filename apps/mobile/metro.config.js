// Metro, configured for the Turborepo/npm-workspaces monorepo so the app can
// import the workspace packages (@lineup/theme, @lineup/sdk, …) from their TS
// source. Watches the repo root (where the packages live) and resolves modules
// from both this app's and the root node_modules. See
// https://docs.expo.dev/guides/monorepos/
const { getDefaultConfig } = require('expo/metro-config');
const path = require('path');
const fs = require('fs');

const projectRoot = __dirname;
const monorepoRoot = path.resolve(projectRoot, '../..');

const config = getDefaultConfig(projectRoot);

// 1. Watch the whole monorepo so changes in packages/* are picked up.
config.watchFolders = [monorepoRoot];

// 2. Resolve modules from this app first, then the hoisted root node_modules.
config.resolver.nodeModulesPaths = [
  path.resolve(projectRoot, 'node_modules'),
  path.resolve(monorepoRoot, 'node_modules'),
];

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
