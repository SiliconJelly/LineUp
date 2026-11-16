/** The web has no wallet apps to come back from. */
export async function askToNotify() {}
export async function notifyPaid(_title: string, _body: string, _url: string) {}
export function listenForTaps() {
  return () => {};
}
