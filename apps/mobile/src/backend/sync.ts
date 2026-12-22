
import { signOutHere } from '@/auth';
import { nightKey } from '@/data/game';
import { ME_ID } from '@/data/seed';
import type { Game, Player, Session } from '@/data/types';
import { bareHandle, useLineUp, type State } from '@/store/useLineUp';

import { api, seg, uploadPhoto } from './api';
import { problem, supabase } from './client';
import { myUid, remoteEventId, remoteIds, setMe, toRemote } from './ids';
import { loadAll, loadSession, type Loaded, type Who } from './load';
import { useSync } from './status';
import type { EventRow, GameRow, SlotRow } from './map';

/* ---------- Status the screens can show ---------- */

export { useSync };

/* ---------- Ids made on the phone, and what the server calls them ---------- */
// Screens navigate to a lobby, chat or member the moment it's made, before the
// server answers. They keep the phone's id; calls to the server translate it.

const toServer = new Map<string, string>();
const toPhone = new Map<string, string>();
const alias = (local: string, remote: string) => {
  toServer.set(local, remote);
  toPhone.set(remote, local);
};
export const serverId = (id: string) => toServer.get(id) ?? id;
export const phoneId = (id: string) => toPhone.get(id) ?? id;

/** Records still being made on the server, by the phone's id. */
const creating = new Map<string, Promise<unknown>>();
/**
 * The server's id for something made on this phone, once the server has
 * made it. A share you pay for straight after holding a slot needs this:
 * the pay sheet asks the server to charge for the server's share.
 */
export async function serverIdSoon(id: string): Promise<string> {
  const p = creating.get(id);
  if (p) await p.catch(() => undefined);
  return serverId(id);
}

/** Puts the phone's ids back on records that came from the server. */
function relabel(l: Loaded): Loaded {
  if (!toPhone.size) return l;
  const rekey = <T extends { id: string }>(rec: Record<string, T>) => Object.fromEntries(Object.values(rec).map((x) => [phoneId(x.id), { ...x, id: phoneId(x.id) }]));
  return {
    ...l,
    bookings: rekey(l.bookings),
    chats: rekey(l.chats),
    members: Object.fromEntries(Object.values(l.members).map((m) => [phoneId(m.id), { ...m, id: phoneId(m.id) }])),
    payments: Object.fromEntries(Object.values(l.payments).map((p) => [p.id, { ...p, memberId: p.memberId && phoneId(p.memberId) }])),
    lobbies: l.lobbies.map((x) => ({ ...x, id: phoneId(x.id), bookingId: x.bookingId && phoneId(x.bookingId) })),
    games: Object.fromEntries(Object.values(l.games).map((g) => [g.id, { ...g, bookingId: g.bookingId && phoneId(g.bookingId) }])),
    orders: rekey(l.orders),
    slots: Object.fromEntries(Object.values(l.slots).map((x) => [phoneId(x.id), { ...x, id: phoneId(x.id), lobbyId: phoneId(x.lobbyId) }])),
    shares: Object.fromEntries(Object.values(l.shares).map((x) => [phoneId(x.id), { ...x, id: phoneId(x.id), slotId: phoneId(x.slotId), requestId: x.requestId && phoneId(x.requestId) }])),
    seatRequests: Object.fromEntries(Object.values(l.seatRequests).map((x) => [phoneId(x.id), { ...x, id: phoneId(x.id), slotId: phoneId(x.slotId), lobbyId: phoneId(x.lobbyId) }])),
    refunds: Object.fromEntries(Object.values(l.refunds).map((x) => [x.id, { ...x, shareId: x.shareId && phoneId(x.shareId) }])),
    payouts: Object.fromEntries(Object.values(l.payouts).map((x) => [x.id, { ...x, slotId: phoneId(x.slotId) }])),
    autoJoins: rekey(l.autoJoins),
  };
}

/* ---------- Owner verification photos ---------- */

const DOC_KEYS = { nidFront: 'nid_front', nidBack: 'nid_back', selfie: 'selfie', licence: 'licence' } as const;

/** Uploads the ID photos to the private bucket, in this person's own folder (the backend picks the path). Returns their paths. */
async function uploadDocs(docs: Partial<Record<keyof typeof DOC_KEYS, string>>) {
  const out: Record<string, string> = {};
  for (const [k, uri] of Object.entries(docs) as [keyof typeof DOC_KEYS, string | undefined][]) {
    if (!uri) continue;
    out[DOC_KEYS[k]] = (await uploadPhoto(DOC_KEYS[k], uri)).path;
  }
  return out;
}

/* ---------- Loading ---------- */

let loading: Promise<void> | null = null;
let again = false;

