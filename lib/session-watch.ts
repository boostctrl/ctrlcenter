import type { NextRequest } from "next/server";
import { TRUSTED_PROXIES, addressPlace, clientIp, isCloudflareAddress } from "./rate-limit";
import { noteSessionAddress, sessionAccount, type SessionRecord } from "./sessions";
import { eventMeta, recordSecurityEvent } from "./security-events";
import { notifySecurityEvent } from "./security-alerts";

// A live session used from an address other than its sign-in's (#382): noted
// once per address, in the audit log and out through the Security channels,
// so a copied cookie announces itself the first time it's used elsewhere.
// Every admin API call passes through here (lib/api-auth adminSessionId), so
// a session that moved is seen on its first request from the new place; the
// admin's own phone changing networks is noted once per network. IPv6
// addresses count by their /64, so privacy extensions rotating inside one
// allotment don't raise it, and Cloudflare's servers count as one place
// (#675): behind Cloudflare, until TRUSTED_PROXIES names it, the address is
// whichever of its servers passed the request on, a new one every so often.
export async function watchSessionAddress(request: NextRequest, session: SessionRecord): Promise<void> {
  const ip = clientIp(request);
  if (!ip || !session.ip) return;
  const place = addressPlace(ip);
  if (place === addressPlace(session.ip)) return;
  if (session.addresses?.some((a) => addressPlace(a) === place)) return;
  // A session that signed in before TRUSTED_PROXIES named Cloudflare holds
  // one of its servers as its address. The first address of the visitor's
  // own it is used from becomes its own, quietly; a move from there is news.
  const fromCloudflare =
    TRUSTED_PROXIES.cloudflare &&
    isCloudflareAddress(session.ip) &&
    !session.addresses?.some((a) => !isCloudflareAddress(a));
  if (!(await noteSessionAddress(session.id, ip))) return;
  if (fromCloudflare) return;
  notifySecurityEvent(
    await recordSecurityEvent("session.moved", eventMeta(request, sessionAccount(session)), `signed in from ${session.ip}`)
  );
}
