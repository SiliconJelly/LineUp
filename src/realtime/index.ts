import { backendEnabled } from '@/backend/client';

import type { RealtimeClient } from './client';
import { mockRealtime } from './mock';
import { SupabaseRealtime } from './supabase';

/** Supabase Realtime when the app has a backend, otherwise the demo's simulated city. */
export const realtime: RealtimeClient = backendEnabled ? new SupabaseRealtime() : mockRealtime;
