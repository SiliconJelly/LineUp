import { nightKey, shiftNight } from './game';
import type { Booking, Chat, Lobby, Match, Member, Payment, PayMethod, Plan, Player, Referee, ShopItem, Team, Tournament, Turf, VendingMachine, WalletTxn } from './types';

/**
 * Demo data for Dhaka. Turf and team names are invented; neighbourhoods,
 * prices (৳ per hour) and the late-night slot pattern reflect how turfs in the
 * city actually run.
 */

const heatFwd = [
  { x: 0.5, y: 0.82, w: 1 },
  { x: 0.32, y: 0.7, w: 0.7 },
  { x: 0.66, y: 0.74, w: 0.6 },
  { x: 0.5, y: 0.55, w: 0.4 },
];
const heatMid = [
  { x: 0.5, y: 0.5, w: 1 },
  { x: 0.3, y: 0.6, w: 0.6 },
  { x: 0.7, y: 0.42, w: 0.6 },
  { x: 0.5, y: 0.7, w: 0.4 },
];
const heatDef = [
  { x: 0.5, y: 0.22, w: 1 },
  { x: 0.3, y: 0.3, w: 0.7 },
  { x: 0.72, y: 0.28, w: 0.6 },
];
const heatGk = [{ x: 0.5, y: 0.08, w: 1 }, { x: 0.5, y: 0.18, w: 0.4 }];

function p(
  id: string,
  name: string,
  area: string,
  position: Player['position'],
  extra: Partial<Player> & { stats: Player['stats'] },
): Player {
  return {
    id,
    name,
    handle: '@' + name.toLowerCase().replace(/[^a-z]/g, '').slice(0, 10),
    area,
    position,
    foot: 'Right',
    age: 24,
    bio: '',
    availability: ['Thu', 'Fri'],
    lookingFor: 'casual',
    form: ['W', 'D', 'W', 'L', 'W'],
    heat: position === 'FWD' ? heatFwd : position === 'MID' ? heatMid : position === 'DEF' ? heatDef : heatGk,
    teamIds: [],
    endorsements: [],
    ...extra,
  };
}

export const ME_ID = 'me';

