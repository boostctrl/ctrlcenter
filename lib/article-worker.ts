import { parentPort, workerData } from "node:worker_threads";
import { Readability } from "@mozilla/readability";
import { parseHTML } from "linkedom";

// The readable part of a page someone else wrote (#1435), found in a thread of
// its own that lib/article-page.ts starts for the one page and stops when it
// takes too long: a page can be made to take any amount of time or memory.
// Nothing in the page is run (linkedom has no scripts), and what's found is
// still outside HTML, which goes through lib/article.ts like any other.
//
// This file is run by Node as it is, in the tests, so it imports packages
// alone.

export type PageGiven = { html: string; url: string };
export type PageFound = { html: string; cut: boolean; base: string; lang: string; dir: string } | { none: "paywalled" | "unreadable" };

// What's found, at most; an article is a tenth of it. And at least: a page
// with less in it than this has no article, or shows only its first lines.
const MAX_FOUND = 500_000;
const MIN_WORDS = 400;

// A page that says its article isn't free to read, as search engines ask it
// to (schema.org), or that it's for subscribers. What it shows is then a
// taste, or the whole under a cover, and neither is ours to pass on.
const NOT_FREE = /["']?isAccessibleForFree["']?\s{0,20}(?::|=|["'\s]{1,5}content\s{0,5}=)\s{0,20}["']?false\b/i;
const LOCKED = /article:content_tier["']\s{1,20}content\s{0,5}=\s{0,5}["']locked/i;

function find({ html, url }: PageGiven): PageFound {
  if (NOT_FREE.test(html) || LOCKED.test(html)) return { none: "paywalled" };
  // A page may leave its <body> unsaid, which linkedom doesn't.
  const whole = /<body[\s>]/i.test(html) ? html : `<!doctype html><html><head></head><body>${html}</body></html>`;
  const { document } = parseHTML(whole);
  // What its links are relative to, where it says so.
  let base = url;
  const said = document.querySelector("base[href]")?.getAttribute("href");
  if (said) {
    try {
      base = new URL(said, url).href;
    } catch {
      // Not an address: the page's own.
    }
  }
  for (const el of document.querySelectorAll("base")) el.remove();
  const found = new Readability(document as unknown as Document).parse();
  if (!found?.content || (found.textContent ?? "").replace(/\s+/g, " ").trim().length < MIN_WORDS) return { none: "unreadable" };
  return { html: found.content.slice(0, MAX_FOUND), cut: found.content.length > MAX_FOUND, base, lang: found.lang ?? "", dir: found.dir ?? "" };
}

parentPort?.postMessage(find(workerData as PageGiven) satisfies PageFound);
