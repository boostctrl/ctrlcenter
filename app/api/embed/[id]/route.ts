import { NextRequest } from "next/server";
import { readPublicConfig } from "@/lib/api-auth";
import { FILE_POLICY, embedPolicy } from "@/lib/csp";
import { EMBED_LABEL, embedOrigin, embedSandbox } from "@/lib/embed";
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

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { config, viewer } = await readPublicConfig(request);
  const { id } = await params;
  const w = activeEmbeds(config, viewer).find((e) => e.id === id);
  const origin = w && embedOrigin(w.url);
  if (!w || !origin) return new Response("Not found", { status: 404, headers: { ...headers(FILE_POLICY), "Content-Type": "text/plain; charset=utf-8" } });
  const nonce = crypto.randomUUID();
  const sandbox = embedSandbox(w.allow, origin === publicOrigin(request));
  // Its one script tells the card when the browser held the frame to the
  // policy: the page sent it on somewhere else, which nothing on the server
  // can tell for someone signed in there. The mark is for a card that wasn't
  // listening yet.
  const page = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="robots" content="noindex">
<title>${escapeHtml(w.title.trim() || EMBED_LABEL)}</title>
<style nonce="${nonce}">:root { color-scheme: light dark; } html, body { height: 100%; margin: 0; } iframe { display: block; width: 100%; height: 100%; border: 0; }</style>
<script nonce="${nonce}">addEventListener("securitypolicyviolation", () => { document.documentElement.setAttribute("data-blocked", ""); parent.postMessage("embed:blocked", location.origin); });</script>
</head>
<body><iframe src="${escapeHtml(w.url.trim())}" title="${escapeHtml(w.title.trim() || EMBED_LABEL)}" sandbox="${sandbox}" referrerpolicy="no-referrer"></iframe></body>
</html>
`;
  return new Response(page, { headers: headers(embedPolicy(origin, nonce)) });
}
