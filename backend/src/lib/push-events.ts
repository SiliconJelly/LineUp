/**
 * Push notification triggers for game events. Each function is fire-and-forget:
 * it looks up who to notify, what to say, and sends via the Expo Push API.
 * Called from controllers after the SQL action succeeds.
 */
import { asServer } from './supabase.js';
import { pushToUser, pushToUsers } from './push.js';

/** Looks up a profile name by user id using the server client. */
async function profileName(uid: string): Promise<string> {
  const admin = asServer();
  if (!admin) return 'Someone';
  const { data } = await admin.from('profiles').select('name').eq('id', uid).single();
  return data?.name?.split(' ')[0] ?? 'Someone';
}

/** Looks up the booker of a slot (via its booking row). */
async function slotBooker(bookingId: string): Promise<string | null> {
  const admin = asServer();
  if (!admin) return null;
  const { data } = await admin.from('bookings').select('booked_by_id').eq('id', bookingId).single();
  return data?.booked_by_id ?? null;
}

/** Looks up all paid seat holders for a slot. */
async function slotParticipants(bookingId: string): Promise<string[]> {
  const admin = asServer();
  if (!admin) return [];
  const { data } = await admin.from('booking_shares').select('player_id').eq('booking_id', bookingId).in('status', ['paid', 'given_up']);
  return [...new Set((data ?? []).map((r) => r.player_id).filter(Boolean) as string[])];
}

/** Slot info for notification copy. */
async function slotInfo(bookingId: string): Promise<{ turfName: string; hour: number } | null> {
  const admin = asServer();
  if (!admin) return null;
  const { data } = await admin
    .from('bookings')
    .select('hour, turfs!inner(name)')
    .eq('id', bookingId)
    .single();
  if (!data) return null;
  const turf = data.turfs as unknown as { name: string };
  return { turfName: turf.name, hour: data.hour };
}

function hourWord(h: number) {
  return `${h % 12 || 12}${h < 12 ? 'am' : 'pm'}`;
}

// ── Seat requests ──

/** Someone asked to join your slot → push to the booker. */
export function onSeatRequested(callerId: string, lobbyId: string): void {
  void (async () => {
    const admin = asServer();
    if (!admin) return;
    const { data } = await admin.from('seat_requests').select('booking_id:slot_id').eq('lobby_id', lobbyId).eq('player_id', callerId).order('created_at', { ascending: false }).limit(1).single();
    if (!data) return;
    const bookerId = await slotBooker(data.booking_id);
    if (!bookerId || bookerId === callerId) return;
    const name = await profileName(callerId);
    const info = await slotInfo(data.booking_id);
    const where = info ? `${hourWord(info.hour)} at ${info.turfName}` : 'your game';
    await pushToUser(bookerId, {
      title: `${name} wants to join`,
      body: `${name} asked to join ${where}. Open to approve or decline.`,
      url: `/requests`,
    });
  })();
}

/** Booker answered a seat request → push to the player who asked. */
export function onSeatAnswered(requestId: string, approve: boolean): void {
  void (async () => {
    const admin = asServer();
    if (!admin) return;
    const { data } = await admin.from('seat_requests').select('player_id, slot_id').eq('id', requestId).single();
    if (!data) return;
    const info = await slotInfo(data.slot_id);
    const where = info ? `${hourWord(info.hour)} at ${info.turfName}` : 'the game';
    if (approve) {
      await pushToUser(data.player_id, {
        title: `You're in! Pay to keep your seat`,
        body: `You've been approved for ${where}. Pay your share in 30 minutes.`,
        url: `/requests`,
      });
    } else {
      await pushToUser(data.player_id, {
        title: `Seat request declined`,
        body: `The booker declined your request for ${where}. Swipe for more games nearby.`,
        url: `/solo/deck`,
      });
    }
  })();
}

/** Booker invited someone directly → push to them. */
export function onSeatInvited(callerId: string, lobbyId: string, playerId: string): void {
  void (async () => {
    const name = await profileName(callerId);
    await pushToUser(playerId, {
      title: `${name} invited you to play`,
      body: `${name} reserved you a seat. Pay your share in 30 minutes to lock it in.`,
      url: `/requests`,
    });
  })();
}

// ── Slot lifecycle ──

/** Slot confirmed (price covered) → push to all participants. */
export function onSlotConfirmed(bookingId: string): void {
  void (async () => {
    const participants = await slotParticipants(bookingId);
    if (!participants.length) return;
    const info = await slotInfo(bookingId);
    const where = info ? `${hourWord(info.hour)} at ${info.turfName}` : 'Your game';
    await pushToUsers(participants, {
      title: `Game confirmed!`,
      body: `${where} is fully paid. See you on the turf.`,
      url: `/booking/${bookingId}`,
    });
  })();
}

/** Slot cancelled or released → push to all who had paid. */
export function onSlotReleased(bookingId: string, reason: string): void {
  void (async () => {
    const participants = await slotParticipants(bookingId);
    if (!participants.length) return;
    const info = await slotInfo(bookingId);
    const where = info ? `${hourWord(info.hour)} at ${info.turfName}` : 'The game';
    await pushToUsers(participants, {
      title: `Game cancelled`,
      body: `${where} was released: ${reason}. Your money is on its way back.`,
      url: `/wallet`,
    });
  })();
}

/** After a share is paid (wallet or gateway), check if the slot just got confirmed. */
export function checkShareConfirmed(shareRef: string): void {
  void (async () => {
    const admin = asServer();
    if (!admin) return;
    const { data } = await admin.from('booking_shares').select('booking_id').eq('id', shareRef).single();
    if (!data) return;
    const { data: booking } = await admin.from('bookings').select('paid').eq('id', data.booking_id).single();
    if (booking?.paid) onSlotConfirmed(data.booking_id);
  })();
}

// ── Chat ──

/** New chat message → push to the other person. */
export function onChatMessage(senderId: string, chatId: string): void {
  void (async () => {
    const admin = asServer();
    if (!admin) return;
    const { data } = await admin.from('chat_members').select('profile_id').eq('chat_id', chatId).neq('profile_id', senderId);
    if (!data?.length) return;
    const name = await profileName(senderId);
    const recipients = data.map((r) => r.profile_id);
    await pushToUsers(recipients, {
      title: name,
      body: 'Sent you a message',
      url: `/messages`,
    });
  })();
}

// ── Games ──

/** Game starting in ~1 hour → push to all roster players. Called from the jobs tick. */
export function onGameSoon(bookingId: string, rosterIds: string[]): void {
  void (async () => {
    if (!rosterIds.length) return;
    const info = await slotInfo(bookingId);
    const where = info ? `${hourWord(info.hour)} at ${info.turfName}` : 'Your game';
    await pushToUsers(rosterIds, {
      title: `Game in 1 hour`,
      body: `${where} kicks off soon. Head to the turf!`,
      url: `/booking/${bookingId}`,
    });
  })();
}
