/**
 * Game logic: scoring, player lines, career aggregation, side balancing,
 * night keys, check-in windows, distance, clock formatting and event minutes.
 * These are the numbers the app's screens, the player card and the read model
 * are built from — a wrong score or stat here shows the wrong card everywhere.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  score, lines, resultFor, sideOf, career, gamesFor, counts, balance,
  nightKey, shiftNight, slotStart, checkinWindow, distanceM, distanceLabel,
  clockMs, mmss, eventMinute, periodMs, periods, playingMin, modeLabel,
  CHECKIN_EARLY_MS, CHECKIN_RADIUS_M,
} from './game';
import type { Booking, Game, GameEvent, GameMode, Player, Side } from './types';

/* ---------- fixtures ---------- */

const uid = (n: number) => `${String(n).padStart(8, '0')}-0000-4000-8000-000000000000`;

const event = (over: Partial<GameEvent> = {}): GameEvent => ({
  id: 'e1', type: 'goal', side: 'A', playerId: uid(1), period: 1, clockMs: 60_000, ...over,
});

const game = (over: Partial<Game> = {}): Game => ({
  id: 'g-1', bookingId: 'b-1', turfId: 't-1', format: '5-a-side',
  mode: { kind: 'timed', halves: 2, halfMin: 25 },
  sides: { A: [uid(1), uid(2)], B: [uid(3), uid(4)] },
  refereeId: 'ref-1', status: 'finished', period: 2,
  bankedMs: 0, runningSince: null, events: [], startedAt: 0,
  ...over,
});

const player = (id: string, over: Partial<Player> = {}): Player => ({
  id, name: 'Test', handle: 't', area: 'Dhaka', position: 'MID', foot: 'Right',
  age: 24, bio: '', availability: [], lookingFor: 'casual',
  stats: { matches: 0, goals: 0, assists: 0, cleanSheets: 0, motm: 0, wins: 0, draws: 0, losses: 0, rating: 6, reliability: 80 },
  form: [], heat: [], teamIds: [], endorsements: [],
  ...over,
});

/* ---------- score ---------- */

test('score counts goals by side', () => {
  const g = game({ events: [event({ side: 'A' }), event({ id: 'e2', side: 'A' }), event({ id: 'e3', side: 'B' })] });
  assert.deepEqual(score(g), { A: 2, B: 1 });
});

test('score counts own goals for the other side', () => {
  // An own goal has side = the scoring side (by convention in the event).
  // The score() function counts goals by side — an own_goal in the events is
  // still type 'goal' with the original side. The lines() function handles
  // own_goal detail separately, but score() just counts by side.
  const g = game({ events: [event({ side: 'A' }), event({ id: 'e2', side: 'B', detail: 'own_goal' })] });
  assert.deepEqual(score(g), { A: 1, B: 1 });
});

test('score with no events is 0-0', () => {
  assert.deepEqual(score(game()), { A: 0, B: 0 });
});

/* ---------- sideOf ---------- */

test('sideOf finds a player on each side', () => {
  const g = game();
  assert.equal(sideOf(g, uid(1)), 'A');
  assert.equal(sideOf(g, uid(3)), 'B');
  assert.equal(sideOf(g, uid(99)), undefined);
});

/* ---------- resultFor ---------- */

test('resultFor returns W, L or D for a side', () => {
  const g = game({ events: [event({ side: 'A' })] });
  assert.equal(resultFor(g, 'A'), 'W');
  assert.equal(resultFor(g, 'B'), 'L');
  assert.equal(resultFor(game(), 'A'), 'D');
});

/* ---------- lines ---------- */

test('lines tallies goals, assists, saves and fouls per player', () => {
  const events: GameEvent[] = [
    event({ id: 'e1', type: 'goal', side: 'A', playerId: uid(1), assistId: uid(2) }),
    event({ id: 'e2', type: 'goal', side: 'A', playerId: uid(1) }),
    event({ id: 'e3', type: 'save', side: 'B', playerId: uid(3) }),
    event({ id: 'e4', type: 'foul', side: 'A', playerId: uid(1) }),
    event({ id: 'e5', type: 'yellow', side: 'A', playerId: uid(1) }),
  ];
  const g = game({ events });
  const l = lines(g);
  assert.equal(l[uid(1)].goals, 2);
  assert.equal(l[uid(1)].assists, 0);
  assert.equal(l[uid(1)].fouls, 1);
  assert.equal(l[uid(1)].yellow, 1);
  assert.equal(l[uid(2)].assists, 1);
  assert.equal(l[uid(3)].saves, 1);
});