export const players: Player[] = [
  p(ME_ID, 'Rafi Ahmed', 'Dhanmondi', 'MID', {
    kit: '#FFC93C',
    number: 8,
    foot: 'Left',
    age: 26,
    bio: 'Box-to-box. Will run all night if the turf is booked till 2am.',
    availability: ['Tue', 'Thu', 'Fri'],
    lookingFor: 'players',
    teamIds: ['t-dhan'],
    form: ['W', 'W', 'D', 'L', 'W'],
    endorsements: [
      { label: 'Vision', count: 18 },
      { label: 'Work rate', count: 14 },
      { label: 'Always on time', count: 11 },
    ],
    stats: { matches: 64, goals: 23, assists: 31, cleanSheets: 0, motm: 9, wins: 37, draws: 10, losses: 17, rating: 7.6, reliability: 94 },
  }),
  p('p-sakib', 'Sakib Hasan', 'Mirpur', 'FWD', {
    age: 23,
    bio: 'Quick on the turn. Looking for a Friday team that actually shows up.',
    availability: ['Fri', 'Sat'],
    lookingFor: 'team',
    endorsements: [{ label: 'Finishing', count: 22 }, { label: 'Pace', count: 15 }],
    stats: { matches: 51, goals: 44, assists: 9, cleanSheets: 0, motm: 12, wins: 26, draws: 8, losses: 17, rating: 7.9, reliability: 88 },
  }),
  p('p-tasnia', 'Tasnia Rahman', 'Banani', 'DEF', {
    age: 22,
    bio: 'Played for my university. Reads the game, talks a lot at the back.',
    availability: ['Wed', 'Sat'],
    lookingFor: 'team',
    form: ['W', 'W', 'W', 'D', 'W'],
    endorsements: [{ label: 'Organiser', count: 19 }, { label: 'Tackling', count: 12 }],
    stats: { matches: 38, goals: 4, assists: 7, cleanSheets: 11, motm: 6, wins: 24, draws: 6, losses: 8, rating: 7.8, reliability: 97 },
  }),
  p('p-imran', 'Imran Chowdhury', 'Uttara', 'GK', {
    age: 29,
    bio: 'Keeper. Yes, a real one. Bring your own gloves is fine, I have mine.',
    availability: ['Mon', 'Thu', 'Fri'],
    lookingFor: 'team',
    form: ['D', 'W', 'L', 'W', 'W'],
    endorsements: [{ label: 'Shot stopping', count: 25 }, { label: 'Calm', count: 9 }],
    stats: { matches: 72, goals: 0, assists: 3, cleanSheets: 21, motm: 10, wins: 38, draws: 14, losses: 20, rating: 7.4, reliability: 91 },
  }),
  p('p-nabil', 'Nabil Karim', 'Gulshan', 'MID', {
    age: 25,
    bio: 'Short passes, low ego. Free most weeknights after 9.',
    availability: ['Tue', 'Wed', 'Thu'],
    lookingFor: 'casual',
    teamIds: ['t-dhan'],
    endorsements: [{ label: 'Passing', count: 16 }],
    stats: { matches: 44, goals: 12, assists: 20, cleanSheets: 0, motm: 4, wins: 22, draws: 9, losses: 13, rating: 7.1, reliability: 86 },
  }),
  p('p-mahin', 'Mahin Islam', 'Bashundhara', 'FWD', {
    age: 21,
    bio: 'Left wing. Will cut inside every time and you still won’t stop it.',
    foot: 'Left',
    availability: ['Fri', 'Sat', 'Sun'],
    lookingFor: 'team',
    form: ['L', 'W', 'W', 'W', 'D'],
    endorsements: [{ label: 'Dribbling', count: 20 }],
    stats: { matches: 29, goals: 21, assists: 11, cleanSheets: 0, motm: 7, wins: 17, draws: 4, losses: 8, rating: 7.5, reliability: 82 },
  }),
  p('p-arif', 'Arif Hossain', 'Mohammadpur', 'DEF', {
    age: 31,
    bio: 'Old head. Organises a Thursday game, always short one or two.',
    availability: ['Thu'],
    lookingFor: 'players',
    teamIds: ['t-mpur'],
    endorsements: [{ label: 'Leadership', count: 13 }],
    stats: { matches: 120, goals: 9, assists: 18, cleanSheets: 30, motm: 8, wins: 61, draws: 25, losses: 34, rating: 7.2, reliability: 99 },
  }),
  p('p-rumana', 'Rumana Akter', 'Dhanmondi', 'MID', {
    age: 24,
    bio: 'Mixed games or women’s games, both good. Prefer competitive.',
    availability: ['Wed', 'Fri'],
    lookingFor: 'team',
    endorsements: [{ label: 'Engine', count: 17 }],
    stats: { matches: 33, goals: 8, assists: 15, cleanSheets: 0, motm: 5, wins: 19, draws: 5, losses: 9, rating: 7.6, reliability: 95 },
  }),
  p('p-jisan', 'Jisan Ali', 'Mirpur', 'FWD', {
    teamIds: ['t-mirpur'],
    stats: { matches: 40, goals: 26, assists: 6, cleanSheets: 0, motm: 6, wins: 20, draws: 6, losses: 14, rating: 7.0, reliability: 80 },
  }),
  p('p-fahim', 'Fahim Reza', 'Uttara', 'MID', {
    teamIds: ['t-uttara'],
    stats: { matches: 35, goals: 10, assists: 14, cleanSheets: 0, motm: 3, wins: 15, draws: 8, losses: 12, rating: 6.9, reliability: 84 },
  }),
  p('p-nafisa', 'Nafisa Haque', 'Kalabagan', 'MID', {
    age: 27,
    bio: 'Runs an after-work game most Thursdays. Mixed, friendly, always needs two more.',
    availability: ['Tue', 'Thu'],
    lookingFor: 'players',
    endorsements: [{ label: 'Organiser', count: 21 }, { label: 'Passing', count: 8 }],
    stats: { matches: 58, goals: 11, assists: 24, cleanSheets: 0, motm: 5, wins: 30, draws: 11, losses: 17, rating: 7.3, reliability: 98 },
  }),
  p('p-rakin', 'Rakin Chowdhury', 'Dhanmondi', 'GK', {
    age: 24,
    bio: 'Keeper who likes to play out from the back. Free most nights after 9.',
    availability: ['Wed', 'Thu', 'Sat'],
    lookingFor: 'team',
    endorsements: [{ label: 'Distribution', count: 12 }],
    stats: { matches: 41, goals: 0, assists: 5, cleanSheets: 13, motm: 4, wins: 21, draws: 7, losses: 13, rating: 7.2, reliability: 90 },
  }),
  p('p-shahriar', 'Shahriar Kabir', 'Mohammadpur', 'FWD', {
    age: 20,
    bio: 'Number nine. Fast, loud, and I track back when I’m told to.',
    availability: ['Thu', 'Fri'],
    lookingFor: 'team',
    endorsements: [{ label: 'Finishing', count: 9 }],
    stats: { matches: 22, goals: 19, assists: 4, cleanSheets: 0, motm: 5, wins: 12, draws: 3, losses: 7, rating: 7.4, reliability: 85 },
  }),
  p('p-ishrat', 'Ishrat Jahan', 'Gulshan', 'DEF', {
    age: 26,
    bio: 'Centre-back. Women’s league on Saturdays, mixed games any other night.',
    availability: ['Mon', 'Thu', 'Sat'],
    lookingFor: 'casual',
    endorsements: [{ label: 'Tackling', count: 14 }, { label: 'Calm', count: 6 }],
    stats: { matches: 47, goals: 3, assists: 6, cleanSheets: 15, motm: 6, wins: 27, draws: 8, losses: 12, rating: 7.5, reliability: 96 },
  }),
  p('p-tahmid', 'Tahmid Rahman', 'Shyamoli', 'DEF', {
    age: 28,
    bio: 'Full-back, overlaps a lot. Looking for a regular weeknight side.',
    availability: ['Tue', 'Thu'],
    lookingFor: 'team',
    endorsements: [{ label: 'Stamina', count: 10 }],
    stats: { matches: 36, goals: 2, assists: 9, cleanSheets: 8, motm: 2, wins: 18, draws: 6, losses: 12, rating: 6.9, reliability: 89 },
  }),
  p('p-ridwan', 'Ridwan Ahmed', 'Tejgaon', 'MID', {
    age: 30,
    bio: 'Office league veteran. Happy to fill in anywhere if you’re short.',
    availability: ['Thu', 'Fri', 'Sun'],
    lookingFor: 'casual',
    endorsements: [{ label: 'Reliable', count: 16 }],
    stats: { matches: 88, goals: 14, assists: 27, cleanSheets: 0, motm: 7, wins: 44, draws: 16, losses: 28, rating: 7.0, reliability: 97 },
  }),
  p('p-zarif', 'Zarif Hossain', 'Banani', 'FWD', {
    age: 22,
    bio: 'Winger. Rooftop games are my thing, the smaller the pitch the better.',
    foot: 'Both',
    availability: ['Wed', 'Thu', 'Fri'],
    lookingFor: 'team',
    endorsements: [{ label: 'Dribbling', count: 13 }],
    stats: { matches: 31, goals: 17, assists: 12, cleanSheets: 0, motm: 6, wins: 16, draws: 5, losses: 10, rating: 7.3, reliability: 83 },
  }),
  p('p-labiba', 'Labiba Noor', 'Dhanmondi', 'FWD', {
    age: 23,
    bio: 'Played futsal at school. Want more games close to Dhanmondi.',
    availability: ['Mon', 'Thu'],
    lookingFor: 'team',
    endorsements: [{ label: 'Pace', count: 11 }],
    stats: { matches: 19, goals: 12, assists: 6, cleanSheets: 0, motm: 3, wins: 10, draws: 3, losses: 6, rating: 7.1, reliability: 92 },
  }),
];

