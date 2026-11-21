import { create } from 'zustand';

import { nightKey } from '@/data/game';
import { ME_ID } from '@/data/seed';
import type { Game, Player, Session } from '@/data/types';
import { useLineUp, type State } from '@/store/useLineUp';

import { api } from './api';
import { db, problem, rpc, supabase } from './client';
import { myUid, remoteEventId, remoteIds, setMe, toRemote } from './ids';
import { loadAll, loadSession, type Loaded } from './load';

/* ---------- Status the screens can show ---------- */

export const useSync = create<{ ready: boolean; error: string | null }>(() => ({ ready: false, error: null }));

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
  };
}

/* ---------- Owner verification photos ---------- */

const DOC_KEYS = { nidFront: 'nid_front', nidBack: 'nid_back', selfie: 'selfie', licence: 'licence' } as const;

/** Uploads the ID photos to the private bucket, in this person's own folder. Returns their paths. */
async function uploadDocs(uid: string, docs: Partial<Record<keyof typeof DOC_KEYS, string>>) {
  const out: Record<string, string> = {};
  for (const [k, uri] of Object.entries(docs) as [keyof typeof DOC_KEYS, string | undefined][]) {
    if (!uri) continue;
    const body = await (await fetch(uri)).arrayBuffer();
    const path = `${uid}/${DOC_KEYS[k]}-${Date.now()}.jpg`;
    const { error } = await db().storage.from('kyc').upload(path, body, { contentType: 'image/jpeg', upsert: true });
    if (error) throw new Error(`Couldn’t upload your ${k === 'licence' ? 'licence' : 'ID'} photo. ${error.message}`);
    out[DOC_KEYS[k]] = path;
  }
  return out;
}

/* ---------- Loading ---------- */

let loading: Promise<void> | null = null;
let again = false;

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
        const loaded = relabel(await loadAll(session));
        useLineUp.setState(loaded);
        useSync.setState({ ready: true, error: null });
      } catch (e) {
        useSync.setState({ ready: true, error: problem(e) });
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
  referees: {},
  blocked: [],
  shopItems: {},
  orders: {},
  kyc: {},
  machines: {},
});

/** Signed in (or still signed in from last time): find out who this is and load their world. */
export async function begin(uid: string, phone: string) {
  setMe(uid);
  try {
    const session = await loadSession(phone);
    useLineUp.setState({ ...blank(session.name), session, themePref: useLineUp.getState().themePref });
    if (session.userId) await refresh();
    else useSync.setState({ ready: true, error: null });
  } catch (e) {
    useSync.setState({ ready: true, error: problem(e) });
  }
}

/** Asks the server again who you are: an owner's turf may have been approved, a referee's number added. */
export function reloadSession() {
  const uid = myUid();
  const session = useLineUp.getState().session;
  return uid && session ? begin(uid, session.phone) : Promise.resolve();
}

/** Signed out, here or on another device. */
export function end() {
  setMe(null);
  toServer.clear();
  toPhone.clear();
  useLineUp.setState({ ...blank(), session: null });
  useSync.setState({ ready: true, error: null });
}

/* ---------- Sign in ---------- */

/** +880 and the 10 digits after the leading 0. */
export const e164 = (digits: string) => `+880${digits.replace(/\D/g, '').slice(-10)}`;

type SignedIn = { session: { access_token: string; refresh_token: string }; user: { id: string } };

/** Texts a sign-in code, through the backend (POST /api/auth/otp, rate-limited there). */
export async function sendCode(digits: string) {
  await api('/api/auth/otp', { body: { phone: e164(digits) }, token: null });
}

/**
 * Signs in with the texted code, through the backend. The session it returns
 * is kept by supabase-js on this phone (storage, refresh), so the rest of the
 * live mode, still calling Supabase directly until it moves behind the
 * backend, runs as this person. BackendBridge hears the sign-in and loads everything.
 */
export async function verifyCode(digits: string, token: string) {
  const r = await api<SignedIn>('/api/auth/otp/verify', { body: { phone: e164(digits), code: token }, token: null });
  const { error } = await db().auth.setSession({ access_token: r.session.access_token, refresh_token: r.session.refresh_token });
  if (error) throw new Error(problem(error));
}

