import { AREA_COORDS, DHAKA_CENTRE, DHAKA_RADIUS_KM, type LatLng } from './dhaka';
import { distanceM, slotStart } from './game';
import type { Format, Lobby, Player, Position, Team, Turf } from './types';

/* ---------- Places ---------- */

export const areaCoords = (area: string): LatLng => AREA_COORDS[area] ?? AREA_COORDS.Dhanmondi;

/** How far around you LineUp looks for turfs and games. */
export const NEARBY_KM = 30;

/** The neighbourhood a spot is in, near enough: the closest one we know. */
export const nearestArea = (p: LatLng) =>
  Object.entries(AREA_COORDS)
    .map(([name, c]) => ({ name, m: distanceM(p, c) }))
    .sort((a, b) => a.m - b.m)[0].name;

/** Turfs within reach of a spot, nearest first. */
export const turfsNear = (turfs: Record<string, Turf>, here: LatLng, km = NEARBY_KM) =>
  Object.values(turfs)
    .map((turf) => ({ turf, m: distanceM(here, turf.coords) }))
    .filter((t) => t.m / 1000 <= km)
    .sort((a, b) => a.m - b.m);

export const outsideDhaka = (p: LatLng) => distanceM(p, DHAKA_CENTRE) / 1000 > DHAKA_RADIUS_KM;

const hash = (s: string) => [...s].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7);

/** A steady point near someone's area, so people in one neighbourhood don't stack on one spot. */
function scatter(id: string, around: LatLng, minDeg: number, spreadDeg: number): LatLng {
  const h = hash(id);
  const angle = ((h % 360) * Math.PI) / 180;
  const r = minDeg + (((h >>> 9) % 100) / 100) * spreadDeg;
  return { lat: around.lat + Math.sin(angle) * r, lng: around.lng + Math.cos(angle) * r };
}

/** Players share their area, not their address. This is roughly where they are. */
export const playerSpot = (p: Player) => scatter(p.id, areaCoords(p.area), 0.002, 0.006);
export const teamSpot = (t: Team) => scatter(t.id, areaCoords(t.area), 0.001, 0.003);

export const metres = (a: LatLng, b: LatLng) => distanceM(a, b);

/** Walk if it's close, otherwise a ride at Dhaka evening speeds. */
export function travel(m: number) {
  if (m <= 1200) return `${Math.max(2, Math.round(m / 80))} min walk`;
  return `${Math.round((m / 1000 / 14) * 60) + 3} min ride`;
}

/* ---------- Time ---------- */

const HOUR = 60 * 60_000;
/** You can still join a game up to this long after kick-off. */
const LATE_JOIN_MS = 20 * 60_000;

export const minutesUntil = (hour: number, now = Date.now()) => Math.round((slotStart(hour, now) - now) / 60_000);
export const slotJoinable = (hour: number, now = Date.now()) => now < slotStart(hour, now) + LATE_JOIN_MS;
export const slotOver = (hour: number, now = Date.now()) => now >= slotStart(hour, now) + HOUR;

/* ---------- Games and slots ---------- */

export const spotsLeft = (l: Lobby) => Math.max(0, l.needed - (l.joinedIds.length - 1));
export const filled = (l: Lobby) => l.size - spotsLeft(l);

/** Still taking players: spots left and not started too long ago. Booked games keep filling. */
export const lobbyOpen = (l: Lobby, now = Date.now()) => spotsLeft(l) > 0 && slotJoinable(l.hour, now);

/** Tonight's slots nobody has: open at the turf and no open game holding them. */
export function freeSlots(t: Turf, lobbies: Lobby[], now = Date.now()) {
  const held = new Set(lobbies.filter((l) => l.turfId === t.id && l.status !== 'booked' && !slotOver(l.hour, now)).map((l) => l.hour));
  return t.slots.filter((s) => s.status === 'open' && !held.has(s.hour) && slotJoinable(s.hour, now)).map((s) => s.hour);
}

export type TurfState =
  | { kind: 'mine'; hour: number }
  | { kind: 'game'; games: Lobby[] }
  | { kind: 'empty'; free: number[] }
  | { kind: 'full' };

/** What matters most about a turf tonight, in the order a player cares. */
export function turfState(t: Turf, lobbies: Lobby[], me: string, now = Date.now()): TurfState {
  const mine = t.slots.find((s) => s.status === 'mine' && !slotOver(s.hour, now));
  if (mine) return { kind: 'mine', hour: mine.hour };
  const hosting = lobbies.find((l) => l.turfId === t.id && l.hostId === me && l.status !== 'booked' && !slotOver(l.hour, now));
  if (hosting) return { kind: 'mine', hour: hosting.hour };
  const games = lobbies.filter((l) => l.turfId === t.id && lobbyOpen(l, now)).sort((a, b) => minutesUntil(a.hour, now) - minutesUntil(b.hour, now));
  if (games.length) return { kind: 'game', games };
  const free = freeSlots(t, lobbies, now);
  return free.length ? { kind: 'empty', free } : { kind: 'full' };
}