export const teams: Team[] = [
  { id: 't-dhan', name: 'Dhanmondi Lake FC', short: 'DLF', area: 'Dhanmondi', captainId: ME_ID, memberIds: [ME_ID, 'p-nabil', 'p-rakin', 'p-labiba', 'p-rumana'], kit: '#FFC93C', record: { w: 14, d: 3, l: 5 }, level: 'Competitive', openSpots: 2 },
  { id: 't-mirpur', name: 'Mirpur 10 Strikers', short: 'M10', area: 'Mirpur', captainId: 'p-jisan', memberIds: ['p-jisan', 'p-sakib', 'p-tahmid'], kit: '#4FA3FF', record: { w: 11, d: 4, l: 7 }, level: 'Competitive', openSpots: 1, wants: ['FWD'] },
  { id: 't-uttara', name: 'Uttara Sector 7', short: 'US7', area: 'Uttara', captainId: 'p-fahim', memberIds: ['p-fahim', 'p-imran'], kit: '#FF5A4E', record: { w: 9, d: 6, l: 6 }, level: 'Casual', openSpots: 3, wants: ['GK', 'DEF'] },
  { id: 't-mpur', name: 'Mohammadpur Old Boys', short: 'MOB', area: 'Mohammadpur', captainId: 'p-arif', memberIds: ['p-arif', 'p-shahriar'], kit: '#C9A7FF', record: { w: 18, d: 9, l: 10 }, level: 'League', openSpots: 2, wants: ['MID'] },
  { id: 't-banani', name: 'Banani Night Shift', short: 'BNS', area: 'Banani', captainId: 'p-tasnia', memberIds: ['p-tasnia', 'p-zarif', 'p-ishrat'], kit: '#EEF2E6', record: { w: 7, d: 2, l: 4 }, level: 'Competitive', openSpots: 0 },
  { id: 't-bash', name: 'Bashundhara Blocks', short: 'BBK', area: 'Bashundhara', captainId: 'p-mahin', memberIds: ['p-mahin', 'p-ridwan', 'p-nafisa'], kit: '#FF9F43', record: { w: 10, d: 1, l: 9 }, level: 'Casual', openSpots: 4 },
];

// Players list the teams whose squads they're in.
for (const pl of players) pl.teamIds = teams.filter((t) => t.memberIds.includes(pl.id)).map((t) => t.id);

const slots = (booked: number[], mine: number[] = []): Turf['slots'] =>
  [18, 19, 20, 21, 22, 23, 0, 1].map((hour) => ({
    hour,
    status: mine.includes(hour) ? 'mine' : booked.includes(hour) ? 'booked' : 'open',
  }));

