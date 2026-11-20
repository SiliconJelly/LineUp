import { useId } from 'react';
import Svg, { Circle, ClipPath, Defs, Ellipse, G, LinearGradient, Path, RadialGradient, Stop } from 'react-native-svg';

/**
 * A match ball that looks like one: the 32 panels of a real ball (12 black
 * pentagons, 20 white hexagons) laid out in 3D, curved over the sphere,
 * lit from the top left, with a soft shadow and, optionally, a volt orbit
 * ring passing behind and in front of it. Geometry is computed once.
 */

type V = [number, number, number];
const norm = (v: V): V => {
  const l = Math.hypot(v[0], v[1], v[2]);
  return [v[0] / l, v[1] / l, v[2] / l];
};
const mix = (a: V, b: V, t: number): V => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

// An icosahedron: its 12 vertices are the centres of the ball's pentagons.
const P = (1 + Math.sqrt(5)) / 2;
const ICO: V[] = (
  [
    [-1, P, 0], [1, P, 0], [-1, -P, 0], [1, -P, 0],
    [0, -1, P], [0, 1, P], [0, -1, -P], [0, 1, -P],
    [P, 0, -1], [P, 0, 1], [-P, 0, -1], [-P, 0, 1],
  ] as V[]
).map(norm);
const EDGE = Math.min(...ICO.slice(1).map((v) => Math.hypot(v[0] - ICO[0][0], v[1] - ICO[0][1], v[2] - ICO[0][2])));
const neighbours = ICO.map((v, i) =>
  ICO.map((w, j) => ({ w, j })).filter(({ w, j }) => j !== i && Math.abs(Math.hypot(v[0] - w[0], v[1] - w[1], v[2] - w[2]) - EDGE) < 1e-6),
);

/** Each pentagon's corners: a third of the way along each edge to a neighbour, in order around the centre. */
const PENTAGONS: V[][] = ICO.map((v, i) => {
  const ref = norm(cross(v, neighbours[i][0].w));
  const ref2 = cross(v, ref);
  return neighbours[i]
    .map(({ w }) => mix(v, w, 1 / 3))
    .sort((a, b) => Math.atan2(dot(a, ref2), dot(a, ref)) - Math.atan2(dot(b, ref2), dot(b, ref)));
});

/** Every seam: the pentagons' edges, and the edges between hexagons (the middle third of each icosahedron edge). */
const SEAMS: [V, V][] = [
  ...PENTAGONS.flatMap((poly) => poly.map((p, k) => [p, poly[(k + 1) % poly.length]] as [V, V])),
  ...ICO.flatMap((v, i) => neighbours[i].filter(({ j }) => j > i).map(({ w }) => [mix(v, w, 1 / 3), mix(v, w, 2 / 3)] as [V, V])),
];

/** Turns the ball so a pentagon faces you a little off centre, the way balls are photographed. */
function rotate(v: V): V {
  const ax = 0.42;
  const ay = -0.55;
  const az = 0.25;
  let [x, y, z] = v;
  [y, z] = [y * Math.cos(ax) - z * Math.sin(ax), y * Math.sin(ax) + z * Math.cos(ax)];
  [x, z] = [x * Math.cos(ay) + z * Math.sin(ay), -x * Math.sin(ay) + z * Math.cos(ay)];
  [x, y] = [x * Math.cos(az) - y * Math.sin(az), x * Math.sin(az) + y * Math.cos(az)];
  return [x, y, z];
}

/** Onto the picture: points on the far side are pinned to the outline, which clips panels at the edge. */
function project(v: V): [number, number, number] {
  const [x, y, z] = rotate(norm(v));
  if (z >= 0) return [x, -y, z];
  const l = Math.hypot(x, y) || 1;
  return [x / l, -y / l, z];
}

/** A curved edge: the great-circle arc between two points, as SVG line segments. */
function arc(a: V, b: V, steps = 8) {
  return Array.from({ length: steps + 1 }, (_, s) => project(mix(a, b, s / steps)));
}

const fmt = (n: number) => (Math.round(n * 1000) / 1000).toString();

const PANEL_PATHS = PENTAGONS.map((poly) => {
  const pts = poly.flatMap((p, k) => arc(p, poly[(k + 1) % poly.length]).slice(0, -1));
  const facing = project(norm(poly.reduce((s, p) => [s[0] + p[0], s[1] + p[1], s[2] + p[2]] as V, [0, 0, 0])))[2];
  if (pts.every((p) => p[2] < 0)) return null;
  return { d: `M${pts.map((p) => `${fmt(p[0])} ${fmt(p[1])}`).join('L')}Z`, facing };
}).filter((x): x is { d: string; facing: number } => !!x);

