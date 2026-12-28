// The address this app is reached at, as the browser sees it: behind a
// reverse proxy the request arrives as plain HTTP for the proxy's own host,
// and the forwarded headers say what the browser used.
//
// Anyone can send those headers. A sign-in provider only accepts the redirect
// address registered with it, so a forged one can't send a code anywhere
// else; what else is built from this must reach no one but who asked (the
// status feed keeps it out of shared caches).
import type { NextRequest } from "next/server";

export function originOf(headers: Pick<Headers, "get">, asked = { protocol: "http:", host: "localhost" }): string {
  const first = (h: string | null) => h?.split(",")[0]?.trim() || "";
  const proto = first(headers.get("x-forwarded-proto")) || asked.protocol.replace(/:$/, "");
  const host = first(headers.get("x-forwarded-host")) || headers.get("host") || asked.host;
  return `${proto}://${host}`;
}

export function publicOrigin(request: NextRequest): string {
  return originOf(request.headers, request.nextUrl);
}
