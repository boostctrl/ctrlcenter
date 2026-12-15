// Signing out, from any of the three places that offer it (the portal, the
// corner menu, the account page): the session ends on the server, then a
// full page load as a visitor — or, when the session came from a provider
// set to sign out there too (#504), on to the provider's sign-out page,
// which brings the browser back here.
import { flushAccountPrefs, leavePage } from "./account-prefs-client";

export async function signOut(): Promise<void> {
  let next = "/";
  // The page goes once signed out: until then it doesn't load again on its
  // own, which would cut the sign-out short. Brought back by Back from the
  // browser's cache, as it was, it goes on as any page does.
  const stay = leavePage();
  const back = (e: PageTransitionEvent) => {
    if (!e.persisted) return;
    window.removeEventListener("pageshow", back);
    stay();
  };
  window.addEventListener("pageshow", back);
  // A change still to reach the account (#637) goes first, while the
  // session that may send it still exists.
  await flushAccountPrefs();
  try {
    const res = await fetch("/api/logout", { method: "POST" });
    const body = (await res.json().catch(() => null)) as { redirect?: unknown } | null;
    if (typeof body?.redirect === "string" && /^https?:\/\//i.test(body.redirect)) next = body.redirect;
  } catch {
    // Signed out or not, the page reloads as whatever it now is.
  }
  // A full load on purpose: it drops the client state and router cache a
  // soft navigation would keep alive after sign-out.
  window.location.href = next;
}
