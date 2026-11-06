export type Position = 'GK' | 'DEF' | 'MID' | 'FWD';
export type Foot = 'Left' | 'Right' | 'Both';
export type Result = 'W' | 'D' | 'L';
export type Format = '5-a-side' | '6-a-side' | '7-a-side';

export interface PlayerStats {
  matches: number;
  goals: number;
  assists: number;
  cleanSheets: number;
  motm: number;
  wins: number;
  draws: number;
  losses: number;
  /** Rolling peer rating out of 10, from post-match votes. */
  rating: number;
  /** Shows up and pays on time, out of 100. */
  reliability: number;
}

export interface Player {
  id: string;
  name: string;
  handle: string;
  area: string;
  position: Position;
  foot: Foot;
  age: number;
  bio: string;
  /** Typical free evenings, used for matchmaking. */
  availability: string[];
  lookingFor: 'team' | 'players' | 'casual';
  stats: PlayerStats;
  form: Result[];
  /** Normalised pitch zones 0..1 (x across, y down from own goal). */
  heat: { x: number; y: number; w: number }[];
  teamIds: string[];
  endorsements: { label: string; count: number }[];
  /** Kit colour the player picked. Lights their home screen and card. */
  kit?: string;
  /** Shirt number on their card. */
  number?: number;
}

export interface Team {
  id: string;
  name: string;
  short: string;
  area: string;
  captainId: string;
  memberIds: string[];
  /** Hex for the team's kit swatch. */
  kit: string;
  record: { w: number; d: number; l: number };
  level: 'Casual' | 'Competitive' | 'League';
  openSpots: number;
  /** Positions the team is short of. Empty means anyone. */
  wants?: Position[];
}

export interface Turf {
  id: string;
  name: string;
  area: string;
  address: string;
  rooftop: boolean;
  formats: Format[];
  pricePerHour: number;
  rating: number;
  amenities: string[];
  /** Slots for tonight, by start hour (24h). */
  slots: { hour: number; status: 'open' | 'booked' | 'mine' }[];
  /** Where the pitch is, for the map and check-in. */
  coords: { lat: number; lng: number };
}

export type MatchEventType = 'goal' | 'yellow' | 'red' | 'save' | 'kickoff' | 'halftime' | 'fulltime';

export interface MatchEvent {
  id: string;
  minute: number;
  type: MatchEventType;
  teamId: string;
  playerId?: string;
  assistId?: string;
}

export interface Match {
  id: string;
  tournamentId?: string;
  turfId: string;
  homeId: string;
  awayId: string;
  status: 'upcoming' | 'live' | 'finished';
  kickoff: string; // display time, e.g. "21:00"
  minute: number;
  durationMin: number;
  homeScore: number;
  awayScore: number;
  events: MatchEvent[];
  round?: string;
}

/** An open game: a slot someone is filling with players from the app. */
export interface Lobby {
  id: string;
  turfId: string;
  hostId: string;
  hour: number;
  format: Format;
  /** Players the game is for in total, both sides. */
  size: number;
  /** Open spots when it was posted. Spots left is `needed - (joinedIds.length - 1)`. */
  needed: number;
  /** The host first, then everyone who joined in the app. */
  joinedIds: string[];
  level: 'Casual' | 'Competitive';
  splitPerHead: number;
  note: string;
  /** Positions the game is short of. Empty means anyone. */
  wants?: Position[];
  /** Filling, or booked once enough people joined. */
  status?: 'open' | 'booked';
  /** The booking made when it filled. */
  bookingId?: string;
  /** The turf holds the slot until then while the game fills. */
  holdUntil?: number;
  /** Players the host invited directly. */
  invitedIds?: string[];
}

export interface Tournament {
  id: string;
  name: string;
  turfId: string;
  format: Format;
  status: 'registering' | 'live' | 'finished';
  dates: string;
  entryFee: number;
  prize: string;
  /** Cash prizes in taka, paid by the organiser after the final. */
  prizes: { place: string; amount: number }[];
  /** Who runs it and pays out. */
  organiser: string;
  /** Last day to register, shown on the card. */
  closes?: string;
  teamIds: string[];
  maxTeams: number;
  /** Group-stage table, derived from finished matches but seeded here. */
  table: { teamId: string; p: number; w: number; d: number; l: number; gf: number; ga: number }[];
  matchIds: string[];
  /** Knockout rounds, each a list of match ids or placeholders. */
  bracket: { round: string; ties: { homeId?: string; awayId?: string; matchId?: string }[] }[];
}

