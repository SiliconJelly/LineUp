// Keeps the Supabase sign-in on the phone between launches (SQLite-backed localStorage).
import 'expo-sqlite/localStorage/install';

export const authStorage = globalThis.localStorage;
