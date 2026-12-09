import { ANDROID_PACKAGE } from "./site";

const KEY = "nk_play";

/**
 * True when this page runs inside the NkapBook Play Store app.
 * The app opens the site with the referrer android-app://<package>; we remember that for the tab's
 * session, because later pages in the app have the site itself as referrer. Session storage keeps it
 * to the app's own tab, so the same phone's normal browser still shows the payment details.
 */
export function detectPlayApp(referrer: string, store: Pick<Storage, "getItem" | "setItem"> | null): boolean {
  if (referrer.startsWith(`android-app://${ANDROID_PACKAGE}`)) {
    try { store?.setItem(KEY, "1"); } catch {}
    return true;
  }
  try { return store?.getItem(KEY) === "1"; } catch { return false; }
}
