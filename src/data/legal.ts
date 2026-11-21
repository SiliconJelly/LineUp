/**
 * Who runs LineUp and how to reach them, as the privacy policy and terms say.
 * Set these to your real company details and support inbox before submitting
 * to the App Store and Google Play: both stores check that the contact works.
 */
export const LEGAL = {
  operator: 'SiliconJelly',
  city: 'Dhaka, Bangladesh',
  email: 'support@lineup.app',
  updated: '16 November 2026',
};

export type LegalSection = { heading: string; body: string[] };

export const privacy: LegalSection[] = [
  {
    heading: 'Who we are',
    body: [
      `LineUp is run by ${LEGAL.operator} in ${LEGAL.city}. This policy says what we collect when you use LineUp, why, who can see it and how to delete it. Questions go to ${LEGAL.email}.`,
    ],
  },
  {
    heading: 'What we collect',
    body: [
      'Your mobile number, to sign you in with a text code, and your name.',
      'What you add to your player card: area, position, the evenings you play, kit colour, shirt number, a short bio and, if you add one, a photo. Anyone who can see your card sees the photo; remove it from Me any time.',
      'Your games: bookings, check-ins, and what the referee records in games you play, such as goals, assists, cards, fouls and substitutions, plus the result the captains confirm.',
      'Payments and points: what you paid for, how much, the method and the payment reference. Card, bank and mobile wallet details stay with your bank or wallet and the payment provider, and never reach us.',
      'Rentals and drinks you buy at a turf: what, when, which machine, the pickup code, and whether you paid with points or a wallet app.',
      'If you run a turf: your name as on your national ID, the last four digits of the ID, photos of the ID and your trade licence, and the bKash, Nagad, Rocket or bank account we pay you into. These are used only to verify you and pay you, and only LineUp’s verification team sees them.',
      'If you referee: the turf that added you gives us your name and number, so your matches are waiting when you sign in.',
      'Messages you send in LineUp chats, and any reports or blocks you make.',
      'Location, only if you allow it. Your phone uses it to show turfs and games near you, and sends it once when you check in so the turf knows you’re there. We don’t store it or follow you in the background.',
      'The camera, only to scan a QR code or take your card photo. Scans never leave your phone; a card photo is uploaded only when you choose it.',
      'Bluetooth, only on the drinks machine screen, to find the machine you’re standing at and pass it your paid order. We don’t scan for anything else or keep a record of where you’ve been.',
    ],
  },
  {
    heading: 'How we use it',
    body: [
      'To run LineUp: bookings, open games, the referee’s scoreboard, your stats, cups, memberships, payments and chat.',
      'To keep games fair and people safe, including reviewing reports.',
      'To give turfs the statements they need for their own accounts.',
      'We don’t show ads, sell your data or track you across other apps and websites.',
    ],
  },
  {
    heading: 'Who sees what',
    body: [
      'Anyone: your player card (name, position, area, kit and stats) and results of games.',
      'Players in your games: the line-ups and the referee’s timeline.',
      'A turf’s staff: bookings at their turf, memberships and payments made to them, and the name and number on a membership you buy there.',
      'Referees: the line-ups of matches they run.',
      'Never public: your phone number, your payments, your LineUp balance and your messages, which only people in that chat can read.',
    ],
  },
  {
    heading: 'Services we use',
    body: ['Supabase hosts our database, EPS processes payments, and an SMS provider delivers sign-in codes. Each handles your data only to provide that service to us.'],
  },
  {
    heading: 'How long we keep it',
    body: [
      'Your account and player card stay until you delete them.',
      'Payment records stay as long as the law requires for financial records, because turfs need them for their accounts.',
      'Game results stay after you delete your account, without your name, so other players’ stats and cup tables remain correct. Messages you sent stay in the chat without your name.',
    ],
  },
  {
    heading: 'Your choices',
    body: [
      'Edit your player card at any time. Block or report anyone from their profile or a chat.',
      'Delete your account in Settings. It removes your sign-in, your profile and everything linked only to you, straight away.',
      `To get a copy of your data or ask anything else, email ${LEGAL.email}.`,
    ],
  },
  {
    heading: 'Children',
    body: ['LineUp isn’t for children under 13. If you think a child under 13 has an account, tell us and we’ll delete it.'],
  },
  {
    heading: 'Changes',
    body: [`If this policy changes in a way that matters, we’ll tell you in the app first. Last updated ${LEGAL.updated}.`],
  },
];

