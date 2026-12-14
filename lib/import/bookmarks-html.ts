// A browser's exported bookmarks (#544): the Netscape bookmark file every
// browser writes (<!DOCTYPE NETSCAPE-Bookmark-file-1>), folders as <H3>
// headings each followed by a <DL> list, links as <A HREF>. Each link comes
// in under the folder it's in; the favicon a browser embeds is left behind
// for the icon set's, matched by name and address.
import { cutText, groupName, iconFor, webAddress, type ReadContext } from "./common";
import { emptyItems, type ImportItems } from "./types";

// More than this many is someone's whole browsing history: the rest stay.
export const MAX_HTML_BOOKMARKS = 1000;

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
const decode = (s: string) =>
  s
    .replace(/<[^>]*>/g, "")
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
      if (e[0] === "#") {
        const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        // Past U+10FFFF there's no such character, and fromCodePoint throws
        // (#657): it stays as written.
        return Number.isFinite(n) && n <= 0x10ffff ? String.fromCodePoint(n) : m;
      }
      return ENTITIES[e.toLowerCase()] ?? m;
    })
    .trim();

// A site's own name in its address: "github" for www.github.com.
const siteName = (url: string) => {
  try {
    const parts = new URL(url).hostname.replace(/^www\./, "").split(".");
    return parts.length > 1 ? parts[parts.length - 2] : parts[0];
  } catch {
    return "";
  }
};

export function readBookmarksHtml(raw: string, ctx: ReadContext): { as: string; items: ImportItems } | null {
  if (!/<!DOCTYPE\s+NETSCAPE-Bookmark-file-1>/i.test(raw) && !(/<DL>/i.test(raw) && /<A\s[^>]*HREF=/i.test(raw))) return null;
  const out = emptyItems();
  // The folders the reader is in, and the heading waiting for its list.
  const folders: string[] = [];
  let heading: string | null = null;
  let other = 0;
  let over = 0;
  const token = /<H3\b[^>]*>([\s\S]*?)<\/H3>|<DL\b[^>]*>|<\/DL>|<A\b([^>]*)>([\s\S]*?)<\/A>/gi;
  for (const m of raw.matchAll(token)) {
    const tag = m[0].slice(0, 3).toUpperCase();
    if (m[1] !== undefined) heading = decode(m[1]);
    else if (tag === "<DL") {
      folders.push(heading ?? "");
      heading = null;
    } else if (tag === "</D") folders.pop();
    else if (m[2] !== undefined) {
      const href = /\bHREF\s*=\s*"([^"]*)"/i.exec(m[2])?.[1] ?? "";
      const url = webAddress(decode(href));
      if (!url) {
        other++;
        continue;
      }
      if (out.bookmarks.length >= MAX_HTML_BOOKMARKS) {
        over++;
        continue;
      }
      const name = cutText(decode(m[3]), 80) || siteName(url);
      const folder = [...folders].reverse().find((f) => f.trim()) ?? "";
      const group = folder ? groupName(folder, ctx) : "Bookmarks";
      out.bookmarks.push({ ref: "", name, url, icon: iconFor("", [name, siteName(url)], ctx.icons), group });
    }
  }
  if (other > 0) out.skipped.push({ what: `${other} link${other === 1 ? "" : "s"}`, why: "Not web addresses: a bookmarklet, a browser page or a file." });
  if (over > 0) out.skipped.push({ what: `${over} more bookmark${over === 1 ? "" : "s"}`, why: `One import brings in ${MAX_HTML_BOOKMARKS.toLocaleString("en-US")} at most, the first in the file: to bring in the rest, copy them into a file of their own and import that next.` });
  return { as: "Browser bookmarks", items: out };
}