/* A failed load tries again by itself: 5 s, 10 s, 20 s … then every minute, until it works or you sign out. */
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let retries = 0;
let lastWho: Who | null = null;
function stopRetrying() {
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = null;
  retries = 0;
}
function loaded() {
  stopRetrying();
  useSync.setState({ ready: true, error: null, retrying: false });
}
function failed(e: unknown) {
  useSync.setState({ ready: true, error: problem(e), retrying: false });
  if (retryTimer || !myUid()) return;
  retryTimer = setTimeout(() => {
    retryTimer = null;
    void retryNow();
  }, Math.min(60_000, 5_000 * 2 ** retries++));
}

/** Loads again now: everything, or first who you are if that didn't load. */
export function retryNow(): Promise<void> {
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = null;
  const uid = myUid();
  if (!uid) return Promise.resolve();
  if (useSync.getState().error) useSync.setState({ retrying: true });
  const session = useLineUp.getState().session;
  if (session?.userId) return refresh();
  return lastWho ? begin(uid, lastWho) : Promise.resolve();
}
useSync.setState({ retry: () => void retryNow() });

/** Reloads everything this person can see. Calls made while it runs fold into one more pass. */
export function refresh(): Promise<void> {
  if (loading) {
    again = true;
    return loading;
  }
  loading = (async () => {
    do {
      again = false;
      const session = useLineUp.getState().session;
      if (!session?.userId || !myUid()) break;
      try {
        const world = relabel(await loadAll(session));
        useLineUp.setState(world);
        loaded();
      } catch (e) {
        failed(e);
      }
    } while (again);
  })().finally(() => {
    loading = null;
  });
  return loading;
}

let soon: ReturnType<typeof setTimeout> | null = null;
export function refreshSoon(ms = 1200) {
  if (soon) clearTimeout(soon);
  soon = setTimeout(() => {
    soon = null;
    void refresh();
  }, ms);
}

/** Nothing until the server says otherwise: no demo players, turfs or bookings. */
const blank = (name = ''): Partial<State> => ({
  players: {
    [ME_ID]: {
      id: ME_ID,
      name: name || 'You',
      handle: '',
      area: '',
      position: 'MID',
      foot: 'Right',
      age: 26,
      bio: '',
      availability: [],
      lookingFor: 'casual',
      stats: { matches: 0, goals: 0, assists: 0, cleanSheets: 0, motm: 0, wins: 0, draws: 0, losses: 0, rating: 6, reliability: 100 },
      form: [],
      heat: [],
      teamIds: [],
      endorsements: [],
    } satisfies Player,
  },
  teams: {},
  turfs: {},
  matches: {},
  tournaments: {},
  lobbies: [],
  chats: {},
  connections: {},
  seen: [],
  registeredTournaments: [],
  teamRequests: [],
  bookings: {},
  plans: {},
  members: {},
  payments: {},
  games: {},
  walletTxns: [],
  referredBy: null,
  referees: {},
  blocked: [],
  shopItems: {},
  orders: {},
  kyc: {},
  machines: {},
  slots: {},
  shares: {},
  seatRequests: {},
  autoJoins: {},
  refunds: {},
  payouts: {},
});

/** Signed in (or still signed in from last time): find out who this is and load their world. */
export async function begin(uid: string, who: Who) {
  setMe(uid);
  lastWho = who;
  try {
    const session = await loadSession(who);
    useLineUp.setState({ ...blank(session.name), session, themePref: useLineUp.getState().themePref });
    if (session.userId) await refresh();
    else loaded();
  } catch (e) {
    failed(e);
  }
}

/** Asks the server again who you are: an owner's turf may have been approved, a referee's number added. */
export function reloadSession() {
  const uid = myUid();
  const session = useLineUp.getState().session;
  return uid && session ? begin(uid, { phone: session.phone, email: session.email }) : Promise.resolve();
}

/** Signed out, here or on another device. */
export function end() {
  setMe(null);
  lastWho = null;
  toServer.clear();
  toPhone.clear();
  creating.clear();
  useLineUp.setState({ ...blank(), session: null });
  loaded();
}

/* ---------- Sign in ---------- */
// Signing in and out, by every method, lives in src/auth and goes through /api/auth.

/** A Supabase user's verified number as +8801XXXXXXXXX (Supabase keeps it without the +), or '' when they have none. */
export const e164 = (phone: string | null | undefined) => (phone ? `+880${phone.replace(/\D/g, '').slice(-10)}` : '');

/**
 * A points top-up by Bangla QR: the server records it as pending at the
 * amount asked and gives back the reference that goes in the QR. Your bank or
 * wallet app pays it; the acquirer's notification settles it on the server.
 */
