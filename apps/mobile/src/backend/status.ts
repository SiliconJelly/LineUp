import { create } from 'zustand';

/**
 * Whether the phone is up to date with the server (live mode only). Kept on
 * its own, with no imports, so any screen can show it (SyncBanner) without
 * pulling in the sync layer. sync.ts writes it and fills in `retry`.
 */
export const useSync = create<{
  /** The first load has finished, or given up for now. */
  ready: boolean;
  /** Why the last load failed, in words; null when up to date. */
  error: string | null;
  /** A retry is running. */
  retrying: boolean;
  /** Try loading again now. */
  retry: () => void;
}>(() => ({ ready: false, error: null, retrying: false, retry: () => {} }));
