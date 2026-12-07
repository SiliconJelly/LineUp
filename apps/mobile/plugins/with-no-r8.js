/**
 * Turns off R8 (code shrinking) in Android release builds.
 *
 * SDK 58's template turns it on by default, and R8 strips WorkManager's
 * WorkDatabase that Room creates by reflection, so release builds crash on launch
 * ("Failed to create an instance of class androidx.work.impl.WorkDatabase").
 * shortcut: costs APK size; re-enable once keep rules cover every reflective library.
 */
const { withGradleProperties } = require('expo/config-plugins');

const withNoR8 = (config) =>
  withGradleProperties(config, (c) => {
    const key = 'android.enableMinifyInReleaseBuilds';
    c.modResults = c.modResults.filter((p) => !(p.type === 'property' && p.key === key));
    c.modResults.push({ type: 'property', key, value: 'false' });
    return c;
  });

module.exports = withNoR8;