export function startQrTopUp(amount: number) {
  return api<{ id: string; txn: string; amount: number }>('/api/wallet/topups/qr', { body: { amount } });
}

/** Where a payment you started has got to. */
export async function paymentStatus(id: string): Promise<'pending' | 'paid' | 'failed' | string> {
  return (await api<{ status: string }>(`/api/wallet/payments/${seg(id)}`, { method: 'GET' })).status;
}

/** A referee number a turf added that matches yours, before you've set up a profile. */
export type RefereeInvite = { id: string; name: string; turfs: string[] };
export async function refereeInvite(): Promise<RefereeInvite | null> {
  return (await api<{ invite: RefereeInvite | null }>('/api/identity/referee-invite', { method: 'GET' })).invite;
}

/* ---------- Games: the referee's console, uploaded as it changes ---------- */

const pushed = new Map<string, { inserted: boolean; events: Set<string> }>();
const queues = new Map<string, Promise<void>>();

/** Runs jobs for one game in order, so events never overtake the game they belong to. */
function enqueue(gameId: string, job: () => Promise<void>) {
  const next = (queues.get(gameId) ?? Promise.resolve()).then(job).catch((e) => {
    useLineUp.getState().showToast(`Couldn’t sync the game: ${problem(e)}`);
  });
  queues.set(gameId, next);
  return next;
}

const iso = (t: number | null | undefined) => (t ? new Date(t).toISOString() : null);

/**
 * Uploads what changed in a game since the last upload (POST /api/games/:id/sync).
 * The first upload since the app started sends the whole game: the backend
 * makes it if it isn't there, or lines its timeline up with this phone's.
 */
export function pushGame(g: Game) {
  return enqueue(g.id, async () => {
    const state = pushed.get(g.id) ?? { inserted: false, events: new Set<string>() };
    const first = !state.inserted;
    const want = new Map(g.events.map((e) => [remoteEventId(g.id, e.id), e]));
    const add = [...want].filter(([id]) => !state.events.has(id));
    const gone = [...state.events].filter((id) => !want.has(id));
    await api(`/api/games/${seg(g.id)}/sync`, {
      body: {
        first,
        create: first ? { booking_id: g.bookingId ? serverId(g.bookingId) : null, fixture_id: g.matchId ?? null, format: g.format, started_at: iso(g.startedAt) } : undefined,
        fields: {
          mode: g.mode,
          side_a: remoteIds(g.sides.A),
          side_b: remoteIds(g.sides.B),
          teams: g.teams ?? null,
          status: g.status,
          period: g.period,
          banked_ms: Math.round(g.bankedMs),
          running_since: iso(g.runningSince),
          best_id: toRemote(g.bestId),
          ended_at: iso(g.endedAt),
        },
        // Once the result is in, the game is locked: only the timeline is lined up.
        update: g.result === undefined || g.result === 'pending',
        add: add.map(([id, e]) => ({
          id,
          type: e.type,
          side: e.side ?? null,
          player_id: toRemote(e.playerId),
          assist_id: toRemote(e.assistId),
          victim_id: toRemote(e.victimId),
          in_id: toRemote(e.inId),
          detail: e.detail ?? null,
          period: e.period,
          clock_ms: Math.max(0, Math.round(e.clockMs)),
        })),
        remove: gone,
      },
    });
    // The server now has exactly this phone's timeline.
    pushed.set(g.id, { inserted: true, events: new Set(want.keys()) });
  });
}

/* ---------- Store actions, mirrored to the server ---------- */

let installed = false;

/**
 * Wraps the store's actions so each change is also made on the server. The
 * screen updates straight away; if the server says no, the change is undone
 * or reloaded and the reason shows as a toast.
 */
