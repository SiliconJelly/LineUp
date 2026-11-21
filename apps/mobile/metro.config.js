// Default Expo Metro config. The app is self-contained now (it owns its theme
// and types under src/); there are no shared workspace packages to resolve.
const { getDefaultConfig } = require('expo/metro-config');

module.exports = getDefaultConfig(__dirname);
