// Content-Security-Policy, built per-request so script-src can use a nonce
// instead of 'unsafe-inline'. Set from the proxy (Next 16 proxy runs in the
// Node runtime and on every routed request), not next.config, because the nonce
// changes each request. Mirrors the directives that used to live in next.config.
//
// In production, scripts are allowed only via the nonce + 'strict-dynamic' (so
// Next's nonce'd bootstrap can load its chunks); 'self' is kept as a fallback
// for browsers without strict-dynamic. In dev we keep 'unsafe-inline'/'eval'
// for React Fast Refresh (a nonce + 'unsafe-inline' would cancel out anyway).
//
// style-src keeps 'unsafe-inline': inline style *attributes* (accent vars,
// animation delays, gradient previews) are pervasive and can't carry a nonce;
// CSS injection is far lower-risk than script injection.
export function contentSecurityPolicy(nonce: string, isDev: boolean): string {
  const scriptSrc = isDev
    ? "script-src 'self' 'unsafe-inline' 'unsafe-eval'"
    : `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'`;
  return [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "form-action 'self'",
    "img-src 'self' data: https:",
    "font-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    scriptSrc,
    // Client-side weather (Open-Meteo) and per-visitor location auto-detection
    // (IP lookup + reverse geocoding).
    "connect-src 'self' https://api.open-meteo.com https://geocoding-api.open-meteo.com https://ipwho.is https://api.bigdatacloud.net",
  ].join("; ");
}

// A file served by itself (an uploaded icon, a font, a badge, a poster) is no
// page, and needs none of what the policy above allows one. This is what each
// is held to when someone opens it at its own address, where an SVG is a
// document of its own. `default-src` doesn't stand in for the last three, so
// they're said too: nothing here allows what the page's policy refuses.
const CLOSED = "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
export const FILE_POLICY = CLOSED;
// An SVG draws with its own styles.
export const SVG_POLICY = `${CLOSED}; style-src 'unsafe-inline'`;
// An icon may hold pictures as well.
export const ICON_POLICY = `${SVG_POLICY}; img-src 'self' data:`;
// Something fetched from another server.
export const FETCHED_POLICY = `${CLOSED}; sandbox`;

// The page an embed card frames (#1439): one frame, of the one address the
// card has, by its name. It reaches nothing else, and only this site shows
// it. `origin` is embedOrigin's (lib/embed.ts), which lets through nothing a
// policy would read as more than one address.
export function embedPolicy(origin: string, nonce: string): string {
  return [
    "default-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'self'",
    `frame-src ${origin}`,
    // Its script asks whether the page answers, where the server got nothing.
    `connect-src ${origin}`,
    `style-src 'nonce-${nonce}'`,
    `script-src 'nonce-${nonce}'`,
  ].join("; ");
}
const EMBED = /^\/api\/embed\/[^/]+$/;
// Whether an address's route says its policy itself, which the proxy then
// leaves alone: it goes by the card.
export const saysItsOwn = (pathname: string): boolean => EMBED.test(pathname);

// Which addresses those are (#1339). The proxy sends the policy, as what it
// sets is what goes out in place of a route's own; each route still sets the
// same one, for an answer that didn't come through the proxy.
const FILES: [RegExp, string][] = [
  [/^\/api\/icons\/(?:cdn\/)?[^/]+$/, ICON_POLICY],
  [/^\/api\/fonts\/[^/]+$/, FILE_POLICY],
  [/^\/api\/status\/badge\/[^/]+$/, SVG_POLICY],
  [/^\/api\/media\/poster\/[^/]+$/, FETCHED_POLICY],
  // Where the proxy answers in its place.
  [EMBED, FILE_POLICY],
];

export function filePolicy(pathname: string): string | null {
  return FILES.find(([address]) => address.test(pathname))?.[1] ?? null;
}