export function installBackend() {
  // Not while the web build pre-renders pages in Node: there's no localStorage
  // for the store to save into. The browser installs it as the page loads.
  if (installed || !supabase || typeof window === 'undefined') return;
  installed = true;
  const orig = useLineUp.getState();
  const st = () => useLineUp.getState();
  const fail = (e: unknown) => st().showToast(problem(e));
  /** Runs a server call; on failure shows why and reloads, so the screen matches the server again. */
  const server = (job: () => Promise<unknown>) => {
    job().catch((e) => {
      fail(e);
      refreshSoon(0);
    });
  };

  // Start from nothing; the server fills it in once we know who's signed in.
  useLineUp.setState(blank());
  useLineUp.persist.setOptions({
    // The server is the record. Only remember how the app looks on this phone.
    partialize: (s) => ({ themePref: s.themePref }) as unknown as State,
    // Anything saved by a demo run on this phone stays out.
    merge: (saved, current) => ({ ...current, themePref: (saved as Partial<State> | undefined)?.themePref ?? current.themePref }),
  });

  useLineUp.setState({
    /* Accounts */
    signIn: () => {},
    finishOnboarding: (choice) => {
      const uid = myUid();
      const session = st().session;
      if (!uid || !session) return;
      const profile =
        choice.role === 'player'
          ? { role: 'player', name: choice.name, area: choice.profile.area, position: choice.profile.position, availability: choice.profile.availability, kit: choice.profile.kit ?? null, number: choice.profile.number ?? null }
          : { role: choice.role, name: choice.name };
      void (async () => {
        try {
          // The backend creates the profile as you, under RLS, and stamps when you
          // agreed to the terms (POST /api/auth/onboarding; you ticked the box to sign in).
          const { created } = await api<{ created: boolean }>('/api/auth/onboarding', { body: profile });
          if (!created) {
            // Already onboarded: update the editable card, never the role. Role is
            // set once at onboarding and can't be self-raised (auth migration 008).
            const editable = Object.fromEntries(Object.entries(profile).filter(([k]) => k !== 'role'));
            await api('/api/identity/profile', { method: 'PATCH', body: editable });
          }
          let next: Session;
          if (choice.role === 'owner') {
            // A new listing is yours straight away and goes live once verified; a listed turf is yours
            // if you signed in with its number, otherwise once LineUp checks.
            let turfId = choice.turfId;
            let approved = false;
            if (!turfId && choice.newTurf) {
              const t = choice.newTurf;
              let photoUrl: string | null = null;
              if (t.photo && !t.photo.startsWith('https://')) {
                photoUrl = (await uploadPhoto('turf', t.photo)).publicUrl;
              } else if (t.photo) {
                photoUrl = t.photo;
              }
              const made = await api<{ id: string }>('/api/turfs', {
                body: {
                  name: t.name,
                  area: t.area,
                  address: t.address,
                  pricePerHour: t.pricePerHour,
                  hours: [18, 19, 20, 21, 22, 23],
                  lat: t.coords.lat,
                  lng: t.coords.lng,
                  formats: t.formats,
                  rooftop: t.rooftop,
                  photoUrl,
                },
              });
              turfId = made.id;
              approved = true;
            } else if (turfId) {
              approved = (await api<{ status: string }>(`/api/turfs/${seg(turfId)}/claim`)).status === 'approved';
            }
            if (turfId && choice.kyc && choice.nid) {
              const docs = await uploadDocs(choice.kyc.docs);
              await api('/api/identity/kyc', {
                body: {
                  turf: turfId,
                  legalName: choice.kyc.legalName,
                  nid: choice.nid,
                  docs,
                  payoutMethod: choice.kyc.payout.method,
                  payoutAccount: choice.kyc.payout.account,
                  payoutName: choice.kyc.payout.name,
                },
              });
            }
            if (!approved) st().showToast('LineUp will check you run this turf and text you, usually within a day.');
            next = { ...session, name: choice.name, role: 'owner', userId: approved && turfId ? `owner-${turfId}` : 'owner-pending', turfId: approved ? turfId : undefined };
          } else if (choice.role === 'referee') {
            // Creating the profile linked the referee the turf added under this number.
            next = await loadSession({ phone: session.phone, email: session.email });
            if (next.userId === 'ref-pending') st().showToast(`Ask your turf to add ${session.phone} as a referee. Your matches show up here once they do.`);
          } else {
            next = { userId: ME_ID, role: 'player', phone: session.phone, email: session.email, name: choice.name, profile: choice.profile };
          }
          useLineUp.setState({ session: next });
          await refresh();
        } catch (e) {
          fail(e);
        }
      })();
    },
    submitKyc: (k) => {
      orig.submitKyc(k);
      st().showToast('Send verification from sign-up, or email LineUp to update it');
    },
    signOut: () => {
      void signOutHere();
      end();
    },
    deleteAccount: () => {
      void (async () => {
        try {
          await api('/api/identity/account', { method: 'DELETE' });
          // The account is gone, so there's no server session left to revoke.
          await supabase?.auth.signOut({ scope: 'local' }).catch(() => {});
          end();
        } catch (e) {
          fail(e);
        }
      })();
    },
    updateProfile: (p) => {
      orig.updateProfile(p);
      server(async () => {
        let photo_url: string | null | undefined = 'photo' in p && !p.photo ? null : undefined;
        if (p.photo && !p.photo.startsWith('https://')) {
          photo_url = (await uploadPhoto('card', p.photo)).publicUrl;
        }
        await api('/api/identity/profile', {
          method: 'PATCH',
          body: { kit: p.kit, number: p.number, area: p.area, position: p.position, availability: p.availability, photo_url },
        });
        // Swap the data URI for the remote URL so the ~150 KB base64 string can be GC'd.
        if (typeof photo_url === 'string') orig.updateProfile({ photo: photo_url });
      });
    },

    /* Booking */
    bookSlot: (turfId, hour, night) => {
      const team = st().players[ME_ID]?.teamIds[0] ?? null;
      orig.bookSlot(turfId, hour, night);
      const date = night ?? nightKey();
      const local = date === nightKey() ? `b-${turfId}-${hour}` : `b-${turfId}-${date}-${hour}`;
      // The pay sheet opens straight after; it waits on this for the server's booking id.
      const job = (async () => {
        const made = await api<{ id: string }>(`/api/turfs/${seg(turfId)}/bookings`, { body: { night: date, hour, team } });
        alias(local, made.id);
        refreshSoon();
      })();
      creating.set(local, job);
      server(() => job);
    },
    markBookingPaid: (bookingId, method) => {
      orig.markBookingPaid(bookingId, method);
      server(() => api(`/api/turfs/bookings/${seg(serverId(bookingId))}/paid`, { body: { method } }));
    },
    assignReferee: (bookingId, refereeId) => {
      orig.assignReferee(bookingId, refereeId);
      server(() => api(`/api/turfs/bookings/${seg(serverId(bookingId))}/referee`, { body: { referee: refereeId } }));
    },
    assignFixtureReferee: (matchId, refereeId) => {
      orig.assignFixtureReferee(matchId, refereeId);
      server(() => api(`/api/games/fixtures/${seg(matchId)}/referee`, { body: { referee: refereeId } }));
    },
    addReferee: (r, turfId) => {
      const id = orig.addReferee(r, turfId);
      server(async () => {
        await api(`/api/turfs/${seg(turfId)}/referees`, { body: { name: r.name, phone: r.phone, fee: r.fee } });
        refreshSoon(0);
      });
      return id;
    },
    removeReferee: (refereeId, turfId) => {
      orig.removeReferee(refereeId, turfId);
      server(async () => {
        await api(`/api/turfs/${seg(turfId)}/referees/${seg(refereeId)}`, { method: 'DELETE' });
        refreshSoon(0);
      });
    },

    /* At the turf */
    buyAtTurf: (turfId, lines) => {
      const r = orig.buyAtTurf(turfId, lines);
      if ('error' in r) return r;
      const here = st().here?.coords;
      server(async () => {
        const row = await api<{ id: string; code: string; total: number }>('/api/shop/orders', {
          body: {
            turf: turfId,
            lines: lines.map((l) => ({ item_id: l.itemId, qty: l.qty, size: l.size ?? null })),
            lat: here?.lat ?? null,
            lng: here?.lng ?? null,
          },
        });
        // Keep the phone's id so the open receipt stays put; show the code the turf will check.
        alias(r.id, row.id);
        useLineUp.setState((s) => (s.orders[r.id] ? { orders: { ...s.orders, [r.id]: { ...s.orders[r.id], code: row.code, total: row.total } } } : s));
        refreshSoon();
      });
      return r;
    },
    markOrder: (orderId, status) => {
      orig.markOrder(orderId, status);
      server(() => api(`/api/shop/orders/${seg(serverId(orderId))}/status`, { body: { status } }));
    },
    setItemStock: (itemId, stock) => {
      orig.setItemStock(itemId, stock);
      server(() => api(`/api/shop/items/${seg(itemId)}`, { method: 'PATCH', body: { stock: Math.max(0, Math.round(stock)) } }));
    },
    // Machine sales go through the IoT routes (src/iot/useVend.ts), not the store.
    startVend: () => ({ error: 'Buy from the machine screen.' }),
    claimMachine: (machineId, code, turfId, name) => {
      server(async () => {
        await api(`/api/shop/machines/${seg(machineId)}/claim`, { body: { code, turf: turfId, name: name ?? null } });
        refreshSoon(300);
      });
      return null;
    },
    addWalkIn: (bookingId, playerId) => {
      orig.addWalkIn(bookingId, playerId);
      server(() => api(`/api/turfs/bookings/${seg(serverId(bookingId))}/arrivals`, { body: { player: toRemote(playerId) } }));
    },
    setTurfPrice: (turfId, price) => {
      orig.setTurfPrice(turfId, price);
      server(() => api(`/api/turfs/${seg(turfId)}`, { method: 'PATCH', body: { pricePerHour: price } }));
    },
    setPlanPrice: (planId, price) => {
      orig.setPlanPrice(planId, price);
      server(() => api(`/api/turfs/plans/${seg(planId)}`, { method: 'PATCH', body: { price } }));
    },

    /* Members */
    registerMember: (r) => {
      const id = orig.registerMember(r);
      server(async () => {
        const made = await api<{ id: string }>(`/api/turfs/${seg(r.turfId)}/members`, {
          body: { plan: r.planId, name: r.name, phone: r.phone, player: toRemote(r.playerId), method: r.method },
        });
        alias(id, made.id);
        refreshSoon();
      });
      return id;
    },
    recordPayment: (memberId, method) => {
      orig.recordPayment(memberId, method);
      server(() => api(`/api/turfs/members/${seg(serverId(memberId))}/payments`, { body: { method } }));
    },

    /* Open games */
    hostLobby: (g) => {
      const id = orig.hostLobby(g);
      const size = st().lobbies.find((l) => l.id === id)?.size ?? 10;
      server(async () => {
        const made = await api<{ id: string }>('/api/matchmaking/lobbies', {
          body: { turf: g.turfId, night: nightKey(), hour: g.hour, format: g.format, size, needed: size - 1, level: g.level, note: g.note, wants: g.wants },
        });
        alias(id, made.id);
      });
      return id;
    },
    joinLobby: (lobbyId) => {
      orig.joinLobby(lobbyId);
      server(async () => {
        const r = await api<{ status: string }>(`/api/matchmaking/lobbies/${seg(serverId(lobbyId))}/join`);
        if (r.status === 'booked') refreshSoon(0);
      });
    },
    leaveLobby: (lobbyId) => {
      orig.leaveLobby(lobbyId);
      server(() => api(`/api/matchmaking/lobbies/${seg(serverId(lobbyId))}/leave`));
    },
    cancelLobby: (lobbyId) => {
      orig.cancelLobby(lobbyId);
      server(() => api(`/api/matchmaking/lobbies/${seg(serverId(lobbyId))}/cancel`));
    },
    // The server books the slot itself when the last player joins.
    confirmLobby: () => refreshSoon(0),

    /* Shared slots (docs/SOLO-PLAY.md). The phone shows the change at once; the server's answer replaces it. */
    holdSlot: (g) => {
      const r = orig.holdSlot(g);
      if (!r.ok) return r;
      const lobby = st().slots[r.slotId]?.lobbyId;
      const job = (async () => {
        const made = await api<{ booking: string; lobby: string; share: string; amount: number }>('/api/matchmaking/slots', {
          body: { turf: g.turfId, night: g.night ?? nightKey(), hour: g.hour, format: g.format, level: g.level, wants: g.wants, note: g.note },
        });
        alias(r.slotId, made.booking);
        if (lobby) alias(lobby, made.lobby);
        alias(r.shareId, made.share);
        // The server's price is the one you pay.
        useLineUp.setState((s) => (s.shares[r.shareId] ? { shares: { ...s.shares, [r.shareId]: { ...s.shares[r.shareId], amount: made.amount } } } : s));
      })();
      creating.set(r.slotId, job);
      creating.set(r.shareId, job);
      server(() => job);
      return r;
    },
    requestSeat: (slotId, note) => {
      const slot = st().slots[slotId];
      const r = orig.requestSeat(slotId, note);
      if (!r.ok || !slot) return r;
      if (toServer.has(r.requestId) || toPhone.has(r.requestId)) return r;
      const job = api<{ id: string }>(`/api/matchmaking/lobbies/${seg(serverId(slot.lobbyId))}/requests`, { body: { note: note ?? '' } }).then((made) => alias(r.requestId, made.id));
      creating.set(r.requestId, job);
      server(() => job);
      return r;
    },
    withdrawSeatRequest: (requestId) => {
      orig.withdrawSeatRequest(requestId);
      server(async () => {
        await api(`/api/matchmaking/requests/${seg(await serverIdSoon(requestId))}/withdraw`);
        refreshSoon();
      });
    },
    answerSeatRequest: (requestId, approve) => {
      orig.answerSeatRequest(requestId, approve);
      server(async () => {
        await api<{ share: string | null }>(`/api/matchmaking/requests/${seg(serverId(requestId))}/answer`, { body: { approve } });
        refreshSoon();
      });
    },
    inviteToSlot: (slotId, playerId) => {
      const slot = st().slots[slotId];
      const r = orig.inviteToSlot(slotId, playerId);
      if (!r.ok || !slot) return r;
      server(async () => {
        const made = await api<{ id: string }>(`/api/matchmaking/lobbies/${seg(serverId(slot.lobbyId))}/seat-invites`, { body: { player: toRemote(playerId) } });
        if (!toPhone.has(made.id)) alias(r.requestId, made.id);
        refreshSoon();
      });
      return r;
    },
    // The pay sheet already paid it through the server (points, bKash or SSLCommerz); fetch the result.
    payShare: () => void refresh(),
    payForFriend: (slotId, guestName) => {
      const r = orig.payForFriend(slotId, guestName);
      if (!r.ok) return r;
      const job = (async () => {
        const made = await api<{ share: string }>(`/api/matchmaking/slots/${seg(await serverIdSoon(slotId))}/friend`, { body: { guestName: guestName.trim() } });
        alias(r.shareId, made.share);
      })();
      creating.set(r.shareId, job);
      server(() => job);
      return r;
    },
    openLateSeat: (slotId, playerId) => {
      const r = orig.openLateSeat(slotId, playerId);
      if (!r.ok) return r;
      const job = (async () => {
        const made = await api<{ share: string | null }>(`/api/matchmaking/slots/${seg(await serverIdSoon(slotId))}/late-seat`, { body: { player: toRemote(playerId) } });
        if (made.share) alias(r.shareId, made.share);
        refreshSoon();
      })();
      creating.set(r.shareId, job);
      server(() => job);
      return r;
    },
    setMaxPlayers: (slotId, n) => {
      orig.setMaxPlayers(slotId, n);
      const players = st().slots[slotId]?.maxPlayers ?? n;
      server(() => api(`/api/matchmaking/slots/${seg(serverId(slotId))}/max`, { body: { players } }));
    },
    leaveSlot: (slotId) => {
      orig.leaveSlot(slotId);
      server(async () => {
        await api(`/api/matchmaking/slots/${seg(serverId(slotId))}/leave`);
        refreshSoon(0);
      });
    },
    giveUpSeat: (slotId) => {
      orig.giveUpSeat(slotId);
      server(async () => {
        await api(`/api/matchmaking/slots/${seg(serverId(slotId))}/give-up`);
        refreshSoon(0);
      });
    },
    cancelSlot: (slotId) => {
      orig.cancelSlot(slotId);
      server(async () => {
        await api(`/api/matchmaking/slots/${seg(await serverIdSoon(slotId))}/cancel`);
        refreshSoon(0);
      });
    },
    declineHold: (slotId, reason) => {
      const turf = st().slots[slotId]?.turfId;
      orig.declineHold(slotId, reason);
      if (turf) {
        server(async () => {
          await api(`/api/turfs/${seg(turf)}/holds/${seg(serverId(slotId))}/decline`, { body: { reason } });
          refreshSoon(0);
        });
      }
    },
    // The server matches the search (now, then on every tick); the reload shows the ask it made.
    saveAutoJoin: (a) => {
      if (a.party.some((p) => st().connections[p] !== 'connected')) return { ok: false, error: 'You can only bring players you’re connected with.' };
      const id = `aj-${Date.now().toString(36)}`;
      useLineUp.setState((x) => ({ autoJoins: { ...x.autoJoins, [id]: { id, night: a.night, format: a.format, radiusKm: a.radiusKm, party: a.party, status: 'waiting', createdAt: Date.now() } } }));
      const body = { night: a.night, lat: a.at.lat, lng: a.at.lng, radiusKm: a.radiusKm, format: a.format ?? null, party: a.party.map((p) => toRemote(p) ?? p) };
      const job = api<{ id: string }>('/api/matchmaking/auto-joins', { body }).then((made) => alias(id, made.id));
      creating.set(id, job);
      server(async () => {
        await job;
        refreshSoon(0);
      });
      return { ok: true, id };
    },
    cancelAutoJoin: (id) => {
      orig.cancelAutoJoin(id);
      server(async () => {
        await api(`/api/matchmaking/auto-joins/${seg(await serverIdSoon(id))}/cancel`);
        refreshSoon(0);
      });
    },
    // Deadlines, pay windows and points back run on the server (the jobs); Realtime tells us when they change.
    soloTick: () => {},
    soloEvent: () => {},

    /* People and chat */
    connect: (playerId) => {
      orig.connect(playerId);
      server(() => api('/api/matchmaking/connections', { body: { player: toRemote(playerId) } }));
    },
    acceptConnection: (playerId) => {
      orig.acceptConnection(playerId);
      server(() => api('/api/matchmaking/connections/accept', { body: { player: toRemote(playerId) } }));
    },
    openChatWith: (playerId) => {
      const id = orig.openChatWith(playerId);
      if (!toServer.has(id) && !toPhone.has(id) && !st().chats[id]?.messages.length) {
        server(async () => alias(id, (await api<{ id: string }>('/api/matchmaking/chats/dm', { body: { player: toRemote(playerId) } })).id));
      }
      return id;
    },
    markRead: (chatId) => {
      const before = st().chats[chatId]?.unread;
      orig.markRead(chatId);
      if (before) server(() => api(`/api/matchmaking/chats/${seg(serverId(chatId))}/read`));
    },
    requestTeam: (teamId) => {
      orig.requestTeam(teamId);
      server(() => api('/api/matchmaking/team-requests', { body: { team: teamId } }));
    },
    registerTeam: (tournamentId) => {
      const team = st().players[ME_ID]?.teamIds[0];
      orig.registerTeam(tournamentId);
      if (team) server(() => registerTeamFor(tournamentId, team));
    },

    /* Safety */
    blockPlayer: (playerId) => {
      orig.blockPlayer(playerId);
      server(() => api('/api/identity/blocks', { body: { player: toRemote(playerId) } }));
    },
    setReferrer: (handle) => {
      // The server knows every handle and whether you've played yet; it decides.
      if (st().referredBy) return { ok: false, error: 'You’ve already said who invited you' };
      const h = bareHandle(handle);
      useLineUp.setState({ referredBy: h });
      api('/api/identity/referrer', { body: { handle: h } }).catch((e) => {
        useLineUp.setState({ referredBy: null });
        fail(e);
      });
      return { ok: true };
    },
    reportContent: ({ kind, refId, reason }) => {
      server(() => api('/api/identity/reports', { body: { kind, ref: kind === 'profile' ? (toRemote(refId) ?? refId) : serverId(refId), reason } }));
    },

    /* Results */
    submitResult: (gameId) => {
      orig.submitResult(gameId);
      // After the last upload for this game, so the timeline is complete when it locks.
      void enqueue(gameId, () => api(`/api/games/${seg(gameId)}/submit`).then(() => {}));
    },
    pickBest: (gameId, playerId) => {
      orig.pickBest(gameId, playerId);
      const g = st().games[gameId];
      if (g && g.result && g.result !== 'pending') void enqueue(gameId, () => api(`/api/games/${seg(gameId)}/best`, { body: { player: toRemote(playerId) } }).then(() => {}));
    },
    signOffResult: (gameId, verdict) => {
      server(async () => {
        const r = (await api<{ status: string }>(`/api/games/${seg(gameId)}/confirm`, { body: { verdict } })).status;
        if (r === 'confirmed') st().confirmResult(gameId);
        else if (r === 'disputed') orig.signOffResult(gameId, 'dispute');
        st().showToast(r === 'confirmed' ? 'Confirmed. Stats are live' : r === 'disputed' ? 'Disputed. The turf will look at it' : 'Confirmed. Waiting for the other captain');
      });
    },
  });
}

