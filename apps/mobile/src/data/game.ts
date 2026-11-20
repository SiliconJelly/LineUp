import type { Booking, Game, GameEvent, GameMode, Match, MatchEvent, Player, PlayerStats, Result, Side } from './types';

/** Pickup convention: one side wears the bibs. */
export const SIDE_NAME: Record<Side, string> = { A: 'Bibs', B: 'Shirts' };
export const SIDE_KIT: Record<Side, string> = { A: '#FF9F43', B: '#EEF2E6' };
export const other = (s: Side): Side => (s === 'A' ? 'B' : 'A');

/** Bibs and Shirts for pickup games, the team's short name for a cup fixture. */
export const sideName = (g: Pick<Game, 'teams'>, side: Side) => g.teams?.[side].short ?? SIDE_NAME[side];
export const sideKit = (g: Pick<Game, 'teams'>, side: Side) => g.teams?.[side].kit ?? SIDE_KIT[side];

/* ---------- Time ---------- */

/** Check-in opens this long before kick-off. */
export const CHECKIN_EARLY_MS = 15 * 60_000;
/** You have to be this close to the pitch to check in. */
export const CHECKIN_RADIUS_M = 250;

/** Start of a booked slot. The turf night runs 6am to 6am, so 1am belongs to tonight. */
export function slotStart(hour: number, now = Date.now()) {
  const d = new Date(now);
  if (d.getHours() < 6) d.setDate(d.getDate() - 1);
  d.setHours(0, 0, 0, 0);
  if (hour < 6) d.setDate(d.getDate() + 1);
  d.setHours(hour);
  return d.getTime();
}

const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** The turf night a moment belongs to, YYYY-MM-DD. Before 6am counts as the night before. */
export function nightKey(ts = Date.now()) {
  const d = new Date(ts);
  if (d.getHours() < 6) d.setDate(d.getDate() - 1);
  return ymd(d);
}

/** A night some days before or after another. */
export function shiftNight(key: string, days: number) {
  const [y, m, d] = key.split('-').map(Number);
  return ymd(new Date(y, m - 1, d + days));
}

export type CheckinWindow = { state: 'early'; opensAt: number } | { state: 'open'; endsAt: number } | { state: 'over' };

export function checkinWindow(b: Booking, now = Date.now()): CheckinWindow {
  const start = slotStart(b.hour, now);
  const end = start + 60 * 60_000;
  if (now < start - CHECKIN_EARLY_MS) return { state: 'early', opensAt: start - CHECKIN_EARLY_MS };
  if (now > end) return { state: 'over' };
  return { state: 'open', endsAt: end };
}

export const clockTime = (t: number) =>
  new Date(t).toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true }).replace(' ', '').toLowerCase();

