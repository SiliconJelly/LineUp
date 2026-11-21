/**
 * The app's domain types. This app owns them (frontend → backend API →
 * database): the mobile app models the data it shows, and reaches the database
 * only through the backend's APIs. `./domain` holds the type definitions; this
 * file re-exports them so the app's `@/data/types` imports are unchanged.
 */
export * from './domain';