/** Pay from your LineUp balance at the server's price. */
export async function payWithWallet(purpose: string, ref: string | null, amount?: number) {
  await api('/api/wallet/pay', { body: { purpose, ref: ref && serverId(ref), amount: amount ?? null } });
  await refresh();
}

/** Enters your team in a cup; the place is held while you pay the entry fee. */
export function registerTeamFor(tournamentId: string, teamId: string) {
  return api(`/api/games/tournaments/${seg(tournamentId)}/teams`, { body: { team: teamId } });
}

/** Joins a turf's plan as you; returns the membership to pay for. */
export async function joinPlan(planId: string, name: string) {
  return (await api<{ id: string }>(`/api/turfs/plans/${seg(planId)}/join`, { body: { name } })).id;
}

/** Free and taken hours at every turf on a night (other people's bookings stay private). */
export function turfNights(night: string) {
  return api<SlotRow[]>('/api/turfs/slots', { method: 'GET', query: { night } });
}

/* ---------- What the app publishes on the live channel (realtime/supabase.ts) ---------- */

export function sendMessage(chatId: string, text: string) {
  return api(`/api/matchmaking/chats/${seg(serverId(chatId))}/messages`, { body: { body: text } });
}

export function inviteToLobby(lobbyId: string, playerId: string) {
  return api(`/api/matchmaking/lobbies/${seg(serverId(lobbyId))}/invites`, { body: { player: toRemote(playerId) } });
}

/** Staff mark someone as arrived. */
export function markArrived(bookingId: string, playerId: string) {
  return api(`/api/turfs/bookings/${seg(serverId(bookingId))}/arrivals`, { body: { player: toRemote(playerId) } });
}

/** You check yourself in; the server checks you're at the turf. */
export function checkIn(bookingId: string, lat: number, lng: number) {
  return api(`/api/turfs/bookings/${seg(serverId(bookingId))}/checkin`, { body: { lat, lng } });
}

/** One game with its timeline, when Realtime says it changed. */
export function fetchGame(id: string) {
  return api<{ game: GameRow; events: EventRow[] }>(`/api/games/${seg(id)}`, { method: 'GET' });
}
