/**
 * A simplified vector map of Dhaka: rivers, lakes, parks, the main roads and
 * neighbourhood names. Shapes follow the real geography closely enough to
 * orient yourself, without needing a map SDK, an API key or a network
 * connection. Points are [lat, lng].
 */

export type LatLng = { lat: number; lng: number };
type Pt = [number, number];

/** Centre of each neighbourhood people pick at sign-up, used when location is off. */
export const AREA_COORDS: Record<string, LatLng> = {
  Dhanmondi: { lat: 23.7461, lng: 90.3742 },
  Gulshan: { lat: 23.788, lng: 90.415 },
  Banani: { lat: 23.7937, lng: 90.404 },
  Mirpur: { lat: 23.8069, lng: 90.3687 },
  Uttara: { lat: 23.8759, lng: 90.3795 },
  Mohammadpur: { lat: 23.7662, lng: 90.3589 },
  Bashundhara: { lat: 23.8193, lng: 90.44 },
  Kalabagan: { lat: 23.749, lng: 90.383 },
  Shyamoli: { lat: 23.774, lng: 90.366 },
  Tejgaon: { lat: 23.764, lng: 90.399 },
  Hatirjheel: { lat: 23.759, lng: 90.406 },
  Badda: { lat: 23.7806, lng: 90.4265 },
};

/** Roughly the middle of the city. Anyone further than this from it is treated as out of town. */
export const DHAKA_CENTRE: LatLng = { lat: 23.7806, lng: 90.4 };
export const DHAKA_RADIUS_KM = 30;

export const RIVERS: { pts: Pt[]; m: number }[] = [
  // Turag down the west side, becoming the Buriganga in the south
  {
    m: 320,
    pts: [
      [23.9, 90.352], [23.88, 90.357], [23.86, 90.35], [23.84, 90.343], [23.82, 90.34], [23.8, 90.338], [23.785, 90.34],
      [23.77, 90.343], [23.755, 90.345], [23.742, 90.35], [23.732, 90.36], [23.722, 90.372], [23.713, 90.385],
      [23.706, 90.398], [23.702, 90.412], [23.698, 90.428], [23.69, 90.445], [23.68, 90.46],
    ],
  },
  // Balu on the east
  {
    m: 160,
    pts: [[23.9, 90.48], [23.87, 90.485], [23.84, 90.488], [23.81, 90.485], [23.78, 90.49], [23.75, 90.495], [23.72, 90.492], [23.7, 90.5]],
  },
];

export const LAKES: { pts: Pt[]; m: number }[] = [
  // Dhanmondi Lake
  { m: 70, pts: [[23.756, 90.3705], [23.7535, 90.3728], [23.7505, 90.3752], [23.7478, 90.3762], [23.745, 90.3752], [23.7425, 90.3738], [23.7402, 90.3748], [23.739, 90.3775], [23.7385, 90.3805]] },
  // Banani and Gulshan lakes
  { m: 90, pts: [[23.776, 90.4075], [23.781, 90.405], [23.787, 90.404], [23.792, 90.406], [23.7965, 90.41], [23.801, 90.415], [23.806, 90.4185], [23.811, 90.4205]] },
  { m: 90, pts: [[23.77, 90.4215], [23.776, 90.4232], [23.783, 90.424], [23.79, 90.4245], [23.797, 90.4238], [23.803, 90.4225], [23.808, 90.4205]] },
  // Hatirjheel
  { m: 110, pts: [[23.7505, 90.3975], [23.7535, 90.4005], [23.7565, 90.4045], [23.759, 90.409], [23.762, 90.414], [23.7655, 90.418], [23.77, 90.4215]] },
  // Crescent Lake by the Parliament
  { m: 50, pts: [[23.764, 90.3745], [23.7655, 90.3765], [23.766, 90.379], [23.765, 90.3812]] },
];

/** [south, west, north, east] */
export const PARKS: [number, number, number, number][] = [
  [23.759, 90.373, 23.769, 90.3815], // Parliament lawns and Chandrima Udyan
  [23.735, 90.3975, 23.7415, 90.4045], // Ramna Park
  [23.7305, 90.393, 23.7365, 90.3995], // Suhrawardy Udyan
  [23.813, 90.343, 23.8215, 90.353], // Botanical Garden, Mirpur
  [23.818, 90.396, 23.832, 90.408], // Kurmitola golf course
];

