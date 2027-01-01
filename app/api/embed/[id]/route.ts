import { NextRequest } from "next/server";
import { readPublicConfig } from "@/lib/api-auth";
import { FILE_POLICY, embedPolicy } from "@/lib/csp";
import { EMBED_LABEL, embedOrigin, embedSandbox, sameHost } from "@/lib/embed";
import { escapeHtml } from "@/lib/webhook-email";
import { activeEmbeds } from "@/lib/nav";
import { publicOrigin } from "@/lib/public-origin";

// The page an embed card frames (#1439): one of this site's with nothing in
// it but the other page's frame, held to what the card allows. Its policy
// names that page's address and no other (lib/embed.ts says why it's here
// and not on the board's). For whoever can see the card, on a board they can
// open; a card that isn't theirs answers as one that isn't there.
export const dynamic = "force-dynamic";

// The proxy sends no policy for this address, so every answer has its own.
const headers = (policy: string) => ({
  "Content-Type": "text/html; charset=utf-8",
  "Content-Security-Policy": policy,
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
});

// What the page around the frame tells the card, that only a browser knows: all
// of it each time, and kept on the page, for a card that wasn't listening yet.
// `shown`: something is in the frame. `over`: it was held to the policy, as the
// page sent it on somewhere else ("moved") or somebody followed a link there
// ("link"), or the page doesn't answer this browser either ("down"). `up`: it
// does, asked to look.
//
// A page that moves on by itself does it before anything is shown, or at once.
const AT_ONCE_MS = 200;
const LOOK_MS = 30_000;
const watch = (url: string) => `
const said = { shown: false, up: false, over: null, to: null };
const say = (more) => {
  Object.assign(said, more);
  document.documentElement.setAttribute("data-embed", JSON.stringify(said));
  parent.postMessage({ embed: said }, location.origin);
};
let since = 0, led = false, looking = false;
say({});
document.addEventListener("load", (e) => {
  if (e.target.localName !== "iframe" || since || said.over) return;
  since = performance.now();
  say({ shown: true });
}, true);
addEventListener("securitypolicyviolation", (e) => {
  if (e.effectiveDirective !== "frame-src") led = true;
  else say({ over: since && performance.now() - since > ${AT_ONCE_MS} ? "link" : "moved", to: e.blockedURI });
});
addEventListener("message", (e) => {
  if (looking || e.source !== parent || e.origin !== location.origin || e.data !== "embed:look") return;
  looking = true;
  const stop = new AbortController();
  setTimeout(() => stop.abort(), ${LOOK_MS});
  // As the frame asks it: a camera may have no answer to less. Only whether
  // one comes is known here, and no more of it is waited for.
  fetch(${JSON.stringify(url).replaceAll("<", "\\u003c")}, { mode: "no-cors", credentials: "include", cache: "no-store", signal: stop.signal }).then(
    () => { stop.abort(); say({ up: true }); },
    () => setTimeout(() => { if (!said.over) say(led ? { up: true } : { over: "down" }); }, 50)
  );
});
`;

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { config, viewer } = await readPublicConfig(request);
  const { id } = await params;
  const w = activeEmbeds(config, viewer).find((e) => e.id === id);
  const origin = w && embedOrigin(w.url);
  if (!w || !origin) return new Response("Not found", { status: 404, headers: { ...headers(FILE_POLICY), "Content-Type": "text/plain; charset=utf-8" } });
  const nonce = crypto.randomUUID();
  const sandbox = embedSandbox(w.allow, sameHost(origin, publicOrigin(request)));
  const page = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="robots" content="noindex">
<title>${escapeHtml(w.title.trim() || EMBED_LABEL)}</title>
<style nonce="${nonce}">:root { color-scheme: light dark; } html, body { height: 100%; margin: 0; } iframe { display: block; width: 100%; height: 100%; border: 0; }</style>
<script nonce="${nonce}">${watch(w.url.trim())}</script>
</head>
<body><iframe src="${escapeHtml(w.url.trim())}" title="${escapeHtml(w.title.trim() || EMBED_LABEL)}" sandbox="${sandbox}" referrerpolicy="no-referrer"></iframe></body>
</html>
`;
  return new Response(page, { headers: headers(embedPolicy(origin, nonce)) });
}
