export type Format = '5-a-side' | '6-a-side' | '7-a-side';

export interface Turf {
  id: string;
  name: string;
  area: string;
  address: string;
  rooftop: boolean;
  formats: Format[];
  price_per_hour: number;
  rating: number;
  amenities: string[];
  slot_hours: number[];
  lat: number;
  lng: number;
}

export interface Slot {
  turf_id: string;
  hour: number;
  taken: boolean;
}

export interface AuthSession {
  access_token: string;
  refresh_token: string;
  expires_at?: number;
  expires_in?: number;
  token_type: string;
}

export interface PublicUser {
  id: string;
  phone: string | null;
  email: string | null;
  providers: string[];
}

export interface Profile {
  id: string;
  role: 'player' | 'owner' | 'referee';
  name: string;
  handle: string | null;
  area: string | null;
  position: string | null;
  foot: 'Left' | 'Right' | 'Both' | null;
  bio: string | null;
  availability: string[] | null;
  looking_for: string | null;
  kit: string | null;
  number: number | null;
  photo_url: string | null;
  created_at: string;
}

export interface SignedIn {
  session: AuthSession;
  user: PublicUser;
}

export interface MeResponse {
  user: PublicUser;
  profile: Profile | null;
}

export interface Booking {
  id: string;
  turf_id: string;
  night: string;
  hour: number;
  label: string;
  paid: boolean;
  mode: string;
  status: string;
  booked_by: string;
  team_id: string | null;
  referee_id: string | null;
  created_at: string;
}

export interface WorldResponse {
  night: string;
  turfs: Turf[];
  bookings: Booking[];
  profiles: { id: string; name: string; role: string }[];
}