export const turfs: Turf[] = [
  { id: 'f-dhan', name: 'Lakeview Rooftop Arena', area: 'Dhanmondi 27', address: 'Road 27, level 9 rooftop', rooftop: true, formats: ['5-a-side', '6-a-side'], pricePerHour: 3200, rating: 4.6, amenities: ['Floodlights', 'Changing room', 'Water'], slots: slots([18, 19, 21, 23], [22]), coords: { lat: 23.7547, lng: 90.3753 } },
  { id: 'f-mirpur', name: 'Mirpur Floodlight Park', area: 'Mirpur 10', address: 'Near Mirpur 10 circle', rooftop: false, formats: ['6-a-side', '7-a-side'], pricePerHour: 2600, rating: 4.3, amenities: ['Floodlights', 'Parking', 'Canteen'], slots: slots([20, 21, 22]), coords: { lat: 23.8069, lng: 90.3687 } },
  { id: 'f-banani', name: 'Banani Kickoff', area: 'Banani 11', address: 'Road 11, level 6', rooftop: true, formats: ['5-a-side'], pricePerHour: 4200, rating: 4.8, amenities: ['Floodlights', 'Showers', 'Bibs'], slots: slots([19, 20, 21, 22, 23]), coords: { lat: 23.7937, lng: 90.4066 } },
  { id: 'f-uttara', name: 'Sector 7 Turf', area: 'Uttara', address: 'Sector 7, Road 18', rooftop: false, formats: ['7-a-side'], pricePerHour: 3000, rating: 4.2, amenities: ['Floodlights', 'Parking'], slots: slots([18, 22, 23, 0]), coords: { lat: 23.8728, lng: 90.3984 } },
  { id: 'f-bash', name: 'Block C Arena', area: 'Bashundhara R/A', address: 'Block C, near Apollo', rooftop: false, formats: ['5-a-side', '7-a-side'], pricePerHour: 3500, rating: 4.5, amenities: ['Floodlights', 'Changing room', 'Café'], slots: slots([21, 22]), coords: { lat: 23.8193, lng: 90.4526 } },
  { id: 'f-mpur', name: 'Town Hall Pitch', area: 'Mohammadpur', address: 'Behind Town Hall market', rooftop: false, formats: ['6-a-side'], pricePerHour: 2400, rating: 4.0, amenities: ['Floodlights'], slots: slots([19, 20]), coords: { lat: 23.759, lng: 90.362 } },
  { id: 'f-kala', name: 'Kalabagan Cage', area: 'Kalabagan', address: 'Lake Circus, level 7 rooftop', rooftop: true, formats: ['5-a-side'], pricePerHour: 2500, rating: 4.4, amenities: ['Floodlights', 'Water'], slots: slots([18, 20, 23]), coords: { lat: 23.748, lng: 90.383 } },
  { id: 'f-shyamoli', name: 'Shyamoli Turf Club', area: 'Shyamoli', address: 'Ring Road, near Shishu Mela', rooftop: false, formats: ['6-a-side', '7-a-side'], pricePerHour: 2700, rating: 4.1, amenities: ['Floodlights', 'Parking'], slots: slots([18, 19, 21, 22, 23]), coords: { lat: 23.771, lng: 90.365 } },
  { id: 'f-hatir', name: 'Hatirjheel Five', area: 'Hatirjheel', address: 'Beside the lake, Begunbari', rooftop: false, formats: ['5-a-side', '6-a-side'], pricePerHour: 2800, rating: 4.3, amenities: ['Floodlights', 'Lake view', 'Café'], slots: slots([19, 20, 21]), coords: { lat: 23.759, lng: 90.401 } },
  { id: 'f-gulshan', name: 'Gulshan Sky Pitch', area: 'Gulshan 1', address: 'Gulshan Avenue, level 11', rooftop: true, formats: ['5-a-side'], pricePerHour: 4000, rating: 4.7, amenities: ['Floodlights', 'Showers', 'Bibs'], slots: slots([18, 19, 20, 21, 22, 0]), coords: { lat: 23.7806, lng: 90.417 } },
];

