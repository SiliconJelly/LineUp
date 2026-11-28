/** The web has no wallet apps to come back from, and no native push. */
export async function askToNotify() {}
export async function notifyPaid(_title: string, _body: string, _url: string) {}
export async function notifyLocal(_title: string, _body: string, _url: string) {}
export function listenForTaps() {
  return () => {};
}
export async function getExpoPushToken(): Promise<null> {
  return null;
}