export interface ChatMessage {
  id: string;
  fromId: string;
  text: string;
  at: number;
}

export interface Chat {
  id: string;
  /** A player id for DMs, a team id for team chats. */
  withId: string;
  kind: 'dm' | 'team';
  messages: ChatMessage[];
  unread: number;
}

/* ---------- Bookings and refereed games ---------- */

/** A slot you booked, and who is coming. */
export interface Booking {
  id: string;
  turfId: string;
  /** Who booked it and the name the turf sees on its schedule. */
  bookedById: string;
  label: string;
  /** Slot fee received by the turf. */
  paid: boolean;
  /** Start hour (24h). Slots after midnight belong to the same night. */
  hour: number;
  rosterIds: string[];
  /** Players confirmed at the turf, by location or marked by the referee. */
  checkedInIds: string[];
  gameIds: string[];
}

export type GameMode =
  /** Play to the clock: one period or two halves of `halfMin` minutes. */
  | { kind: 'timed'; halves: 1 | 2; halfMin: number }
  /** First side to `target` goals wins. `capMin` stops it running forever. */
  | { kind: 'race'; target: number; capMin: number };

/** Pickup games split into bibs and shirts. */
export type Side = 'A' | 'B';

export type GameEventType = 'goal' | 'save' | 'yellow' | 'red' | 'kickoff' | 'halftime' | 'fulltime';

export interface GameEvent {
  id: string;
  type: GameEventType;
  side?: Side;
  playerId?: string;
  assistId?: string;
  period: number;
  /** Time on the clock within the period, in ms. */
  clockMs: number;
}

export interface Game {
  id: string;
  bookingId: string;
  turfId: string;
  format: Format;
  mode: GameMode;
  sides: Record<Side, string[]>;
  refereeId: string;
  status: 'live' | 'break' | 'finished';
  period: number;
  /** Clock time banked in this period while paused. */
  bankedMs: number;
  /** When the clock was last started, or null while paused. */
  runningSince: number | null;
  events: GameEvent[];
  startedAt: number;
  endedAt?: number;
  /** Best player, picked after full time. */
  bestId?: string;
}

/* ---------- Accounts ---------- */

export type Role = 'player' | 'owner';

export interface Session {
  /** Player id for players, `owner-<turfId>` for turf staff. */
  userId: string;
  role: Role;
  phone: string;
  name: string;
  /** The turf an owner runs. */
  turfId?: string;
  /** What a player told us at sign-up. Applied to their profile. */
  profile?: Pick<Player, 'area' | 'position' | 'availability' | 'kit' | 'number'>;
}

/* ---------- Turf business: memberships and payments ---------- */

export interface Plan {
  id: string;
  turfId: string;
  name: string;
  price: number;
  /** Monthly renews every 30 days. A pass covers a number of games. */
  kind: 'monthly' | 'pass';
  games?: number;
  blurb: string;
}

export interface Member {
  id: string;
  turfId: string;
  name: string;
  phone: string;
  /** Set when the member also has a Turfy player profile. */
  playerId?: string;
  planId: string;
  joinedAt: number;
  /** Membership is good until this time. */
  paidUntil: number;
  gamesThisMonth: number;
}

export type PayMethod = 'bKash' | 'Nagad' | 'Rocket' | 'Card' | 'Bank' | 'Bangla QR' | 'Turfy wallet' | 'Cash';

export interface Payment {
  id: string;
  turfId: string;
  memberId?: string;
  payer: string;
  amount: number;
  method: PayMethod;
  /** What it was for, in the turf's words: "Monthly membership", "Booking 9pm". */
  purpose: string;
  at: number;
}

/* ---------- Wallet ---------- */

/** How money came in or went out. EPS covers wallets, cards, banks and Bangla QR. */
export type WalletMethod = 'bKash' | 'Nagad' | 'Rocket' | 'Card' | 'Bank' | 'Bangla QR' | 'Wallet';

export interface WalletTxn {
  id: string;
  /** Positive is money in, negative is money out, in taka. */
  amount: number;
  title: string;
  kind: 'topup' | 'booking' | 'membership' | 'entry' | 'qr' | 'prize' | 'split';
  method: WalletMethod;
  at: number;
  /** EPS transaction id, when the money moved through the gateway. */
  ref?: string;
}
