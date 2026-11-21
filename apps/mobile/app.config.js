/**
 * app.json is the app's config. This file only adds what depends on the
 * build's environment, so app.json stays the one place to read.
 *
 * Google sign-in on iOS needs the iOS OAuth client's reversed id as a URL
 * scheme. Its config plugin refuses to build without one, so it's added only
 * when EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID is set (per EAS environment). Android
 * needs no plugin: the native module links itself, and Google matches the
 * build by its package name and signing certificate (docs/AUTH.md).
 */
module.exports = ({ config }) => {
  const iosClient = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID ?? '';
  // 1234-abcd.apps.googleusercontent.com → com.googleusercontent.apps.1234-abcd
  const iosUrlScheme = iosClient ? `com.googleusercontent.apps.${iosClient.replace(/\.apps\.googleusercontent\.com$/, '')}` : '';
  return {
    ...config,
    plugins: [...(config.plugins ?? []), ...(iosUrlScheme ? [['@react-native-google-signin/google-signin', { iosUrlScheme }]] : [])],
  };
};