/**
 * Signs out on this phone: the backend revokes this session's refresh token,
 * then the stored session is dropped (supabase-js's local sign-out, which
 * also tells BackendBridge). Signing out never fails from the person's side.
 */
async function signOutHere() {
  await api('/api/auth/signout').catch(() => {});
  await supabase?.auth.signOut({ scope: 'local' }).catch(() => {});
}

/**
 * A points top-up by Bangla QR: the server records it as pending at the
 * amount asked and gives back the reference that goes in the QR. Your bank or
 * wallet app pays it; the acquirer's notification settles it on the server.
 */
export async function startQrTopUp(amount: number) {
  const r = await rpc<{ payment_id: string; merchant_txn_id: string; amount: number }[]>('start_payment', { purpose: 'topup', ref: null, method: 'Bangla QR', asked: amount });
  const row = Array.isArray(r) ? r[0] : null;
  if (!row) throw new Error('Couldn’t start the top-up.');
  return { id: row.payment_id, txn: row.merchant_txn_id, amount: row.amount };
}

/** Where a payment you started has got to. */
export async function paymentStatus(id: string): Promise<'pending' | 'paid' | 'failed' | string> {
  const rows = await db().from('payments').select('status').eq('id', id).limit(1);
  if (rows.error) throw new Error(rows.error.message);
  return (rows.data?.[0] as { status: string } | undefined)?.status ?? 'pending';
}

