import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import { router } from 'expo-router';
import { Platform, AppState } from 'react-native';

/**
 * Push notification setup. Handles:
 * 1. Vend wallet-app-return (local notification when backgrounded)
 * 2. Remote push from the backend (seat requests, slot confirmed, etc.)
 * 3. Deep-linking from tapped notifications
 * 4. Expo push token registration
 */

Notifications.setNotificationHandler({
  handleNotification: async (notification) => {
    // Remote push from the backend: show it (banner + sound).
    const trigger = notification.request.trigger;
    if (trigger && 'type' in trigger && trigger.type === 'push') {
      return { shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false };
    }
    // Local (vend callback): the screen shows it, no banner needed.
    return { shouldShowBanner: false, shouldShowList: false, shouldPlaySound: false, shouldSetBadge: false };
  },
});

if (Platform.OS === 'android') {
  Notifications.setNotificationChannelAsync('default', {
    name: 'LineUp',
    importance: AndroidImportance.HIGH,
    sound: 'default',
  }).catch(() => {});
}

let asked = false;

/** Asked at the moment it helps: just before we send you to the wallet app. */
export async function askToNotify() {
  if (asked) return;
  asked = true;
  try {
    const now = await Notifications.getPermissionsAsync();
    if (!now.granted && now.canAskAgain) await Notifications.requestPermissionsAsync();
  } catch {
    // Notifications off: you come back by hand.
  }
}

/** Tells you it's paid, if you're still in the wallet app. */
export async function notifyPaid(title: string, body: string, url: string) {
  if (AppState.currentState === 'active') return;
  try {
    await Notifications.scheduleNotificationAsync({ content: { title, body, data: { url } }, trigger: null });
  } catch {
    // Not allowed: nothing to do.
  }
}

/** A local notification for demo mode events when the app is backgrounded. */
export async function notifyLocal(title: string, body: string, url: string) {
  if (AppState.currentState === 'active') return;
  try {
    await Notifications.scheduleNotificationAsync({ content: { title, body, data: { url }, sound: 'default' }, trigger: null });
  } catch {}
}

/** Opens the screen a tapped notification points at. Call once from the root layout. */
export function listenForTaps() {
  const go = (r: Notifications.NotificationResponse | null) => {
    const url = r?.notification.request.content.data?.url;
    if (typeof url === 'string' && url.startsWith('/')) router.push(url as never);
  };
  go(Notifications.getLastNotificationResponse());
  const sub = Notifications.addNotificationResponseReceivedListener(go);
  return () => sub.remove();
}

/**
 * Gets the Expo push token for this device. Returns null if permissions
 * aren't granted or something goes wrong. Asks for permission if needed.
 */
export async function getExpoPushToken(): Promise<{ token: string; platform: 'ios' | 'android' } | null> {
  try {
    const { status } = await Notifications.getPermissionsAsync();
    if (status !== 'granted') {
      const { status: s2 } = await Notifications.requestPermissionsAsync();
      if (s2 !== 'granted') return null;
    }
    const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId: undefined as unknown as string });
    return { token, platform: Platform.OS as 'ios' | 'android' };
  } catch {
    return null;
  }
}
