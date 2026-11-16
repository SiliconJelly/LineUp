import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { AppState } from 'react-native';

/**
 * The way back from the wallet app. No app can pull itself to the front, so
 * when a machine payment lands while you're still in bKash, LineUp posts a
 * notification: one tap and you're back watching your drink drop.
 */
Notifications.setNotificationHandler({
  // In LineUp already: the screen shows it, no banner needed.
  handleNotification: async () => ({ shouldShowBanner: false, shouldShowList: false, shouldPlaySound: false, shouldSetBadge: false }),
});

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