export const terms: LegalSection[] = [
  {
    heading: 'Using LineUp',
    body: [
      `These terms are between you and ${LEGAL.operator}. By signing in you agree to them.`,
      'You need to be at least 13. Use your own mobile number and your real name, and keep one account.',
    ],
  },
  {
    heading: 'Bookings and payments',
    body: [
      'Turfs set their own prices. What you pay for a slot, membership or cup entry goes to the turf.',
      'Online payments are processed by EPS. A booked game cancelled 48 hours or more before kick-off is refunded to the account each player paid from, less a ৳50 fee per player. Cancelled later, nothing is refunded: what each player paid becomes credit at that turf for 30 days. Either way the team can book there a day before anyone else for 30 days. A game that never fills, or that the turf cancels, is refunded in full. Money a single player pays to join a game is not refunded if they cancel or don’t turn up. Cash paid at the desk is between you and the turf.',
      'Each turf’s own rules apply there.',
    ],
  },
  {
    heading: 'LineUp points',
    body: [
      'Points are how you pay inside LineUp. One point is worth ৳1. You buy them by scanning a Bangla QR code with any bank or mobile wallet app.',
      'Points pay for bookings, cup entries, desk payments, and rentals and drinks at a turf. They aren’t a bank account, don’t earn interest and can’t be sent to other people.',
      `If you want to close your account with points left, email ${LEGAL.email} first and we’ll refund them to the account you paid from.`,
    ],
  },
  {
    heading: 'Rentals and drinks at a turf',
    body: [
      'Rentals (boots, kits, balls, gloves, bibs) are the turf’s. Collect them at the desk with your pickup code and hand them back at the end of your slot. If something isn’t returned or comes back damaged, the turf may charge you for it.',
      'Drinks come from the turf’s LineUp machine. Pay with points, or with bKash, Nagad, Rocket or any bank app by scanning the QR on the machine’s screen. The QR is for one drink and lasts three minutes.',
      'If the machine can’t drop your drink after you’ve paid, you get the full amount back as points straight away. If you pay after the QR has run out or been cancelled, the money is kept as points too, so it’s never lost.',
    ],
  },
  {
    heading: 'Games, referees and results',
    body: [
      'Referees record what happens in a match. The two captains confirm the result, then it counts towards everyone’s stats and the cup table.',
      'If a captain disputes a result, the turf looks at the referee’s timeline and decides. A result nobody disputes within 24 hours counts.',
    ],
  },
  {
    heading: 'Cups and prize money',
    body: [
      'Cups are organised by turfs, who set the rules and pay the prizes. Prizes are won on the turf: there’s no betting or chance involved.',
      'Apple and Google aren’t sponsors of any cup and aren’t involved in them.',
    ],
  },
  {
    heading: 'How to behave',
    body: [
      'No abuse, threats, hate, spam or scams, and no fake profiles or fake results.',
      'We can remove content and suspend accounts that break these rules. Report anything that does from a profile or a chat.',
    ],
  },
  {
    heading: 'Our responsibility',
    body: [
      'Football has risks. You play at your own risk, and turfs are responsible for their grounds and facilities.',
      'Turf owners confirm who they are and that they run the turf before players can book it. Referees are added by the turfs they work for.',
      'LineUp connects players, turfs and referees. We work to keep it running and accurate, but we can’t promise it’s never down or never wrong.',
    ],
  },
  {
    heading: 'Changes and law',
    body: [`We’ll tell you in the app before these terms change in a way that matters. The laws of Bangladesh apply. Last updated ${LEGAL.updated}.`],
  },
];