/** Metres between two points (haversine). */
export function distanceM(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const R = 6_371_000;
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export const distanceLabel = (m: number) => (m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1)} km`);

/* ---------- Clock ---------- */

export const periods = (mode: GameMode) => (mode.kind === 'timed' ? mode.halves : 1);
export const periodMs = (mode: GameMode) => (mode.kind === 'timed' ? mode.halfMin : mode.capMin) * 60_000;
export const playingMin = (mode: GameMode) => (mode.kind === 'timed' ? mode.halves * mode.halfMin : mode.capMin);

export function clockMs(g: Game, now = Date.now()) {
  return g.bankedMs + (g.runningSince != null ? now - g.runningSince : 0);
}

/** 07:42 */
export function mmss(ms: number) {
  const total = Math.max(0, Math.floor(ms / 1000));
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

/** Football minute for an event: 14′, or 20+2′ in added time. */
export function eventMinute(e: Pick<GameEvent, 'period' | 'clockMs'>, mode: GameMode) {
  const len = periodMs(mode) / 60_000;
  const base = (e.period - 1) * len;
  const m = Math.floor(e.clockMs / 60_000) + 1;
  return m > len ? `${base + len}+${m - len}′` : `${base + m}′`;
}

export function periodName(g: Game) {
  if (g.mode.kind === 'race' || g.mode.halves === 1) return 'Match';
  return g.period === 1 ? 'First half' : 'Second half';
}

export function modeLabel(mode: GameMode) {
  if (mode.kind === 'race') return `First to ${mode.target}, ${mode.capMin} min cap`;
  return mode.halves === 2 ? `Two halves of ${mode.halfMin} min` : `${mode.halfMin} min straight`;
}

/* ---------- Score and stats ---------- */

export function score(g: Game): Record<Side, number> {
  const s = { A: 0, B: 0 };
  for (const e of g.events) if (e.type === 'goal' && e.side) s[e.side]++;
  return s;
}

export function sideOf(g: Game, playerId: string): Side | undefined {
  if (g.sides.A.includes(playerId)) return 'A';
  if (g.sides.B.includes(playerId)) return 'B';
  return undefined;
}

export function resultFor(g: Game, side: Side): Result {
  const s = score(g);
  const o = other(side);
  return s[side] > s[o] ? 'W' : s[side] < s[o] ? 'L' : 'D';
}

export interface Line {
  side: Side;
  goals: number;
  assists: number;
  saves: number;
  yellow: number;
  red: number;
  fouls: number;
  ownGoals: number;
  penalties: number;
}

/** Each player's numbers from one game. */
export function lines(g: Game): Record<string, Line> {
  const out: Record<string, Line> = {};
  for (const side of ['A', 'B'] as const)
    for (const id of g.sides[side]) out[id] = { side, goals: 0, assists: 0, saves: 0, yellow: 0, red: 0, fouls: 0, ownGoals: 0, penalties: 0 };
  for (const e of g.events) {
    const l = e.playerId ? out[e.playerId] : undefined;
    if (e.type === 'goal' && e.detail === 'own_goal') {
      // Counts for the other side's score, never as the player's goal.
      if (l) l.ownGoals++;
    } else if (e.type === 'goal') {
      if (l) l.goals++;
      if (l && e.detail === 'penalty') l.penalties++;
      if (e.assistId && out[e.assistId]) out[e.assistId].assists++;
    }
    if (l && e.type === 'foul') l.fouls++;
    if (l && e.type === 'save') l.saves++;
    if (l && e.type === 'yellow') l.yellow++;
    if (l && e.type === 'red') l.red++;
  }
  return out;
}

/**
 * A finished game counts towards stats once both captains confirm the
 * referee's result. Games from before sign-off existed count as they are.
 */
export const counts = (g: Game) => g.status === 'finished' && (g.result === undefined || g.result === 'confirmed');

/** Finished, confirmed games a player was in, oldest first. */
export function gamesFor(playerId: string, games: Record<string, Game>) {
  return Object.values(games)
    .filter((g) => counts(g) && sideOf(g, playerId))
    .sort((a, b) => a.startedAt - b.startedAt);
}

/**
 * Career numbers: what the player brought into LineUp plus every refereed game
 * since. Derived, never stored, so undoing an event or fixing a game is safe.
 */
export function career(p: Player, games: Record<string, Game>): { stats: PlayerStats; form: Result[] } {
  const stats = { ...p.stats };
  const form = [...p.form];
  for (const g of gamesFor(p.id, games)) {
    const side = sideOf(g, p.id)!;
    const l = lines(g)[p.id];
    const r = resultFor(g, side);
    stats.matches++;
    stats.goals += l.goals;
    stats.assists += l.assists;
    if (score(g)[other(side)] === 0) stats.cleanSheets++;
    if (g.bestId === p.id) stats.motm++;
    if (r === 'W') stats.wins++;
    else if (r === 'D') stats.draws++;
    else stats.losses++;
    form.push(r);
  }
  return { stats, form: form.slice(-5) };
}

/** Even sides: sort by rating, then deal them out ABBA so neither side gets both best players. */
export function balance(ids: string[], players: Record<string, Player>): Record<Side, string[]> {
  const sorted = [...ids].sort((a, b) => (players[b]?.stats.rating ?? 0) - (players[a]?.stats.rating ?? 0));
  const sides: Record<Side, string[]> = { A: [], B: [] };
  sorted.forEach((id, i) => sides[i % 4 === 0 || i % 4 === 3 ? 'A' : 'B'].push(id));
  return sides;
}

/**
 * A cup fixture as its referee is running it: the score, the timeline and the
 * minute come from the game. Side A is the home team, B the away team.
 */
export function matchFromGame(m: Match, g: Game, now = Date.now()): Match {
  const s = score(g);
  const len = periodMs(g.mode) / 60_000;
  const teamOf = (side?: Side) => (side === 'B' ? m.awayId : m.homeId);
  const shown: GameEvent['type'][] = ['goal', 'yellow', 'red', 'save', 'kickoff', 'halftime', 'fulltime'];
  const events: MatchEvent[] = g.events
    .filter((e) => shown.includes(e.type))
    .map((e) => ({
      id: e.id,
      minute: (e.period - 1) * len + Math.floor(e.clockMs / 60_000) + 1,
      type: e.type as MatchEvent['type'],
      teamId: teamOf(e.side),
      playerId: e.detail === 'own_goal' ? undefined : e.playerId,
      assistId: e.assistId,
    }));
  const minute = Math.min(m.durationMin, (g.period - 1) * len + Math.floor(clockMs(g, now) / 60_000) + 1);
  return { ...m, homeScore: s.A, awayScore: s.B, events, minute, status: g.status === 'finished' ? 'finished' : 'live', gameId: g.id };
}
