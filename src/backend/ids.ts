import { ME_ID } from '@/data/seed';

/**
 * The app calls the signed-in player ME_ID everywhere; the database knows them
 * by their auth user id. These translate at the edge, so screens never change.
 */
let uid: string | null = null;

export const setMe = (id: string | null) => {
  uid = id;
};
export const myUid = () => uid;

export const toLocal = (id: string | null | undefined) => (id && id === uid ? ME_ID : (id ?? undefined));
export const toRemote = (id: string | null | undefined) => (id === ME_ID ? uid : (id ?? null));
export const localIds = (ids: (string | null)[] | null | undefined) => (ids ?? []).filter((x): x is string => !!x).map((x) => (x === uid ? ME_ID : x));
export const remoteIds = (ids: string[]) => ids.map((x) => (x === ME_ID ? uid : x)).filter((x): x is string => !!x);

/** Event ids are only unique within a game on the phone; the database needs them unique everywhere. */
export const remoteEventId = (gameId: string, id: string) => `${gameId}:${id}`;
export const localEventId = (id: string) => id.slice(id.indexOf(':') + 1);
