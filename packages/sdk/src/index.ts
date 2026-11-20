/**
 * @lineup/sdk — the typed data-access layer every client shares.
 *
 * Day 1 ships the decoupled, surface-neutral core: the Supabase client factory,
 * the error/rpc/rows helpers, a thin auth slice, and a re-export of the shared
 * domain types. The mobile app's three live-mode paths (the sync.ts action
 * overrides, realtime.publish / RealtimeBridge, and the payment/IoT routes) are
 * coupled to the app's store today and move behind this SDK in the per-module
 * PRs (see docs/ARCHITECTURE.md and docs/MONOREPO.md step 6). Until then, the
 * app keeps using them in place; the web app builds on this core.
 */
export * from './client';
export * from './auth';
export * from '@lineup/shared';
