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
  /** A photo for their card: a file on this phone until it's uploaded, then an https link. */
  photo?: string;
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

/** Slot lengths a turf sells, in minutes. */
export type SlotMinutes = 60 | 90 | 120;
export type SlotRates = Record<SlotMinutes, number>;

export interface Turf {
  id: string;
  name: string;
  area: string;
  address: string;
  rooftop: boolean;
  formats: Format[];
  pricePerHour: number;
  /**
   * What a slot costs, by length in minutes. Agreed with LineUp when the turf
   * joins and fixed after that: owners see it, only LineUp changes it.
   */
  rates?: SlotRates;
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
  /** The referee assigned by the organiser. */
  refereeId?: string;
  /** The game the referee is running for this fixture. Its events drive the score. */
  gameId?: string;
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
  /** Confirmed without payment on staging: never revenue. */
  demo?: boolean;
  id: string;
  turfId: string;
  /** The night it's for, YYYY-MM-DD. A 1am slot belongs to the night before. */
  date: string;
  /** What the turf charges for the slot, in taka. */
  price: number;
  /** The team that booked it, when it's a team booking. */
  teamId?: string;
  /** The referee the turf assigned. */
  refereeId?: string;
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

export type GameEventType = 'goal' | 'save' | 'yellow' | 'red' | 'foul' | 'sub' | 'kickoff' | 'halftime' | 'fulltime';

/**
 * More about an event: a penalty or an own goal (goal), the restart a foul
 * gave (foul), or a red that came from a second yellow (red).
 */
export type EventDetail = 'penalty' | 'own_goal' | 'free_kick' | 'penalty_kick' | 'advantage' | 'second_yellow';

export interface GameEvent {
  id: string;
  type: GameEventType;
  side?: Side;
  playerId?: string;
  assistId?: string;
  detail?: EventDetail;
  /** Who was fouled. */
  victimId?: string;
  /** Who came on, for a substitution (playerId went off). */
  inId?: string;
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
  /** The cup fixture this game is, if any. */
  matchId?: string;
  /** Team names and kits when it's a fixture, instead of Bibs and Shirts. */
  teams?: Record<Side, { name: string; short: string; kit: string }>;
  /**
   * Sign-off: the referee submits the result, both captains confirm it, then
   * it counts towards everyone's stats. Games from before sign-off have none.
   */
  result?: 'pending' | 'submitted' | 'confirmed' | 'disputed';
  submittedAt?: number;
  confirmedAt?: number;
}

/* ---------- Accounts ---------- */

export type Role = 'player' | 'owner' | 'referee';

/** A referee on a turf's staff. Assigned to bookings and cup fixtures. */
export interface Referee {
  id: string;
  name: string;
  phone: string;
  turfIds: string[];
  /** What a turf pays them per match, in taka. */
  fee: number;
  /** Average rating from players, out of 5, and how many ratings. */
  rating: number;
  ratings: number;
  /** True once they've signed in to LineUp with the number the turf added. */
  linked?: boolean;
}

export interface Session {
  /** Player id for players, `owner-<turfId>` for turf staff, the referee id for referees. */
  userId: string;
  role: Role;
  phone: string;
  /** Confirmed at sign-up, from Google, Facebook or Apple, or typed in and confirmed by a code. */
  email?: string;
  name: string;
  /** The turf an owner runs. */
  turfId?: string;
  /** What a player told us at sign-up. Applied to their profile. */
  profile?: Pick<Player, 'area' | 'position' | 'availability' | 'kit' | 'number' | 'photo'>;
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
  /** Set when the member also has a LineUp player profile. */
  playerId?: string;
  planId: string;
  joinedAt: number;
  /** Membership is good until this time. */
  paidUntil: number;
  gamesThisMonth: number;
}

export type PayMethod = 'bKash' | 'Nagad' | 'Rocket' | 'Card' | 'Bank' | 'Bangla QR' | 'LineUp wallet' | 'Cash';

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

/* ---------- Paying ---------- */

/** How a payment was made: the gateway's wallets, cards and banks, or LineUp credit. */
export type WalletMethod = 'bKash' | 'Nagad' | 'Rocket' | 'Card' | 'Bank' | 'Bangla QR' | 'Credit';

/* ---------- Booking in shares ---------- */

/** Squad: you and friends fill the pitch. Kickoff: your team brings all but two a side, LineUp adds solo players. */
export type BookKind = 'squad' | 'kickoff';

/** One player's place in a game, and their share of the pitch. */
export interface Spot {
  playerId: string;
  side: Side;
  via: 'host' | 'friend' | 'team' | 'solo';
  teamId?: string;
  /** When their share was paid. */
  paidAt?: number;
  /** Taka of LineUp credit that went towards it. */
  credit?: number;
  /** A solo player LineUp added pays by then, or the spot goes to the next one. */
  payBy?: number;
  /** Where they play and the number on their back. LineUp deals these out; the organiser and the player can change them. */
  position?: Position;
  shirt?: number;
}

/** A pitch booked in equal shares: held until everyone pays, then confirmed. */
export interface SlotGame {
  id: string;
  turfId: string;
  /** The night it's for, YYYY-MM-DD. A 1am slot belongs to the night before. */
  date: string;
  hour: number;
  minutes: 60 | 90;
  perSide: number;
  kind: BookKind;
  status: 'forming' | 'confirmed' | 'cancelled';
  /** The whole pitch, and each player's equal share of it. */
  price: number;
  share: number;
  hostId: string;
  teamId?: string;
  /** The team that took on a Kickoff. */
  teamB?: string;
  /** The slot is let go then, unless every share is in. */
  holdUntil?: number;
  /** What each side wears, as hex. */
  kits?: { A: string; B: string };
  /** Invite links: one for a squad, one per side for a Kickoff. */
  invites: { code: string; side?: Side }[];
  /** Confirmed without payment on staging: never revenue. */
  demo?: boolean;
  spots: Spot[];
  /** Players in it, for an open Kickoff whose roster you can't see yet. */
  playerCount?: number;
  createdAt: number;
}

/** Taka off future shares. LineUp pays it; the turf always gets the full share. */
export interface Credit {
  id: string;
  amount: number;
  kind: 'welcome' | 'referral' | 'kickoff' | 'spent' | 'returned' | 'revoked' | 'reschedule' | 'expired';
  title: string;
  at: number;
  gameId?: string;
  /** Reschedule credit: spendable only at this turf, while your pass there lasts. */
  turfId?: string;
}

/** 30 days after your team cancels a booked game: priority at that turf, and its reschedule credit. */
export interface ReschedulePass {
  turfId: string;
  until: number;
}

/** A player with no team waiting for a Kickoff spot. */
export interface SoloRequest {
  id: string;
  date: string;
  hourFrom: number;
  hourTo: number;
  position?: Position;
  /** How far they'll travel, in km. LineUp picks the pitch. */
  km?: number;
  status: 'waiting' | 'matched' | 'cancelled';
  gameId?: string;
  at: number;
}

/** Time a turf can't sell: from its Google calendar, or blocked in the app. */
export interface TurfBlock {
  id: string;
  turfId: string;
  startsAt: number;
  endsAt: number;
  title: string;
  source: 'owner' | 'calendar';
  /** A walk-in sold at the desk, or time not for sale. Blocks by default. */
  kind?: 'block' | 'walkin';
  /** What a walk-in pays: the turf's rate for its length. */
  price?: number;
}

/** The Google calendar LineUp keeps for a turf. */
export interface TurfCalendar {
  turfId: string;
  shareWith: string;
  calendarId: string;
  syncedAt?: number;
}

/* ---------- At the turf: rentals and drinks ---------- */

/** Something a turf rents out at the desk, or sells from its Bangla QR vending machine. Priced in taka. */
export interface ShopItem {
  id: string;
  turfId: string;
  kind: 'rental' | 'drink';
  name: string;
  /** One line under the name: sizes, volume, what's included. */
  detail: string;
  price: number;
  /** How many are free right now. Rentals come back, drinks don't. */
  stock: number;
  /** Which art to draw for it. */
  art: 'boot' | 'shirt' | 'ball' | 'gloves' | 'bib' | 'can' | 'bottle' | 'cone' | 'redbull' | 'monster';
  /** Tile colour. */
  tone: 'volt' | 'carbon' | 'violet' | 'ocean' | 'teal' | 'coral' | 'berry' | 'turf' | 'ember' | 'sun';
  /** Boot and kit sizes the player picks from. */
  sizes?: string[];
  /** Vending machine and slot, for drinks. */
  machine?: string;
  slot?: string;
  /** The machine it's loaded in, for drinks. */
  machineId?: string;
}

export interface ShopLine {
  itemId: string;
  qty: number;
  size?: string;
}

export interface ShopOrder {
  id: string;
  turfId: string;
  playerId: string;
  lines: ShopLine[];
  total: number;
  /**
   * Rentals: paid, then handed over at the desk, then returned.
   * Machine drinks: waiting for the wallet app, paid, dropping, then dispensed;
   * or failed (money owed back) or cancelled before paying.
   */
  status: 'awaiting_payment' | 'paid' | 'dispensing' | 'dispensed' | 'failed' | 'cancelled' | 'collected' | 'returned' | 'refunded';
  /** Four digits the desk or the machine checks. */
  code: string;
  at: number;
  /** Bought from this vending machine. */
  machineId?: string;
  /** Points, or a wallet app paying the machine's Bangla QR. */
  paidWith?: 'points' | 'wallet';
  /** Which wallet app, for a machine order. */
  method?: PayMethod;
  /** The payment reference inside the machine's QR. */
  txn?: string;
}

/* ---------- Vending machines ---------- */

/** A LineUp drinks machine at a turf: an ESP32-S3 with a screen, slots and a drop sensor. */
export interface VendingMachine {
  /** Printed on it, in its NFC tag and its Bluetooth name: "vm-kala". */
  id: string;
  turfId: string;
  name: string;
  /** Exactly where it stands at the turf: "Pitch-side, by the home bench". */
  spot?: string;
  /** Inside temperature the machine last reported, in °C. */
  tempC?: number;
  firmware?: string;
  /** Last time it reached the server. Over two minutes ago means offline. */
  lastSeen?: number;
  /** What it says is wrong, if anything: "Coil A2 jammed". */
  fault?: string;
}

/** The wallet app a player pays machines with. */
export type WalletApp = 'bkash' | 'nagad' | 'rocket' | 'bank';

/* ---------- Turf owner verification ---------- */

export type PayoutMethod = 'bKash' | 'Nagad' | 'Rocket' | 'Bank';

/** What an owner sends LineUp to prove the turf is theirs, and where to pay them. */
export interface Kyc {
  turfId: string;
  status: 'submitted' | 'verified' | 'rejected';
  legalName: string;
  /** Only the last four digits stay on the phone. */
  nidLast4: string;
  /** Local photo uris, until uploaded. */
  docs: { nidFront?: string; nidBack?: string; selfie?: string; licence?: string };
  payout: { method: PayoutMethod; account: string; name: string };
  submittedAt: number;
  reviewedAt?: number;
  note?: string;
}