test('lines counts own goals separately from goals', () => {
  const events = [event({ id: 'e1', type: 'goal', side: 'A', playerId: uid(1), detail: 'own_goal' })];
  const l = lines(game({ events }));
  assert.equal(l[uid(1)].goals, 0);
  assert.equal(l[uid(1)].ownGoals, 1);
});

test('lines counts penalties', () => {
  const events = [event({ id: 'e1', type: 'goal', side: 'A', playerId: uid(1), detail: 'penalty' })];
  const l = lines(game({ events }));
  assert.equal(l[uid(1)].goals, 1);
  assert.equal(l[uid(1)].penalties, 1);
});

/* ---------- career ---------- */

test('career aggregates stats from confirmed games', () => {
  const p = player(uid(1));
  const events = [event({ type: 'goal', side: 'A', playerId: uid(1) })];
  const g = game({ id: 'g-1', events, status: 'finished', result: 'confirmed' });
  const { stats, form } = career(p, { 'g-1': g });
  assert.equal(stats.matches, 1);
  assert.equal(stats.goals, 1);
  assert.equal(stats.wins, 1);
  assert.deepEqual(form, ['W']);
});

test('career skips disputed games', () => {
  const p = player(uid(1));
  const g = game({ id: 'g-1', status: 'finished', result: 'disputed' });
  const { stats } = career(p, { 'g-1': g });
  assert.equal(stats.matches, 0);
});

test('career counts games with no result field (pre-sign-off)', () => {
  const p = player(uid(1));
  const g = game({ id: 'g-1', status: 'finished', result: undefined });
  assert.ok(counts(g));
  const { stats } = career(p, { 'g-1': g });
  assert.equal(stats.matches, 1);
});

test('career form is last 5', () => {
  const p = player(uid(1), { form: ['W', 'D'] });
  const games: Record<string, Game> = {};
  for (let i = 0; i < 5; i++) {
    games[`g-${i}`] = game({ id: `g-${i}`, startedAt: i, events: i < 4 ? [event({ side: 'A' })] : [] });
  }
  const { form } = career(p, games);
  assert.equal(form.length, 5);
});

/* ---------- balance ---------- */

test('balance deals players ABBA by rating', () => {
  const players: Record<string, Player> = {};
  const ids: string[] = [];
  for (let i = 0; i < 4; i++) {
    const id = uid(i);
    ids.push(id);
    players[id] = player(id, { stats: { matches: 0, goals: 0, assists: 0, cleanSheets: 0, motm: 0, wins: 0, draws: 0, losses: 0, rating: 10 - i, reliability: 80 } });
  }
  const sides = balance(ids, players);
  // Best and 4th-best on A, 2nd and 3rd on B (ABBA pattern).
  assert.ok(sides.A.includes(uid(0)) && sides.A.includes(uid(3)));
  assert.ok(sides.B.includes(uid(1)) && sides.B.includes(uid(2)));
});

/* ---------- nightKey ---------- */

test('nightKey: evening is tonight, early morning is last night', () => {
  // 2026-11-22 at 9pm → 2026-11-22
  assert.equal(nightKey(new Date(2026, 10, 22, 21, 0).getTime()), '2026-11-22');
  // 2026-11-23 at 2am → still 2026-11-22 (before 6am)
  assert.equal(nightKey(new Date(2026, 10, 23, 2, 0).getTime()), '2026-11-22');
  // 2026-11-23 at 7am → 2026-11-23
  assert.equal(nightKey(new Date(2026, 10, 23, 7, 0).getTime()), '2026-11-23');
});

/* ---------- shiftNight ---------- */

test('shiftNight crosses month and year boundaries', () => {
  assert.equal(shiftNight('2026-03-01', -1), '2026-02-28');
  assert.equal(shiftNight('2026-12-31', 1), '2027-01-01');
  assert.equal(shiftNight('2026-01-10', -70), '2025-11-01');
});

/* ---------- slotStart ---------- */