export const AIRPORT: [number, number, number, number] = [23.835, 90.392, 23.86, 90.412];

export const ROADS: Pt[][] = [
  // Mirpur Road
  [[23.733, 90.385], [23.7385, 90.383], [23.745, 90.381], [23.751, 90.379], [23.756, 90.377], [23.76, 90.3725], [23.766, 90.369], [23.772, 90.3655], [23.778, 90.36], [23.783, 90.3555], [23.79, 90.3535], [23.798, 90.353], [23.804, 90.356]],
  // Satmasjid Road
  [[23.7395, 90.372], [23.746, 90.37], [23.753, 90.3685], [23.759, 90.3665], [23.765, 90.362]],
  // Kazi Nazrul Islam Avenue and Airport Road
  [[23.7385, 90.3955], [23.745, 90.394], [23.751, 90.393], [23.758, 90.39], [23.765, 90.3895], [23.772, 90.395], [23.778, 90.4], [23.786, 90.4005], [23.793, 90.401], [23.8, 90.403], [23.815, 90.405], [23.83, 90.404], [23.845, 90.401], [23.86, 90.4], [23.875, 90.3995], [23.89, 90.399]],
  // Begum Rokeya Sarani
  [[23.769, 90.383], [23.776, 90.3775], [23.785, 90.3745], [23.795, 90.372], [23.807, 90.369], [23.815, 90.366]],
  // Progoti Sarani
  [[23.748, 90.414], [23.756, 90.4185], [23.764, 90.4215], [23.772, 90.425], [23.78, 90.4262], [23.79, 90.4255], [23.797, 90.424], [23.808, 90.4225], [23.82, 90.4205], [23.83, 90.419]],
  // Gulshan Avenue
  [[23.779, 90.416], [23.786, 90.4155], [23.795, 90.4142], [23.804, 90.413]],
  // Mohakhali to Gulshan 1 and Badda
  [[23.778, 90.4], [23.779, 90.408], [23.78, 90.416], [23.7805, 90.4265]],
  // Manik Mia Avenue
  [[23.76, 90.3725], [23.7605, 90.379], [23.761, 90.385], [23.758, 90.39]],
  // Green Road
  [[23.7395, 90.386], [23.746, 90.387], [23.753, 90.388], [23.758, 90.39]],
  // Tejgaon link road
  [[23.765, 90.3895], [23.764, 90.4], [23.766, 90.41], [23.77, 90.4215]],
  // Kuril to Bashundhara
  [[23.797, 90.424], [23.806, 90.432], [23.815, 90.44], [23.82, 90.452]],
  // Shahbagh to Motijheel
  [[23.7385, 90.3955], [23.736, 90.404], [23.733, 90.412], [23.73, 90.419]],
  // Mirpur 10
  [[23.8069, 90.358], [23.8069, 90.369], [23.807, 90.38]],
];

/** Placed a little off the turfs so names and pins don't collide. */
export const LABELS: { name: string; at: Pt }[] = [
  { name: 'Dhanmondi', at: [23.7418, 90.369] },
  { name: 'Mohammadpur', at: [23.7685, 90.3535] },
  { name: 'Shyamoli', at: [23.7795, 90.3685] },
  { name: 'Agargaon', at: [23.7795, 90.381] },
  { name: 'Tejgaon', at: [23.7705, 90.3935] },
  { name: 'Gulshan', at: [23.789, 90.419] },
  { name: 'Banani', at: [23.7985, 90.4005] },
  { name: 'Badda', at: [23.7785, 90.4335] },
  { name: 'Mirpur', at: [23.8125, 90.364] },
  { name: 'Cantonment', at: [23.8265, 90.388] },
  { name: 'Airport', at: [23.8475, 90.402] },
  { name: 'Uttara', at: [23.8675, 90.386] },
  { name: 'Bashundhara', at: [23.826, 90.4445] },
  { name: 'Motijheel', at: [23.7285, 90.418] },
  { name: 'Old Dhaka', at: [23.716, 90.401] },
];
