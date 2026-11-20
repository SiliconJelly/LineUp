// Metro, configured for the Turborepo/npm-workspaces monorepo so the app can
// import the workspace packages (@lineup/theme, @lineup/sdk, …) from their TS
// source. Watches the repo root (where the packages live) and resolves modules
// from both this app's and the root node_modules. See
// https://docs.expo.dev/guides/monorepos/
const { getDefaultConfig } = require('expo/metro-config');
const path = require('path');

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

module.exports = config;
