/**
 * Web fallback: react-native-maps has no web build, so the Play tab's map
 * stays the custom SVG map on web. This re-exports it under the same name
 * the native file uses, so play.tsx imports one component name and the
 * platform resolver picks the right file.
 */
export { NearbyMap as GoogleMap } from './map';
