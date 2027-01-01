// A card that shows another page in a frame (#1439): where it may point,
// what the page may do there, and whether a page lets itself be framed at
// all. Pure, for the card, its editor and the route that serves its frame.
//
// The card doesn't frame the page itself. It frames a page of this site's
// (app/api/embed/[id]/route.ts) that holds nothing but the other one's
// frame, and that page's policy alone names the other's address. In the
// board's own policy, every page would name the addresses on every board:
// someone who can't open a board would read what's on it from a header, and
// a board come to by a link, which keeps the policy of the page it was
// opened from, would show none of its frames.
import type { EmbedAllow } from "./schema";
import { isWebAddress } from "./urls";

export const EMBED_LABEL = "Embedded page";

// Its address as a policy names it, or null for one a policy can't: a host of
// letters, numbers, dots, dashes and underscores. A URL's host can hold more
// than that: `*`, which a policy reads as any host there is, and `;`, which
// starts another of its rules. Nor can a policy name an IPv6 address.
export function embedOrigin(url: string): string | null {
  if (!isWebAddress(url)) return null;
  const { origin, hostname, username, password } = new URL(url.trim());
  return /^[a-z0-9._-]+$/.test(hostname) && !username && !password ? origin : null;
}

// What's wrong with an address as one to frame, or null. One that's no
// address at all is addressProblem's to say (lib/urls.ts).
export function embedProblem(url: string): string | null {
  if (!isWebAddress(url) || embedOrigin(url)) return null;
  const { username, password, hostname } = new URL(url.trim());
  if (username || password) return "The address can't have a name and password in it: a browser doesn't send them from a card.";
  return hostname.startsWith("[") ? "A card can't show an IPv6 address. Give it the page's name instead." : "A card can't show an address with that name.";
}

// What each thing an admin can allow is to a browser. A new tab is one like
// any other, not held to what the card is. Moving the dashboard itself
// elsewhere, opening dialogs over it and saving files are never allowed.
const TOKENS: Record<EmbedAllow, string> = {
  scripts: "allow-scripts",
  storage: "allow-same-origin",
  forms: "allow-forms",
  popups: "allow-popups allow-popups-to-escape-sandbox",
};

// The frame's `sandbox`: only what's ticked, and with nothing ticked,
// nothing. `own`: the page is at this site's own address, where one with its
// storage and its scripts could take the frame's limits off and act as
// whoever is looking, so it never gets its storage.
export function embedSandbox(allow: readonly EmbedAllow[], own: boolean): string {
  return allow
    .filter((a) => !(own && a === "storage"))
    .map((a) => TOKENS[a])
    .join(" ");
}

// Whether two addresses are one host's, whatever each says of http, https and
// their own ports: a proxy can leave that out, or write it as no browser does.
export function sameHost(a: string, b: string): boolean {
  const host = (s: string) => s.toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "").replace(/:(80|443)$/, "");
  return host(a) === host(b);
}

// Changes with what the frame is made from, for its address: a frame is
// loaded again when its address changes, and not before.
export function embedVersion(w: { url: string; allow: readonly EmbedAllow[] }): string {
  let hash = 5381;
  for (const c of JSON.stringify([w.url, w.allow])) hash = ((hash * 33) ^ c.charCodeAt(0)) >>> 0;
  return hash.toString(36);
}

// The scheme and port an address has after going from http to https: a policy
// that names http://nas lets https://nas through as well.
const portOf = (u: URL) => u.port || (u.protocol === "https:" ? "443" : "80");
const upgraded = (from: URL, to: URL) => from.protocol === "http:" && to.protocol === "https:" && portOf(from) === "80" && portOf(to) === "443";

// Whether the frame follows a redirect: on the same address, or from http to
// https there.
export function embedFollows(from: URL, to: URL): boolean {
  return to.origin === from.origin || (to.hostname === from.hostname && upgraded(from, to));
}

// What asking the page told the server (lib/embed-ask.ts), for the card.
export type EmbedAnswer = {
  // Nothing answered. A browser may still be answered.
  silent: boolean;
  // It doesn't let itself be framed; `signedOut`: its sign-in page doesn't,
  // which someone signed in there never sees.
  refuses: "always" | "signedOut" | null;
  // Where it sends the server on to, when that's another address.
  sentTo: string | null;
  // What it sends that a frame has nothing to show for: a file to save, or an
  // error with no page to it.
  blank: { file: true } | { error: number } | null;
};

// What a frame shows: a page, words, pictures, a camera's too, sound and films.
// A browser saves anything else, and a card's frame saves nothing.
const SHOWN = /^(text\/(?!calendar|csv|vcard)|multipart\/x-mixed-replace|image\/|audio\/|video\/|application\/(json|xml|xhtml\+xml|[^;]+\+(json|xml)))/i;

export function blankAnswer({ status, type, disposition, length }: { status: number; type: string | null; disposition: string | null; length: string | null }): EmbedAnswer["blank"] {
  // One that's refused may be somebody else's to see.
  if (status >= 400) return length === "0" && ![401, 403, 407].includes(status) ? { error: status } : null;
  return /^\s*attachment/i.test(disposition ?? "") || (type?.trim() && !SHOWN.test(type.trim())) ? { file: true } : null;
}

// What a page's answer says about being framed.
export type FramingHeaders = { policy: string | null; frameOptions: string | null };

// Whether a page at `page` that answers with these lets `by` frame it, as a
// browser reads them: its policy's `frame-ancestors`, every one of them, and
// X-Frame-Options only where there's none.
export function letsFrame({ policy, frameOptions }: FramingHeaders, page: string, by: string): boolean {
  const [self, asker] = [new URL(page), new URL(by)];
  const ancestors = (policy ?? "").split(",").flatMap((one) => {
    const rule = one
      .split(";")
      .map((d) => d.trim().split(/\s+/))
      .find(([name]) => name.toLowerCase() === "frame-ancestors");
    return rule ? [rule.slice(1)] : [];
  });
  if (ancestors.length > 0) return ancestors.every((sources) => sources.some((s) => names(s.toLowerCase(), self, asker)));
  const said = new Set((frameOptions ?? "").split(",").flatMap((v) => v.trim().toLowerCase() || []));
  // Two that disagree are a refusal; one a browser doesn't know is nothing.
  if (said.size > 1) return !["deny", "sameorigin", "allowall"].some((v) => said.has(v));
  if (said.has("deny")) return false;
  return !said.has("sameorigin") || self.origin === asker.origin;
}

// Whether one source of a policy of `self`'s names `asker`.
function names(source: string, self: URL, asker: URL): boolean {
  if (source === "'none'") return false;
  if (source === "*") return true;
  if (source === "'self'") return self.origin === asker.origin || (self.hostname === asker.hostname && upgraded(self, asker));
  const schemeFits = (scheme: string) => asker.protocol === scheme || (scheme === "http:" && asker.protocol === "https:");
  if (/^[a-z][a-z0-9+.-]*:$/.test(source)) return schemeFits(source);
  const m = /^(?:([a-z][a-z0-9+.-]*:)\/\/)?(\*|(?:\*\.)?[^:/*]+)(?::(\*|\d+))?(?:\/.*)?$/.exec(source);
  if (!m) return false;
  const [, scheme, host, port] = m;
  if (!schemeFits(scheme ?? self.protocol)) return false;
  if (host !== "*" && (host.startsWith("*.") ? !asker.hostname.endsWith(host.slice(1)) : host !== asker.hostname)) return false;
  if (port === "*") return true;
  const own = portOf(asker);
  return port === undefined ? asker.port === "" : port === own || (port === "80" && own === "443" && asker.protocol === "https:");
}
