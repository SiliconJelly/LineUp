/**
 * app.json is the app's config. This file only adds what depends on the
 * build's environment, so app.json stays the one place to read.
 *
 * Google sign-in on iOS needs the iOS OAuth client's reversed id as a URL
 * scheme. Its config plugin refuses to build without one, so it's added only
 * when EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID is set (per EAS environment). Android
 * needs no plugin: the native module links itself, and Google matches the
 * build by its package name and signing certificate (docs/AUTH.md).
 *
 * Google Maps on Android needs the API key baked into the manifest at build
 * time. On iOS with PROVIDER_GOOGLE, the key is passed as a prop on MapView.
 */
module.exports = ({ config }) => {
  const iosClient = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID ?? '';
  const iosUrlScheme = iosClient ? `com.googleusercontent.apps.${iosClient.replace(/\.apps\.googleusercontent\.com$/, '')}` : '';
  const mapsKey = process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY ?? '';
  return {
    ...config,
    android: {
      ...config.android,
      config: {
        ...config.android?.config,
        ...(mapsKey ? { googleMaps: { apiKey: mapsKey } } : {}),
      },
    },
    ios: {
      ...config.ios,
      config: {
        ...config.ios?.config,
        ...(mapsKey ? { googleMapsApiKey: mapsKey } : {}),
      },
    },
    plugins: [...(config.plugins ?? []), ...(iosUrlScheme ? [['@react-native-google-signin/google-signin', { iosUrlScheme }]] : [])],
  };
};
