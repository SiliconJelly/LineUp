/**
 * Google Maps custom styles matching the Floodlit dark and light palettes.
 * Used by react-native-maps MapView's customMapStyle prop on native.
 */

export const darkMapStyle = [
  { elementType: 'geometry', stylers: [{ color: '#131715' }] },
  { elementType: 'labels.text.fill', stylers: [{ color: '#939D91' }] },
  { elementType: 'labels.text.stroke', stylers: [{ color: '#0B0D0C' }] },
  { featureType: 'administrative', elementType: 'geometry', stylers: [{ visibility: 'off' }] },
  { featureType: 'poi', stylers: [{ visibility: 'off' }] },
  { featureType: 'poi.park', elementType: 'geometry', stylers: [{ color: '#16281C' }, { visibility: 'on' }] },
  { featureType: 'poi.park', elementType: 'labels', stylers: [{ visibility: 'off' }] },
  { featureType: 'road', elementType: 'geometry', stylers: [{ color: '#272E29' }] },
  { featureType: 'road', elementType: 'geometry.stroke', stylers: [{ color: '#0B0D0C' }] },
  { featureType: 'road', elementType: 'labels', stylers: [{ visibility: 'off' }] },
  { featureType: 'road.highway', elementType: 'geometry', stylers: [{ color: '#272E29' }] },
  { featureType: 'road.highway', elementType: 'geometry.stroke', stylers: [{ color: '#0B0D0C' }] },
  { featureType: 'transit', stylers: [{ visibility: 'off' }] },
  { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#17324A' }] },
  { featureType: 'water', elementType: 'labels', stylers: [{ visibility: 'off' }] },
  { featureType: 'landscape.man_made', elementType: 'geometry', stylers: [{ color: '#131715' }] },
  { featureType: 'landscape.natural', elementType: 'geometry', stylers: [{ color: '#131715' }] },
];

export const lightMapStyle = [
  { elementType: 'geometry', stylers: [{ color: '#ECEFE6' }] },
  { elementType: 'labels.text.fill', stylers: [{ color: '#5B6356' }] },
  { elementType: 'labels.text.stroke', stylers: [{ color: '#F4F6EF' }] },
  { featureType: 'administrative', elementType: 'geometry', stylers: [{ visibility: 'off' }] },
  { featureType: 'poi', stylers: [{ visibility: 'off' }] },
  { featureType: 'poi.park', elementType: 'geometry', stylers: [{ color: '#D6EFD0' }, { visibility: 'on' }] },
  { featureType: 'poi.park', elementType: 'labels', stylers: [{ visibility: 'off' }] },
  { featureType: 'road', elementType: 'geometry', stylers: [{ color: '#FFFFFF' }] },
  { featureType: 'road', elementType: 'geometry.stroke', stylers: [{ color: '#D6DBCD' }] },
  { featureType: 'road', elementType: 'labels', stylers: [{ visibility: 'off' }] },
  { featureType: 'road.highway', elementType: 'geometry', stylers: [{ color: '#FFFFFF' }] },
  { featureType: 'road.highway', elementType: 'geometry.stroke', stylers: [{ color: '#D6DBCD' }] },
  { featureType: 'transit', stylers: [{ visibility: 'off' }] },
  { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#CFE3F2' }] },
  { featureType: 'water', elementType: 'labels', stylers: [{ visibility: 'off' }] },
  { featureType: 'landscape.man_made', elementType: 'geometry', stylers: [{ color: '#ECEFE6' }] },
  { featureType: 'landscape.natural', elementType: 'geometry', stylers: [{ color: '#ECEFE6' }] },
];
