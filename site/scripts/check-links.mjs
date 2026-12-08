// After a build: every link between the site's own pages goes to a page, and
// to a heading on it, that exists. Also that no page still links to the site
// root without its /ctrlcenter/.
import fs from "node:fs";
import path from "node:path";

const DIST = path.resolve(import.meta.dirname, "..", "dist");
const BASE = "/ctrlcenter/";
const SITE = "https://boostctrl.github.io";

const files = fs.readdirSync(DIST, { recursive: true }).map(String);
const pages = files.filter((f) => f.endsWith(".html"));
const html = new Map(pages.map((f) => [f, fs.readFileSync(path.join(DIST, f), "utf8")]));
const ids = new Map([...html].map(([f, text]) => [f, new Set([...text.matchAll(/\sid="([^"]+)"/g)].map((m) => decode(m[1])))]));

function decode(s) {
  return s.replaceAll("&amp;", "&").replaceAll("&#38;", "&").replaceAll("&quot;", '"').replaceAll("&#39;", "'");
}

const bad = [];
let checked = 0;
function check(from, href) {
  const here = new URL(BASE + from.replace(/index\.html$/, ""), SITE);
  const url = new URL(decode(href), here);
  if (url.origin !== SITE) return;
  checked++;
  if (!url.pathname.startsWith(BASE)) return bad.push(`${from}: ${href} leaves ${BASE}`);
  let file = decodeURIComponent(url.pathname.slice(BASE.length));
  if (file === "" || file.endsWith("/")) file += "index.html";
  if (!files.includes(file)) return bad.push(`${from}: ${href} has no page`);
  const anchor = decodeURIComponent(url.hash.slice(1));
  if (anchor && ids.has(file) && !ids.get(file).has(anchor)) bad.push(`${from}: ${href} has no such heading`);
}

for (const [from, text] of html) {
  // The missing page is served at whatever address is missing.
  if (from === "404.html") continue;
  for (const m of text.matchAll(/<(?:a|link|img|script)\b[^>]*?\s(?:href|src)="([^"]+)"/g)) {
    if (!/^(mailto|data|javascript):/.test(m[1])) check(from, m[1]);
  }
}

// What the search would open.
for (const page of JSON.parse(fs.readFileSync(path.join(DIST, "search-index.json"), "utf8"))) {
  for (const part of page.parts) check("index.html", `${BASE}${page.path}${part.anchor ? `#${part.anchor}` : ""}`);
}

if (bad.length > 0) {
  console.error(`✋ ${bad.length} broken links:\n${[...new Set(bad)].map((b) => `   - ${b}`).join("\n")}`);
  process.exit(1);
}
console.log(`ok    ${checked} links between ${pages.length} pages`);
