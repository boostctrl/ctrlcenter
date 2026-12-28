// The address this app is reached at, as the browser sees it: behind a
// reverse proxy the request arrives as plain HTTP for the proxy's own host,
// and the forwarded headers say what the browser used.
//
// Anyone can send those headers. A sign-in provider only accepts the redirect
// address registered with it, so a forged one can't send a code anywhere
// else; what else is built from this must reach no one but who asked (the
// status feed keeps it out of shared caches).
import type { NextRequest } from "next/server";
import { siteLink } from "./urls";

export function originOf(headers: Pick<Headers, "get">, asked = { protocol: "http:", host: "localhost" }): string {
  const first = (h: string | null) => h?.split(",")[0]?.trim() || "";
  const proto = first(headers.get("x-forwarded-proto")) || asked.protocol.replace(/:$/, "");
  const host = first(headers.get("x-forwarded-host")) || headers.get("host") || asked.host;
  return `${proto}://${host}`;
}

export function publicOrigin(request: NextRequest): string {
  return originOf(request.headers, request.nextUrl);
}

// The same for something read away from the browser that asked, as the status
// feed is: the site's own address where the admin gave one, and `given` says
// so.
export function siteOrigin(siteUrl: string, asked: string): { origin: string; given: boolean } {
  const site = siteLink(siteUrl, "/").replace(/\/$/, "");
  return { origin: site || asked, given: site !== "" };
}