/* ---------- Matching ---------- */

export type GameMatch = { lobby: Lobby; turf: Turf; m: number; needsYou: boolean };

/**
 * Open games for someone playing alone, best first. Close and soon matters
 * most, and a game short of your position jumps the queue.
 */
export function rankGames(
  lobbies: Lobby[],
  turfs: Record<string, Turf>,
  here: LatLng,
  me: { id: string; position?: Position | 'any' },
  radiusKm: number,
  now = Date.now(),
): GameMatch[] {
  return lobbies
    .filter((l) => lobbyOpen(l, now) && l.hostId !== me.id && !l.joinedIds.includes(me.id) && turfs[l.turfId])
    .map((lobby) => {
      const turf = turfs[lobby.turfId];
      const m = distanceM(here, turf.coords);
      const wants = lobby.wants ?? [];
      const needsYou = !!me.position && me.position !== 'any' && wants.includes(me.position);
      const mismatch = wants.length > 0 && !needsYou && me.position !== 'any';
      const hours = Math.max(0, minutesUntil(lobby.hour, now)) / 60;
      const score = m / 1000 + hours * 0.6 + (needsYou ? -1.5 : 0) + (mismatch ? 1 : 0);
      return { lobby, turf, m, needsYou, score };
    })
    .filter((g) => g.m / 1000 <= radiusKm)
    .sort((a, b) => a.score - b.score)
    .map(({ score: _score, ...g }) => g);
}

/** The nearest free slot, soonest first, for "start your own". */
export function bestFreeSlot(turfs: Record<string, Turf>, lobbies: Lobby[], here: LatLng, radiusKm: number, now = Date.now()) {
  let best: { turf: Turf; hour: number; m: number; score: number } | null = null;
  for (const turf of Object.values(turfs)) {
    const m = distanceM(here, turf.coords);
    if (m / 1000 > radiusKm) continue;
    for (const hour of freeSlots(turf, lobbies, now)) {
      const score = m / 1000 + (Math.max(0, minutesUntil(hour, now)) / 60) * 0.4;
      if (!best || score < best.score) best = { turf, hour, m, score };
    }
  }
  return best;
}

/** Why this player suits you. Shown so matches feel earned. */
export function fit(me: Player, other: Player) {
  const sharedDays = other.availability.filter((d) => me.availability.includes(d));
  const reasons: string[] = [];
  if (sharedDays.length) reasons.push(`Free ${sharedDays.join(' and ')}, like you`);
  if (other.area === me.area) reasons.push(`Plays around ${other.area}`);
  if (other.stats.reliability >= 90) reasons.push(`Turns up ${other.stats.reliability}% of the time`);
  if (me.lookingFor === 'players' && other.lookingFor === 'team') reasons.push('Looking for a team');
  const score = sharedDays.length * 2 + (other.area === me.area ? 2 : 0) + (other.lookingFor === 'team' ? 1 : 0) + other.stats.reliability / 50;
  return { reasons, score };
}

export const today = (now = Date.now()) => new Date(now).toLocaleDateString('en-US', { weekday: 'short' });
export const freeTonight = (p: Player, now = Date.now()) => p.availability.includes(today(now));

/* ---------- Search ---------- */

const POSITION_WORDS: Record<Position, string[]> = {
  GK: ['gk', 'keeper', 'goalkeeper', 'goalie'],
  DEF: ['def', 'defender', 'defence', 'defense', 'back', 'centre-back', 'full-back'],
  MID: ['mid', 'midfield', 'midfielder'],
  FWD: ['fwd', 'forward', 'striker', 'winger', 'attack', 'attacker'],
};

/** Positions a search term refers to, so "keeper" finds goalkeepers and games short of one. */
export function positionsIn(q: string): Position[] {
  const words = q.toLowerCase().split(/\s+/);
  return (Object.keys(POSITION_WORDS) as Position[]).filter((p) => POSITION_WORDS[p].some((w) => words.some((x) => x.length >= 3 && w.startsWith(x))));
}

export const matches = (q: string, ...fields: (string | undefined)[]) => {
  const needle = q.trim().toLowerCase();
  return !!needle && fields.some((f) => f?.toLowerCase().includes(needle));
};

/** Players on the pitch for a format, both sides. */
export const formatSize = (f: Format) => Number(f[0]) * 2;