export const matches: Match[] = [
  { id: 'm-live1', tournamentId: 'tr-winter', turfId: 'f-dhan', homeId: 't-dhan', awayId: 't-mirpur', status: 'live', kickoff: '21:00', minute: 23, durationMin: 50, homeScore: 2, awayScore: 1, round: 'Group A',
    events: [
      { id: 'e1', minute: 0, type: 'kickoff', teamId: 't-dhan' },
      { id: 'e2', minute: 6, type: 'goal', teamId: 't-mirpur', playerId: 'p-jisan' },
      { id: 'e3', minute: 14, type: 'goal', teamId: 't-dhan', playerId: 'p-nabil', assistId: ME_ID },
      { id: 'e4', minute: 19, type: 'goal', teamId: 't-dhan', playerId: ME_ID },
    ] },
  { id: 'm-live2', tournamentId: 'tr-winter', turfId: 'f-dhan', homeId: 't-uttara', awayId: 't-mpur', status: 'live', kickoff: '21:00', minute: 31, durationMin: 50, homeScore: 0, awayScore: 0, round: 'Group A',
    events: [{ id: 'e5', minute: 0, type: 'kickoff', teamId: 't-uttara' }, { id: 'e6', minute: 17, type: 'yellow', teamId: 't-mpur', playerId: 'p-arif' }] },
  { id: 'm-up1', tournamentId: 'tr-winter', turfId: 'f-dhan', homeId: 't-banani', awayId: 't-bash', status: 'upcoming', kickoff: '22:15', refereeId: 'ref-shapla', minute: 0, durationMin: 50, homeScore: 0, awayScore: 0, round: 'Group A', events: [] },
  { id: 'm-fin1', tournamentId: 'tr-winter', turfId: 'f-dhan', homeId: 't-dhan', awayId: 't-uttara', status: 'finished', kickoff: 'Tue', minute: 50, durationMin: 50, homeScore: 3, awayScore: 1, round: 'Group A',
    events: [{ id: 'e7', minute: 9, type: 'goal', teamId: 't-dhan', playerId: ME_ID }] },
  { id: 'm-fin2', tournamentId: 'tr-winter', turfId: 'f-dhan', homeId: 't-mirpur', awayId: 't-mpur', status: 'finished', kickoff: 'Tue', minute: 50, durationMin: 50, homeScore: 2, awayScore: 2, round: 'Group A', events: [] },
];

export const lobbies: Lobby[] = [
  { id: 'l-1', turfId: 'f-mpur', hostId: 'p-arif', hour: 20, format: '6-a-side', size: 12, needed: 2, joinedIds: ['p-arif'], level: 'Casual', splitPerHead: 200, note: 'Thursday regulars, two dropped out. Bibs provided.' },
  { id: 'l-2', turfId: 'f-banani', hostId: 'p-tasnia', hour: 23, format: '5-a-side', size: 10, needed: 1, joinedIds: ['p-tasnia'], level: 'Competitive', splitPerHead: 420, note: 'Need a keeper. Mixed game, decent pace.', wants: ['GK'] },
  { id: 'l-3', turfId: 'f-bash', hostId: 'p-mahin', hour: 0, format: '7-a-side', size: 14, needed: 4, joinedIds: ['p-mahin'], level: 'Casual', splitPerHead: 250, note: 'Midnight kickabout after exams. Anyone welcome.' },
  { id: 'l-4', turfId: 'f-kala', hostId: 'p-nafisa', hour: 21, format: '5-a-side', size: 10, needed: 3, joinedIds: ['p-nafisa', 'p-ridwan'], level: 'Casual', splitPerHead: 250, note: 'After-work game, mixed. Bring a dark and a light shirt.', wants: ['MID', 'DEF'] },
];

export const tournaments: Tournament[] = [
  {
    id: 'tr-winter',
    name: 'Dhanmondi Winter Cup',
    turfId: 'f-dhan',
    format: '5-a-side',
    status: 'live',
    dates: 'Nov 3 – Nov 21',
    entryFee: 6000,
    prize: '৳60,000 + trophy',
    prizes: [
      { place: 'Winners', amount: 40000 },
      { place: 'Runners-up', amount: 15000 },
      { place: 'Golden Boot', amount: 5000 },
    ],
    organiser: 'Lakeview Rooftop Arena',
    teamIds: ['t-dhan', 't-mirpur', 't-uttara', 't-mpur', 't-banani', 't-bash'],
    maxTeams: 8,
    table: [
      { teamId: 't-dhan', p: 2, w: 1, d: 0, l: 0, gf: 5, ga: 2 },
      { teamId: 't-mirpur', p: 2, w: 0, d: 1, l: 0, gf: 3, ga: 4 },
      { teamId: 't-mpur', p: 2, w: 0, d: 1, l: 0, gf: 2, ga: 2 },
      { teamId: 't-uttara', p: 2, w: 0, d: 0, l: 1, gf: 1, ga: 3 },
      { teamId: 't-banani', p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0 },
      { teamId: 't-bash', p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0 },
    ],
    matchIds: ['m-live1', 'm-live2', 'm-up1', 'm-fin1', 'm-fin2'],
    bracket: [
      { round: 'Semi-finals', ties: [{ homeId: undefined, awayId: undefined }, { homeId: undefined, awayId: undefined }] },
      { round: 'Final', ties: [{}] },
    ],
  },
  {
    id: 'tr-bijoy',
    name: 'Bijoy Dibos Night Cup',
    turfId: 'f-mirpur',
    format: '7-a-side',
    status: 'registering',
    dates: 'Dec 12 – Dec 16',
    entryFee: 8000,
    prize: '৳1,00,000',
    prizes: [
      { place: 'Winners', amount: 60000 },
      { place: 'Runners-up', amount: 25000 },
      { place: 'Third place', amount: 10000 },
      { place: 'Player of the tournament', amount: 5000 },
    ],
    organiser: 'Mirpur Floodlight Park',
    closes: 'Dec 8',
    teamIds: ['t-mirpur', 't-mpur', 't-bash'],
    maxTeams: 16,
    table: [],
    matchIds: [],
    bracket: [],
  },
  {
    id: 'tr-banani',
    name: 'Banani Rooftop League',
    turfId: 'f-banani',
    format: '5-a-side',
    status: 'registering',
    dates: 'Every Wednesday, from Nov 19',
    entryFee: 4500,
    prize: '৳25,000 + season trophy',
    prizes: [
      { place: 'Champions', amount: 18000 },
      { place: 'Runners-up', amount: 7000 },
    ],
    organiser: 'Banani Kickoff',
    closes: 'Nov 17',
    teamIds: ['t-banani'],
    maxTeams: 10,
    table: [],
    matchIds: [],
    bracket: [],
  },
];

