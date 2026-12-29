// Normalizes what people paste into an app or bookmark URL field. A bare host
// ("plex.local:32400", "192.168.1.5:8096", "nas") is what homelab users type
// most often, and the http(s)-only schema used to reject it with an error
// (#277); assume http:// for those. Anything that already names a scheme is
// left alone, so a wrong one ("ftp://…") still reaches the schema's message.
export function withHttpScheme(input: string): string {
  // One slip from an address (#1406's try-out): "http//nas", "http:/nas".
  const value = input.trim().replace(/^(https?)(?::\/|\/\/)(?=[^/])/i, "$1://");
  if (value === "" || /^[a-z][a-z0-9+.-]*:\/\//i.test(value)) return value;
  return `http://${value.replace(/^\/+/, "")}`;
}

// Whether it's an address a browser or a web request can take.
export function isWebAddress(value: string): boolean {
  // A browser reads a space in the host as part of it, and the server refuses it.
  const v = value.trim();
  return /^https?:\/\/[^\s/]+(\/|\?|#|$)/i.test(v) && URL.canParse(v);
}

// What's wrong with an address someone typed, or null: "The address to open"
// and what follows it. A bare host is one, as withHttpScheme makes it.
export function addressProblem(name: string, value: string): string | null {
  const v = withHttpScheme(value);
  if (isWebAddress(v)) return null;
  if (/^https?:\/*$/i.test(v)) return `${name} needs a name or number after http://.`;
  if (/^[^/]*\/\/[^/]*\s/.test(v)) return `${name} has a space in it.`;
  return /^https?:\/\//i.test(v) ? `${name} isn't one a browser can open.` : `${name} has to start with http:// or https://.`;
}

// Where an app's check asks (#1406): its own address for that, when it has
// one, or else where the app opens.
export function checkedUrl(app: { url: string; checkUrl?: string }): string {
  return withHttpScheme(app.checkUrl ?? "") || app.url;
}

// A page of this site as a full address, for a message read away from it (an
// alert, #539): `path` ("/", "/b/infra") under the site address the admin
// gave (settings.siteUrl), or "" while there isn't one. A trailing slash on
// the address is dropped, so one under a path ("https://x/home/") works too.
export function siteLink(siteUrl: string, path: string): string {
  const base = siteUrl.trim().replace(/\/+$/, "");
  if (!/^https?:\/\/[^/]/i.test(base) || !URL.canParse(base)) return "";
  return `${base}${path.startsWith("/") ? path : `/${path}`}`;
}

// Whether an address is plain http, so whatever is sent to it crosses the
// network readable: a TrueNAS API key, which TrueNAS 25.04 and later revoke
// on arrival over http (#560).
export function isPlainHttp(url: string): boolean {
  return /^http:\/\//i.test(url.trim());
}

// Ports whose service doesn't speak HTTP, so a bare "host:port" on one of them
// is better watched by opening a TCP connection than by an HTTP request.
const TCP_PORTS = new Set([
  21, 22, 23, 25, 110, 139, 143, 445, 465, 587, 993, 995, 1883, 2049, 3306,
  3389, 5432, 5900, 6379, 8883, 11211, 27017,
]);

// A sensible check method for an app from what was typed in its URL field
// (#296): a bare "host:port" on a well-known non-HTTP port gets a TCP check,
// port 53 a DNS check, and everything else (any URL with a scheme, or a bare
// host on a web port) HTTP.
export function guessCheckType(input: string): "http" | "tcp" | "dns" {
  const value = input.trim();
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) return "http";
  const m = /^(?:\[[^\]]+\]|[^/:?#]+):(\d+)(?:[/?#]|$)/.exec(value);
  const port = m ? Number(m[1]) : null;
  if (port === 53) return "dns";
  if (port !== null && TCP_PORTS.has(port)) return "tcp";
  return "http";
}

// Where sign-in goes next (#23): the ?next= path the proxy set when it sent a
// signed-out visit to /admin/login, but only while it stays on this origin, so
// a crafted link can't turn sign-in into an open redirect. A pattern on the
// raw string can't promise that: the URL parser drops tabs and newlines, so
// "/\t/evil.example" passed a "not //" check and still left the site. So the
// path is resolved against `origin` (the page's location.origin) by that same
// parser, and only a result on this origin is followed, as its path, query and
// hash. Backslashes and control characters never appear in a path the proxy
// sets, so they're refused up front. Anything else lands on /admin.
// `fallback` is where a sign-in with no (or a bad) `next` lands: the portal
// from /admin/login, the dashboard from /login (#450).
export function safeNextPath(next: string | null, origin: string, fallback = "/admin"): string {
  if (!next?.startsWith("/") || /[\\\p{Cc}]/u.test(next)) return fallback;
  try {
    const base = new URL(origin);
    const url = new URL(next, base);
    const path = url.pathname + url.search + url.hash;
    // "/.//evil.example" resolves here to the path "//evil.example", which
    // the browser would then read as another host.
    if (url.origin === base.origin && !path.startsWith("//")) return path;
  } catch {
    // Unparseable, like "//[" (a host that isn't one): not a path here.
  }
  return fallback;
}