/** A referee number a turf added that matches yours, before you've set up a profile. */
export type RefereeInvite = { id: string; name: string; turfs: string[] };
export async function refereeInvite(): Promise<RefereeInvite | null> {
  const r = await rpc<{ id: string; name: string; turfs: string[] }[]>('my_referee_invite', {});
  const row = Array.isArray(r) ? r[0] : null;
  return row ? { id: row.id, name: row.name, turfs: row.turfs ?? [] } : null;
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

export function pushGame(g: Game) {
  return enqueue(g.id, async () => {
    const sb = db();
    const state = pushed.get(g.id) ?? { inserted: false, events: new Set<string>() };
    const row = {
      mode: g.mode,
      side_a: remoteIds(g.sides.A),
      side_b: remoteIds(g.sides.B),
      teams: g.teams ?? null,
      status: g.status,
      period: g.period,
      banked_ms: Math.round(g.bankedMs),
      running_since: iso(g.runningSince),
    };
    if (!state.inserted) {
      const { error } = await sb.from('games').insert({
        id: g.id,
        booking_id: g.bookingId ? serverId(g.bookingId) : null,
        fixture_id: g.matchId ?? null,
        run_by: myUid(),
        format: g.format,
        started_at: iso(g.startedAt),
        ...row,
      });
      // Already there from an earlier launch: carry on with updates.
      if (error && error.code !== '23505') throw new Error(error.message);
      if (error) {
        const { data } = await sb.from('game_events').select('id').eq('game_id', g.id);
        for (const e of data ?? []) state.events.add((e as { id: string }).id);
      }
      state.inserted = true;
      pushed.set(g.id, state);
    }
    if (g.result === undefined || g.result === 'pending') {
      const { error } = await sb.from('games').update({ ...row, best_id: toRemote(g.bestId), ended_at: iso(g.endedAt) }).eq('id', g.id);
      if (error) throw new Error(error.message);
    }

    const want = new Map(g.events.map((e) => [remoteEventId(g.id, e.id), e]));
    const add = [...want].filter(([id]) => !state.events.has(id));
    const gone = [...state.events].filter((id) => !want.has(id));
    if (add.length) {
      const { error } = await sb.from('game_events').insert(
        add.map(([id, e]) => ({
          id,
          game_id: g.id,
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
      );
      if (error && error.code !== '23505') throw new Error(error.message);
      for (const [id] of add) state.events.add(id);
    }
    if (gone.length) {
      const { error } = await sb.from('game_events').delete().in('id', gone);
      if (error) throw new Error(error.message);
      for (const id of gone) state.events.delete(id);
    }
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
  if (installed || !supabase) return;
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
  const update = async (table: string, values: Record<string, unknown>, match: Record<string, unknown>) => {
    const { error } = await db().from(table).update(values).match(match);
    if (error) throw new Error(error.message);
  };
  const insert = async (table: string, values: Record<string, unknown>) => {
    const { error } = await db().from(table).insert(values);
    if (error) throw new Error(error.message);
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
      const agreed = st().agreedAt;
      const consent = { terms_accepted_at: new Date(agreed ?? Date.now()).toISOString() };
      const profile =
        choice.role === 'player'
          ? { role: 'player', name: choice.name, area: choice.profile.area, position: choice.profile.position, availability: choice.profile.availability, kit: choice.profile.kit ?? null, number: choice.profile.number ?? null }
          : { role: choice.role, name: choice.name };
      void (async () => {
        try {
          const { error } = await db().from('profiles').insert({ id: uid, ...profile, ...consent });
          if (error?.code === '23505') {
            // Already onboarded: update the editable card, never the role — role is
            // set once at onboarding and can't be self-raised (auth migration 008).
            const editable = Object.fromEntries(Object.entries(profile).filter(([k]) => k !== 'role'));
            await update('profiles', editable, { id: uid });
          } else if (error) throw new Error(error.message);
          let next: Session;
          if (choice.role === 'owner') {
            // A new listing is yours straight away and goes live once verified; a listed turf is yours
            // if you signed in with its number, otherwise once LineUp checks.
            let turfId = choice.turfId;
            let approved = false;
            if (!turfId && choice.newTurf) {
              const t = choice.newTurf;
              turfId = await rpc<string>('register_turf', {
                name: t.name,
                area: t.area,
                address: t.address,
                price: t.pricePerHour,
                hours: [18, 19, 20, 21, 22, 23],
                lat: t.coords.lat,
                lng: t.coords.lng,
                formats: t.formats,
                rooftop: t.rooftop,
              });
              approved = true;
            } else if (turfId) {
              approved = (await rpc<string>('claim_turf', { t: turfId })) === 'approved';
            }
            if (turfId && choice.kyc && choice.nid) {
              const docs = await uploadDocs(uid, choice.kyc.docs);
              await rpc('submit_kyc', {
                t: turfId,
                legal_name: choice.kyc.legalName,
                nid: choice.nid,
                docs,
                payout_method: choice.kyc.payout.method,
                payout_account: choice.kyc.payout.account,
                payout_name: choice.kyc.payout.name,
              });
            }
            if (!approved) st().showToast('LineUp will check you run this turf and text you, usually within a day.');
            next = { ...session, name: choice.name, role: 'owner', userId: approved && turfId ? `owner-${turfId}` : 'owner-pending', turfId: approved ? turfId : undefined };
          } else if (choice.role === 'referee') {
            // Creating the profile linked the referee the turf added under this number.
            next = await loadSession(session.phone);
            if (next.userId === 'ref-pending') st().showToast(`Ask your turf to add ${session.phone} as a referee. Your matches show up here once they do.`);
          } else {
            next = { userId: ME_ID, role: 'player', phone: session.phone, name: choice.name, profile: choice.profile };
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
          await rpc('delete_my_account');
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
        const uid = myUid();
        // Removing the photo clears it on the server too.
        let photo_url: string | null | undefined = 'photo' in p && !p.photo ? null : undefined;
        if (p.photo && !p.photo.startsWith('https://') && uid) {
          // A new card photo: into this person's own folder in the public bucket.
          const body = await (await fetch(p.photo)).arrayBuffer();
          const path = `${uid}/card-${Date.now()}.jpg`;
          const { error } = await db().storage.from('avatars').upload(path, body, { contentType: 'image/jpeg', upsert: true });
          if (error) throw new Error(`Couldn’t upload your photo. ${error.message}`);
          photo_url = db().storage.from('avatars').getPublicUrl(path).data.publicUrl;
        }
        await update('profiles', { kit: p.kit, number: p.number, area: p.area, position: p.position, availability: p.availability, photo_url }, { id: uid });
      });
    },

    /* Booking */
    bookSlot: (turfId, hour) => {
      const team = st().players[ME_ID]?.teamIds[0] ?? null;
      orig.bookSlot(turfId, hour);
      const local = `b-${turfId}-${hour}`;
      server(async () => {
        alias(local, await rpc<string>('book_slot', { t: turfId, n: nightKey(), h: hour, team }));
        refreshSoon();
      });
    },
    markBookingPaid: (bookingId, method) => {
      orig.markBookingPaid(bookingId, method);
      server(() => rpc('mark_booking_paid', { b: serverId(bookingId), method }));
    },
    assignReferee: (bookingId, refereeId) => {
      orig.assignReferee(bookingId, refereeId);
      server(() => rpc('assign_referee', { b: serverId(bookingId), r: refereeId }));
    },
    assignFixtureReferee: (matchId, refereeId) => {
      orig.assignFixtureReferee(matchId, refereeId);
      server(() => rpc('assign_fixture_referee', { f: matchId, r: refereeId }));
    },
    addReferee: (r, turfId) => {
      const id = orig.addReferee(r, turfId);
      server(async () => {
        await rpc('add_referee', { t: turfId, name: r.name, phone: r.phone, fee: r.fee });
        refreshSoon(0);
      });
      return id;
    },
    removeReferee: (refereeId, turfId) => {
      orig.removeReferee(refereeId, turfId);
      server(async () => {
        await rpc('remove_referee', { r: refereeId, t: turfId });
        refreshSoon(0);
      });
    },

    /* At the turf */
    buyAtTurf: (turfId, lines) => {
      const r = orig.buyAtTurf(turfId, lines);
      if ('error' in r) return r;
      const here = st().here?.coords;
      server(async () => {
        const rows = await rpc<{ order_id: string; code: string; total: number }[]>('buy_at_turf', {
          t: turfId,
          lines: lines.map((l) => ({ item_id: l.itemId, qty: l.qty, size: l.size ?? null })),
          lat: here?.lat ?? null,
          lng: here?.lng ?? null,
        });
        const row = rows[0];
        if (!row) return;
        // Keep the phone's id so the open receipt stays put; show the code the turf will check.
        alias(r.id, row.order_id);
        useLineUp.setState((s) => (s.orders[r.id] ? { orders: { ...s.orders, [r.id]: { ...s.orders[r.id], code: row.code, total: row.total } } } : s));
        refreshSoon();
      });
      return r;
    },
    markOrder: (orderId, status) => {
      orig.markOrder(orderId, status);
      server(() => rpc('mark_order', { o: serverId(orderId), next: status }));
    },
    setItemStock: (itemId, stock) => {
      orig.setItemStock(itemId, stock);
      server(() => update('turf_items', { stock: Math.max(0, stock) }, { id: itemId }));
    },
    // Machine sales go through the IoT routes (src/iot/useVend.ts), not the store.
    startVend: () => ({ error: 'Buy from the machine screen.' }),
    claimMachine: (machineId, code, turfId, name) => {
      server(async () => {
        await rpc('claim_machine', { m: machineId, pairing: code, t: turfId, label: name ?? null });
        refreshSoon(300);
      });
      return null;
    },
    addWalkIn: (bookingId, playerId) => {
      orig.addWalkIn(bookingId, playerId);
      server(() => rpc('mark_arrived', { b: serverId(bookingId), p: toRemote(playerId) }));
    },
    setTurfPrice: (turfId, price) => {
      orig.setTurfPrice(turfId, price);
      server(() => update('turfs', { price_per_hour: price }, { id: turfId }));
    },
    setPlanPrice: (planId, price) => {
      orig.setPlanPrice(planId, price);
      server(() => update('plans', { price }, { id: planId }));
    },

    /* Members */
    registerMember: (r) => {
      const id = orig.registerMember(r);
      server(async () => {
        const { data, error } = await db()
          .from('memberships')
          .insert({ turf_id: r.turfId, plan_id: r.planId, name: r.name, phone: r.phone, profile_id: toRemote(r.playerId) })
          .select('id')
          .single();
        if (error) throw new Error(error.message);
        alias(id, (data as { id: string }).id);
        await rpc('record_cash_payment', { m: serverId(id), method: r.method });
        refreshSoon();
      });
      return id;
    },
    recordPayment: (memberId, method) => {
      orig.recordPayment(memberId, method);
      server(() => rpc('record_cash_payment', { m: serverId(memberId), method }));
    },

    /* Open games */
    hostLobby: (g) => {
      const id = orig.hostLobby(g);
      const size = st().lobbies.find((l) => l.id === id)?.size ?? 10;
      server(async () => {
        alias(id, await rpc<string>('host_lobby', { t: g.turfId, n: nightKey(), h: g.hour, format: g.format, size, needed: size - 1, level: g.level, note: g.note, wants: g.wants }));
      });
      return id;
    },
    joinLobby: (lobbyId) => {
      orig.joinLobby(lobbyId);
      server(async () => {
        if ((await rpc<string>('join_lobby', { l: serverId(lobbyId) })) === 'booked') refreshSoon(0);
      });
    },
    leaveLobby: (lobbyId) => {
      orig.leaveLobby(lobbyId);
      server(() => rpc('leave_lobby', { l: serverId(lobbyId) }));
    },
    cancelLobby: (lobbyId) => {
      orig.cancelLobby(lobbyId);
      server(() => rpc('cancel_lobby', { l: serverId(lobbyId) }));
    },
    // The server books the slot itself when the last player joins.
    confirmLobby: () => refreshSoon(0),

    /* People and chat */
    connect: (playerId) => {
      orig.connect(playerId);
      server(() => insert('connections', { requester_id: myUid(), addressee_id: toRemote(playerId) }));
    },
    acceptConnection: (playerId) => {
      orig.acceptConnection(playerId);
      server(() => update('connections', { status: 'accepted' }, { requester_id: toRemote(playerId), addressee_id: myUid() }));
    },
    openChatWith: (playerId) => {
      const id = orig.openChatWith(playerId);
      if (!toServer.has(id) && !toPhone.has(id) && !st().chats[id]?.messages.length) {
        server(async () => alias(id, await rpc<string>('open_dm', { other: toRemote(playerId) })));
      }
      return id;
    },
    markRead: (chatId) => {
      const before = st().chats[chatId]?.unread;
      orig.markRead(chatId);
      if (before) server(() => update('chat_members', { last_read_at: new Date().toISOString() }, { chat_id: serverId(chatId), profile_id: myUid() }));
    },
    requestTeam: (teamId) => {
      orig.requestTeam(teamId);
      server(() => insert('team_requests', { team_id: teamId, profile_id: myUid() }));
    },
    registerTeam: (tournamentId) => {
      const team = st().players[ME_ID]?.teamIds[0];
      orig.registerTeam(tournamentId);
      if (team) server(() => rpc('register_team', { tr: tournamentId, team }));
    },

    /* Safety */
    blockPlayer: (playerId) => {
      orig.blockPlayer(playerId);
      server(() => rpc('block_user', { p: toRemote(playerId) }));
    },
    reportContent: ({ kind, refId, reason }) => {
      server(() => insert('reports', { reporter_id: myUid(), kind, ref_id: kind === 'profile' ? (toRemote(refId) ?? refId) : serverId(refId), reason }));
    },

    /* Results */
    submitResult: (gameId) => {
      orig.submitResult(gameId);
      // After the last upload for this game, so the timeline is complete when it locks.
      void enqueue(gameId, () => rpc('submit_result', { g: gameId }));
    },
    pickBest: (gameId, playerId) => {
      orig.pickBest(gameId, playerId);
      const g = st().games[gameId];
      if (g && g.result && g.result !== 'pending') void enqueue(gameId, () => rpc('pick_best', { g: gameId, p: toRemote(playerId) }));
    },
    signOffResult: (gameId, verdict) => {
      server(async () => {
        const r = await rpc<string>('confirm_result', { g: gameId, verdict });
        if (r === 'confirmed') st().confirmResult(gameId);
        else if (r === 'disputed') orig.signOffResult(gameId, 'dispute');
        st().showToast(r === 'confirmed' ? 'Confirmed. Stats are live' : r === 'disputed' ? 'Disputed. The turf will look at it' : 'Confirmed. Waiting for the other captain');
      });
    },
  });
}

/** Pay from your LineUp balance at the server's price. */
export async function payWithWallet(purpose: string, ref: string | null, amount?: number) {
  await rpc('pay_with_wallet', { purpose, ref: ref && serverId(ref), asked: amount ?? null });
  await refresh();
}