const now = Date.now();

/** Referees on turf staff. Owners assign them to bookings and cup fixtures. */
export const referees: Referee[] = [
  { id: 'ref-kamrul', name: 'Kamrul Islam', phone: '+880 1711 204455', turfIds: ['f-dhan', 'f-kala', 'f-hatir', 'f-mpur'], fee: 400, rating: 4.7, linked: true, ratings: 86 },
  { id: 'ref-shapla', name: 'Shapla Akter', phone: '+880 1819 330021', turfIds: ['f-banani', 'f-gulshan', 'f-dhan', 'f-kala'], fee: 450, rating: 4.8, linked: true, ratings: 64 },
  { id: 'ref-biplob', name: 'Biplob Das', phone: '+880 1552 908812', turfIds: ['f-mirpur', 'f-mpur', 'f-shyamoli', 'f-uttara', 'f-bash'], fee: 350, rating: 4.5, linked: true, ratings: 112 },
  { id: 'ref-rumi', name: 'Rumi Chowdhury', phone: '+880 1913 552210', turfIds: ['f-kala', 'f-hatir', 'f-mpur'], fee: 400, rating: 4.6, linked: true, ratings: 41 },
  { id: 'ref-jahid', name: 'Jahid Hasan', phone: '+880 1715 663301', turfIds: ['f-gulshan', 'f-banani', 'f-bash'], fee: 500, rating: 4.9, linked: true, ratings: 58 },
  { id: 'ref-tania', name: 'Tania Sultana', phone: '+880 1611 420987', turfIds: ['f-mirpur', 'f-shyamoli', 'f-uttara'], fee: 350, rating: 4.4, linked: true, ratings: 37 },
  { id: 'ref-sohel', name: 'Sohel Rana', phone: '+880 1817 774412', turfIds: ['f-dhan', 'f-kala', 'f-hatir'], fee: 400, rating: 4.5, linked: true, ratings: 29 },
];

export const chats: Chat[] = [
  { id: 'c-team', withId: 't-dhan', kind: 'team', unread: 2, messages: [
    { id: 'cm1', fromId: 'p-nabil', text: 'Bring the yellow bibs tonight', at: now - 1000 * 60 * 90 },
    { id: 'cm2', fromId: ME_ID, text: 'Got them. Reaching by 8:45', at: now - 1000 * 60 * 80 },
    { id: 'cm3', fromId: 'p-nabil', text: 'Mirpur lot are quick on the break, keep the shape', at: now - 1000 * 60 * 12 },
  ] },
  { id: 'c-tasnia', withId: 'p-tasnia', kind: 'dm', unread: 0, messages: [
    { id: 'cm4', fromId: 'p-tasnia', text: 'Saw you’re looking for a defender for the Winter Cup?', at: now - 1000 * 60 * 60 * 5 },
  ] },
];

/**
 * Tonight's bookings. Yours is 10pm at Lakeview, with ten people in. Every other
 * booked slot belongs to a team. Referees are assigned to about half of them.
 */
const others = players.filter((pl) => pl.id !== ME_ID).map((pl) => pl.id);
/** Other teams book the rest of tonight's slots. Your team's game is the 10pm above. */
const bookingTeams = teams.filter((t) => t.captainId !== ME_ID);
const tonight = nightKey(now);
/** Every other booking gets a referee who covers the turf and is free that hour. */
const refBusy = new Set([`${tonight}:22:ref-kamrul`]);
const refFor = (turfId: string, date: string, hour: number, n: number) => {
  if (n % 2) return undefined;
  const cover = referees.filter((r) => r.turfIds.includes(turfId));
  for (let i = 0; i < cover.length; i++) {
    const r = cover[(n + i) % cover.length];
    const key = `${date}:${hour}:${r.id}`;
    if (!refBusy.has(key)) {
      refBusy.add(key);
      return r.id;
    }
  }
  return undefined;
};
export const bookings: Booking[] = [
  {
    id: 'b-f-dhan-22',
    turfId: 'f-dhan',
    date: tonight,
    price: 3200,
    teamId: 't-dhan',
    refereeId: 'ref-kamrul',
    hour: 22,
    bookedById: ME_ID,
    label: 'Rafi Ahmed',
    paid: true,
    rosterIds: [ME_ID, 'p-nabil', 'p-sakib', 'p-tasnia', 'p-imran', 'p-mahin', 'p-rumana', 'p-jisan', 'p-fahim', 'p-arif'],
    checkedInIds: [],
    gameIds: [],
  },
  ...turfs.flatMap((t, ti) =>
    t.slots
      .filter((sl) => sl.status === 'booked')
      .map((sl, si): Booking => {
        const team = bookingTeams[(ti + si) % bookingTeams.length];
        const start = (ti * 3 + si * 2) % others.length;
        const roster = [...others.slice(start), ...others].slice(0, 8);
        return {
          id: `b-${t.id}-${sl.hour}`,
          turfId: t.id,
          date: tonight,
          price: t.pricePerHour,
          teamId: team.id,
          refereeId: refFor(t.id, tonight, sl.hour, ti + si),
          hour: sl.hour,
          bookedById: team.captainId,
          label: team.name,
          paid: (ti + si) % 3 !== 0,
          rosterIds: [...new Set(roster)],
          checkedInIds: [],
          gameIds: [],
        };
      }),
  ),
];

