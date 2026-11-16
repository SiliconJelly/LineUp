/**
 * Lets LineUp open wallet apps to pay a vending machine's Bangla QR.
 *
 * Android 11 and up hides other apps from yours unless the manifest names
 * them, so IntentLauncher.openApplication can't find bKash without this.
 * iOS needs any URL scheme LineUp checks with canOpenURL listed in
 * LSApplicationQueriesSchemes.
 *
 * Options: { packages: string[], schemes: string[] }
 */
const { withAndroidManifest, withInfoPlist } = require('expo/config-plugins');

const withWalletApps = (config, { packages = [], schemes = [] } = {}) => {
  config = withAndroidManifest(config, (c) => {
    const manifest = c.modResults.manifest;
    const queries = (manifest.queries = manifest.queries ?? [{}]);
    const q = queries[0];
    const listed = new Set((q.package ?? []).map((p) => p.$['android:name']));
    q.package = [...(q.package ?? []), ...packages.filter((p) => !listed.has(p)).map((p) => ({ $: { 'android:name': p } }))];
    return c;
  });
  config = withInfoPlist(config, (c) => {
    const have = new Set(c.modResults.LSApplicationQueriesSchemes ?? []);
    c.modResults.LSApplicationQueriesSchemes = [...have, ...schemes.filter((s) => !have.has(s))];
    return c;
  });
  return config;
};

module.exports = withWalletApps;