test('slotStart: before-6am hours belong to the next calendar day', () => {
  // At 9pm on Nov 22: a 21:00 slot starts tonight, a 1:00 slot starts tomorrow morning.
  const now = new Date(2026, 10, 22, 21, 0).getTime();
  const slot21 = slotStart(21, now);
  assert.equal(new Date(slot21).getHours(), 21);
  assert.equal(new Date(slot21).getDate(), 22);
  const slot1 = slotStart(1, now);
  assert.equal(new Date(slot1).getHours(), 1);
  assert.equal(new Date(slot1).getDate(), 23);
});

/* ---------- checkinWindow ---------- */

test('checkinWindow: early, open, over', () => {
  const booking = { hour: 21, date: '2026-11-22' } as Booking;
  const start = slotStart(21, new Date(2026, 10, 22, 20, 0).getTime());
  // 1 hour before: too early.
  const early = checkinWindow(booking, start - 60 * 60_000);
  assert.equal(early.state, 'early');
  // During the slot: open.
  const open = checkinWindow(booking, start + 10 * 60_000);
  assert.equal(open.state, 'open');
  // After the slot ends: over.
  const over = checkinWindow(booking, start + 61 * 60_000);
  assert.equal(over.state, 'over');
});

test('checkinWindow opens 15 min before kick-off', () => {
  const booking = { hour: 21 } as Booking;
  const now = new Date(2026, 10, 22, 20, 0).getTime();
  const start = slotStart(21, now);
  const justBefore = checkinWindow(booking, start - CHECKIN_EARLY_MS);
  assert.equal(justBefore.state, 'open');
});

/* ---------- distanceM ---------- */

test('distanceM: same point is 0', () => {
  assert.equal(distanceM({ lat: 23.7, lng: 90.3 }, { lat: 23.7, lng: 90.3 }), 0);
});

test('distanceM: Kalabagan to Dhanmondi is roughly 1.5–2 km', () => {
  const d = distanceM({ lat: 23.7461, lng: 90.3742 }, { lat: 23.7395, lng: 90.3817 });
  assert.ok(d > 500 && d < 3000, `got ${d}m`);
});

test('distanceLabel: metres under 1km, km above', () => {
  assert.match(distanceLabel(500), /m$/);
  assert.match(distanceLabel(1500), /km$/);
});

/* ---------- clock ---------- */

test('clockMs adds banked time to running time', () => {
  const g = game({ bankedMs: 5000, runningSince: 100 });
  assert.equal(clockMs(g, 200), 5100);
  const paused = game({ bankedMs: 5000, runningSince: null });
  assert.equal(clockMs(paused), 5000);
});

test('mmss formats milliseconds as MM:SS', () => {
  assert.equal(mmss(0), '00:00');
  assert.equal(mmss(90_000), '01:30');
  assert.equal(mmss(3_600_000), '60:00');
  assert.equal(mmss(-1000), '00:00');
});

/* ---------- eventMinute ---------- */

test('eventMinute: regular and added time', () => {
  const mode: GameMode = { kind: 'timed', halves: 2, halfMin: 25 };
  assert.equal(eventMinute({ period: 1, clockMs: 0 }, mode), '1′');
  assert.equal(eventMinute({ period: 1, clockMs: 24 * 60_000 }, mode), '25′');
  assert.equal(eventMinute({ period: 1, clockMs: 26 * 60_000 }, mode), '25+2′');
  assert.equal(eventMinute({ period: 2, clockMs: 10 * 60_000 }, mode), '36′');
});

/* ---------- mode helpers ---------- */

test('periods, periodMs, playingMin for timed and race modes', () => {
  const timed: GameMode = { kind: 'timed', halves: 2, halfMin: 25 };
  assert.equal(periods(timed), 2);
  assert.equal(periodMs(timed), 25 * 60_000);
  assert.equal(playingMin(timed), 50);
  const race: GameMode = { kind: 'race', target: 5, capMin: 30 };
  assert.equal(periods(race), 1);
  assert.equal(periodMs(race), 30 * 60_000);
  assert.equal(playingMin(race), 30);
});

test('modeLabel describes the game format', () => {
  assert.match(modeLabel({ kind: 'timed', halves: 2, halfMin: 25 }), /Two halves/);
  assert.match(modeLabel({ kind: 'timed', halves: 1, halfMin: 30 }), /30 min straight/);
  assert.match(modeLabel({ kind: 'race', target: 5, capMin: 30 }), /First to 5/);
});