/**
 * The last two weeks of games at every turf, already played. This is what an
 * owner's This week and Statements screens add up. A few are still unpaid.
 */
export const pastBookings: Booking[] = turfs.flatMap((t, ti) =>
  Array.from({ length: 14 }, (_, back) => back + 1).flatMap((back) => {
    const date = shiftNight(tonight, -back);
    const count = 3 + ((ti * 7 + back * 3) % 4);
    return t.slots.slice(0, count).map((sl, si): Booking => {
      const team = teams[(ti + back + si) % teams.length];
      return {
        id: `b-${t.id}-${date}-${sl.hour}`,
        turfId: t.id,
        date,
        price: t.pricePerHour,
        teamId: team.id,
        refereeId: refFor(t.id, date, sl.hour, back + si),
        hour: sl.hour,
        bookedById: team.captainId,
        label: team.name,
        // Older games are settled; a handful from this week still owe.
        paid: back > 6 || (ti + back + si) % 5 !== 0,
        rosterIds: [],
        checkedInIds: [],
        gameIds: [],
      };
    });
  }),
);

/* ---------- Turf business ---------- */

const DAY = 24 * 60 * 60 * 1000;

export const plans: Plan[] = turfs.flatMap((t) => [
  { id: `${t.id}-monthly`, turfId: t.id, name: 'Monthly member', price: 1500, kind: 'monthly', blurb: '10% off every booking and first pick of weekend slots' },
  { id: `${t.id}-pass10`, turfId: t.id, name: '10-game pass', price: 2200, kind: 'pass', games: 10, blurb: 'Ten drop-in games, use them any night' },
]);

const walkInNames = [
  'Tanvir Hasan',
  'Ayesha Siddiqua',
  'Rakib Uddin',
  'Nusrat Jahan',
  'Shuvo Das',
  'Farhan Kabir',
  'Mehedi Hasan',
  'Sadia Islam',
  'Zubair Rahman',
  'Opu Barua',
];

/** Days from now each member is paid up to: a few overdue, a few due this week, the rest fine. */
const paidOffsets = [-9, -2, 2, 4, 6, 11, 14, 17, 19, 21, 23, 25, 27, 29];
const methods: PayMethod[] = ['bKash', 'bKash', 'Nagad', 'Card', 'bKash', 'Card'];

export const members: Member[] = turfs.flatMap((t, ti) => {
  const people = [
    ...players.slice(1, 6).map((pl) => ({ name: pl.name, playerId: pl.id as string | undefined })),
    ...walkInNames.map((name) => ({ name, playerId: undefined })),
  ];
  return paidOffsets.map((off, i) => {
    const who = people[(i + ti * 2) % people.length];
    return {
      id: `mem-${t.id}-${i}`,
      turfId: t.id,
      name: who.name,
      phone: `+880 17${(11 + i * 7 + ti) % 100} ${String(200000 + i * 37111 + ti * 911).slice(0, 6)}`,
      playerId: who.playerId,
      planId: i % 3 === 2 ? `${t.id}-pass10` : `${t.id}-monthly`,
      joinedAt: now - (60 + i * 9) * DAY,
      paidUntil: now + off * DAY,
      gamesThisMonth: (i * 5 + ti) % 9,
    };
  });
});

// Rafi is a monthly member at his local rooftop.
members.push({
  id: 'mem-me-f-dhan',
  turfId: 'f-dhan',
  name: 'Rafi Ahmed',
  phone: '+880 1712 345678',
  playerId: ME_ID,
  planId: 'f-dhan-monthly',
  joinedAt: now - 75 * DAY,
  paidUntil: now + 18 * DAY,
  gamesThisMonth: 6,
});

