/**
 * The app's domain types. The single source of truth now lives in
 * @lineup/shared so every surface (app + web) and the backend mapping share
 * one set of types; this file re-exports it so the app's `@/data/types`
 * imports are unchanged. Add or change a domain type in @lineup/shared.
 */
export * from '@lineup/shared';