const SEAM_PATH = SEAMS.map(([a, b]) => {
  const pts = arc(a, b, 6);
  if (pts.every((p) => p[2] < 0.02)) return '';
  // Only the visible part of a seam.
  const vis = pts.filter((p) => p[2] >= 0.02);
  if (vis.length < 2) return '';
  return `M${vis.map((p) => `${fmt(p[0])} ${fmt(p[1])}`).join('L')}`;
}).join('');

/**
 * `ring` is the orbit's colour: volt on dark tiles, near-black on volt ones,
 * with a lighter `glint` where the light catches it.
 */
export function Ball3D({ size = 96, orbit = false, ring = '#C6F432', glint = '#F2FFB8' }: { size?: number; orbit?: boolean; ring?: string; glint?: string }) {
  const id = `b${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const ringColor = ring;
  // The ring needs room on both sides; the ball shrinks to fit inside the same box.
  const r = orbit ? 0.8 : 0.92;
  return (
    <Svg width={size} height={size} viewBox="-1.2 -1.2 2.4 2.4" aria-hidden pointerEvents="none">
      <Defs>
        <RadialGradient id={`${id}w`} cx="38%" cy="32%" r="75%">
          <Stop offset="0" stopColor="#FFFFFF" />
          <Stop offset="0.55" stopColor="#ECEFF1" />
          <Stop offset="0.85" stopColor="#B9C1C7" />
          <Stop offset="1" stopColor="#7E878F" />
        </RadialGradient>
        <RadialGradient id={`${id}p`} cx="35%" cy="30%" r="80%">
          <Stop offset="0" stopColor="#3A4046" />
          <Stop offset="0.6" stopColor="#15181B" />
          <Stop offset="1" stopColor="#050607" />
        </RadialGradient>
        <RadialGradient id={`${id}s`} cx="50%" cy="50%" r="50%">
          <Stop offset="0" stopColor="#000000" stopOpacity={0.45} />
          <Stop offset="1" stopColor="#000000" stopOpacity={0} />
        </RadialGradient>
        <RadialGradient id={`${id}l`} cx="35%" cy="28%" r="70%">
          <Stop offset="0" stopColor="#FFFFFF" stopOpacity={0.55} />
          <Stop offset="0.35" stopColor="#FFFFFF" stopOpacity={0} />
          <Stop offset="0.8" stopColor="#000000" stopOpacity={0} />
          <Stop offset="1" stopColor="#000000" stopOpacity={0.35} />
        </RadialGradient>
        <LinearGradient id={`${id}r`} x1="0" y1="0" x2="1" y2="0">
          <Stop offset="0" stopColor={ringColor} stopOpacity={0} />
          <Stop offset="0.25" stopColor={ringColor} stopOpacity={1} />
          <Stop offset="0.75" stopColor={glint} stopOpacity={1} />
          <Stop offset="1" stopColor={ringColor} stopOpacity={0.2} />
        </LinearGradient>
        <ClipPath id={`${id}c`}>
          <Circle cx={0} cy={0} r={1} />
        </ClipPath>
      </Defs>

      {/* Contact shadow */}
      <Ellipse cx={0.05} cy={r + 0.12} rx={r * 0.8} ry={r * 0.16} fill={`url(#${id}s)`} />

      {orbit ? (
        <G transform="rotate(-18)">
          <Ellipse cx={0} cy={0} rx={1.12} ry={0.36} fill="none" stroke={ringColor} strokeOpacity={0.35} strokeWidth={0.05} />
        </G>
      ) : null}

      <G transform={`scale(${r})`}>
        <Circle cx={0} cy={0} r={1} fill={`url(#${id}w)`} />
        <G clipPath={`url(#${id}c)`}>
          {PANEL_PATHS.map((p, i) => (
            <Path key={i} d={p.d} fill={`url(#${id}p)`} />
          ))}
          <Path d={SEAM_PATH} fill="none" stroke="#2A3036" strokeOpacity={0.55} strokeWidth={0.022} strokeLinejoin="round" />
        </G>
        <Circle cx={0} cy={0} r={1} fill={`url(#${id}l)`} />
        <Ellipse cx={0} cy={0} rx={0.26} ry={0.15} fill="#FFFFFF" fillOpacity={0.5} transform="translate(-0.36 -0.44) rotate(-30)" />
        <Circle cx={0} cy={0} r={0.995} fill="none" stroke="#000000" strokeOpacity={0.25} strokeWidth={0.02} />
      </G>

      {orbit ? (
        <G transform="rotate(-18)">
          {/* The front half of the ring, over the ball, with a glow under it. */}
          <Path d="M -1.12 0 A 1.12 0.36 0 0 0 1.12 0" fill="none" stroke={ringColor} strokeOpacity={0.35} strokeWidth={0.16} strokeLinecap="round" />
          <Path d="M -1.12 0 A 1.12 0.36 0 0 0 1.12 0" fill="none" stroke={`url(#${id}r)`} strokeWidth={0.07} strokeLinecap="round" />
        </G>
      ) : null}
    </Svg>
  );
}