export const payments: Payment[] = turfs.flatMap((t) => {
  const mine = members.filter((m) => m.turfId === t.id);
  const out: Payment[] = [];
  mine.forEach((m, i) => {
    const plan = plans.find((pl) => pl.id === m.planId)!;
    out.push({
      id: `pay-${m.id}`,
      turfId: t.id,
      memberId: m.id,
      payer: m.name,
      amount: plan.price,
      method: methods[i % methods.length],
      purpose: plan.name,
      at: m.paidUntil - 30 * DAY,
    });
  });
  bookings
    .filter((b) => b.turfId === t.id && b.paid)
    .forEach((b, i) => {
      out.push({
        id: `pay-${b.id}`,
        turfId: t.id,
        payer: b.label,
        amount: t.pricePerHour,
        method: methods[(i + 1) % methods.length],
        purpose: `Booking, ${b.hour % 12 || 12}${b.hour < 12 ? 'am' : 'pm'} tonight`,
        at: now - (i + 1) * 3 * 60 * 60 * 1000,
      });
    });
  return out.filter((p) => p.at <= now).sort((a, b) => b.at - a.at);
});

/* ---------- Wallet ---------- */

const H = 60 * 60 * 1000;
/** A little history so the wallet isn't empty on first open. */
export const walletTxns: WalletTxn[] = [
  { id: 'w-1', amount: 2000, title: 'Top up', kind: 'topup', method: 'Bangla QR', at: now - 50 * H, ref: 'SSL2611040091' },
  { id: 'w-2', amount: -320, title: 'Lakeview Rooftop Arena, your share', kind: 'split', method: 'Wallet', at: now - 47 * H },
  { id: 'w-3', amount: 1500, title: 'Top up', kind: 'topup', method: 'Bangla QR', at: now - 26 * H, ref: 'SSL2611050417' },
  { id: 'w-4', amount: -250, title: 'Kalabagan Cage, paid by Bangla QR', kind: 'qr', method: 'Bangla QR', at: now - 22 * H },
  { id: 'w-5', amount: 500, title: 'Golden Boot, Dhanmondi Night League', kind: 'prize', method: 'Wallet', at: now - 6 * H },
];

/* ---------- At the turf ---------- */

const RENTALS: Omit<ShopItem, 'id' | 'turfId' | 'stock'>[] = [
  { kind: 'rental', name: 'Turf boots', detail: 'Sizes 6 to 11, cleaned after every game', price: 150, art: 'boot', tone: 'carbon', sizes: ['6', '7', '8', '9', '10', '11'] },
  { kind: 'rental', name: 'Kit set', detail: 'Shirt and shorts, washed', price: 120, art: 'shirt', tone: 'ocean', sizes: ['S', 'M', 'L', 'XL'] },
  { kind: 'rental', name: 'Match ball', detail: 'Size 5, pumped and ready', price: 100, art: 'ball', tone: 'teal' },
  { kind: 'rental', name: 'Keeper gloves', detail: 'One pair, sizes 8 to 10', price: 80, art: 'gloves', tone: 'coral', sizes: ['8', '9', '10'] },
  { kind: 'rental', name: 'Bibs, set of 7', detail: 'Two colours to pick sides', price: 60, art: 'bib', tone: 'ember' },
];
const DRINKS: Omit<ShopItem, 'id' | 'turfId' | 'stock'>[] = [
  { kind: 'drink', name: 'Red Bull', detail: '250 ml can, ice cold', price: 310, art: 'redbull', tone: 'ocean', machine: 'Machine 1', slot: 'A1' },
  { kind: 'drink', name: 'Electrolyte', detail: '500 ml, lemon', price: 70, art: 'bottle', tone: 'sun', machine: 'Machine 1', slot: 'A2' },
  { kind: 'drink', name: 'Mineral water', detail: '500 ml bottle', price: 30, art: 'bottle', tone: 'ocean', machine: 'Machine 1', slot: 'B1' },
  { kind: 'drink', name: 'Cola', detail: '250 ml can', price: 60, art: 'can', tone: 'coral', machine: 'Machine 1', slot: 'B2' },
];

/** Each demo turf has one drinks machine, the same ids as supabase/seed.sql. */
export const machineIdFor = (turfId: string) => `vm-${turfId.slice(2)}`;

export const machines: VendingMachine[] = turfs.map((t) => ({ id: machineIdFor(t.id), turfId: t.id, name: 'Drinks machine', firmware: '1.0.0', lastSeen: now }));

/** What each turf rents and sells tonight. Stock differs so some things run out. */
export const shopItems: ShopItem[] = turfs.flatMap((t, ti) => [
  ...RENTALS.map((r, i) => ({ ...r, id: `${t.id}-r${i}`, turfId: t.id, stock: (ti + i * 3) % 7 === 0 ? 0 : 2 + ((ti * 5 + i * 3) % 9) })),
  ...DRINKS.map((d, i) => ({ ...d, id: `${t.id}-d${i}`, turfId: t.id, machineId: machineIdFor(t.id), stock: (ti + i) % 9 === 4 ? 0 : 4 + ((ti * 7 + i * 5) % 18) })),
]);
