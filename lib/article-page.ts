import { Worker } from "node:worker_threads";
import { readArticle, type Article } from "./article";
import type { PageFound, PageGiven } from "./article-worker";
import { langOf } from "./feed";
import { errorReason, hostOf, log } from "./log";
import { fetchPage, NotGiven, Unfit } from "./outside-fetch";
import { globalSingleton } from "./singleton";
import { Busy, turns } from "./turns";

// The readable part of a story's own page (#1435), for one whose feed carries
// only a summary: fetched when someone who may opens the story, from a card
// whose admin turned it on (lib/story.ts holds both). The address is the
// feed's, so it's outside text, and the page is too:
//
// - the page is asked for once, as CtrlCenter, by lib/outside-fetch.ts's
//   rules, with no cookies, and never from a network of the admin's, not even
//   from the feed's own address there;
// - its article is found in a thread of its own (lib/article-worker.ts),
//   stopped after PARSE_MS, two at a time;
// - what's found is made safe to show as any story's text is (lib/article.ts);
// - it's kept for a day, up to KEEP_BYTES of them, so a household reading one
//   story is one visit to the site; and a page that couldn't be had isn't
//   asked for again for half an hour.

export const MAX_PAGE_BYTES = 2 * 1024 * 1024;
const LIMITS = { maxBytes: MAX_PAGE_BYTES, timeoutMs: 8_000, redirects: 5 };
const PARSE_MS = 3_000;
const KEEP_MS = 24 * 3_600_000;
const KEEP_BYTES = 16 * 1024 * 1024;
const FAILURE_MS = 30 * 60_000;
const MAX_FAILURES = 1_000;

// Why there's no article, each for the story's page to put in words beside
// the way to the original:
// - paywalled: the site says it isn't free to read;
// - refused: the site won't give it to CtrlCenter;
// - gone: there's no page there any more;
// - unreadable: it isn't a page, is too large, or has no article in it;
// - unreachable: the site didn't answer, or not in time, or it's at an
//   address this server doesn't ask;
// - busy: too many are being fetched just now. Not kept: it can be asked again.
export type NoPage = "paywalled" | "refused" | "gone" | "unreadable" | "unreachable" | "busy";
export type PageText = { article: Article; lang?: string; dir?: "ltr" | "rtl" };
export type PageAnswer = PageText | { none: NoPage };

const state = globalSingleton("__ctrlcenterArticlePages", () => ({
  kept: new Map<string, { page: Buffer; at: number }>(),
  bytes: 0,
  failures: new Map<string, { none: NoPage; at: number }>(),
  inflight: new Map<string, Promise<PageAnswer>>(),
}));
// Two pages parsed at once, and a few more fetched or waiting to be parsed.
const fetching = turns("article-fetch", 6, 20);
const parsing = turns("article-parse", 2);

// What's known of the page at `address` without asking for it: its article,
// why there's none, or null for one not asked for lately.
export function keptPage(address: string): PageAnswer | null {
  const now = Date.now();
  const kept = state.kept.get(address);
  if (kept && now - kept.at < KEEP_MS) return JSON.parse(kept.page.toString()) as PageText;
  const none = failedLately(address);
  return none ? { none } : null;
}

// Why the page at `address` couldn't be had, when it was asked for in the last
// half an hour, or null.
export function failedLately(address: string): NoPage | null {
  const failed = state.failures.get(address);
  return failed && Date.now() - failed.at < FAILURE_MS ? failed.none : null;
}

// The article at `address`, as it's kept or fetched now. Never throws.
export async function articlePage(address: string): Promise<PageAnswer> {
  const known = keptPage(address);
  if (known) return known;
  let pending = state.inflight.get(address);
  if (!pending) {
    pending = fetching(() => fetchArticle(address))
      .catch((e: unknown): PageAnswer => {
        const none = whyNot(e);
        log.info("article not fetched", { host: hostOf(address), reason: errorReason(e) });
        return { none };
      })
      .then((answer) => {
        remember(address, answer);
        return answer;
      })
      .finally(() => state.inflight.delete(address));
    state.inflight.set(address, pending);
  }
  return pending;
}

function whyNot(e: unknown): NoPage {
  if (e instanceof Busy) return "busy";
  if (e instanceof Unfit) return "unreadable";
  if (!(e instanceof NotGiven)) return "unreachable";
  if (e.status === 402) return "paywalled";
  if (e.status === 404 || e.status === 410) return "gone";
  return e.status < 500 ? "refused" : "unreachable";
}

function remember(address: string, answer: PageAnswer): void {
  if ("none" in answer) {
    if (answer.none === "busy") return;
    state.failures.delete(address);
    if (state.failures.size >= MAX_FAILURES) state.failures.delete(state.failures.keys().next().value!);
    state.failures.set(address, { none: answer.none, at: Date.now() });
    return;
  }
  state.failures.delete(address);
  state.bytes -= state.kept.get(address)?.page.length ?? 0;
  state.kept.delete(address);
  const page = Buffer.from(JSON.stringify(answer));
  state.kept.set(address, { page, at: Date.now() });
  state.bytes += page.length;
  // The oldest go first: a Map keeps the order things were put in.
  for (const [key, entry] of state.kept) {
    if (state.bytes <= KEEP_BYTES) break;
    state.kept.delete(key);
    state.bytes -= entry.page.length;
  }
}

async function fetchArticle(address: string): Promise<PageAnswer> {
  const page = await fetchPage(address, LIMITS);
  const found = await parsing(() => findArticle(page));
  if ("none" in found) return found;
  const article = readArticle(found.html, found.base);
  if (article.nodes.length === 0) return { none: "unreadable" };
  const lang = langOf(found.lang);
  const dir = found.dir === "rtl" || found.dir === "ltr" ? found.dir : null;
  const marks = { ...(found.cut ? { cut: true as const } : {}), ...(found.partial ? { partial: true as const } : {}) };
  return { article: { ...article, ...marks }, ...(lang ? { lang } : {}), ...(dir ? { dir } : {}) };
}

// The thread, for one page. It's given nothing of this process's environment,
// where the app's secrets are, and a share of its memory; past that, or
// PARSE_MS, it's stopped where it is.
function findArticle(given: PageGiven): Promise<PageFound> {
  return new Promise((resolve) => {
    const worker = new Worker(new URL("./article-worker.ts", import.meta.url), {
      workerData: given,
      env: {},
      execArgv: [],
      stdout: true,
      stderr: true,
      resourceLimits: { maxOldGenerationSizeMb: 256, maxYoungGenerationSizeMb: 32 },
    });
    const done = (found: PageFound, reason?: string) => {
      clearTimeout(timer);
      if (reason) log.info("article not found in its page", { host: hostOf(given.url), reason });
      resolve(found);
      void worker.terminate();
    };
    const timer = setTimeout(() => done({ none: "unreadable" }, "took too long"), PARSE_MS);
    worker.once("message", (found: PageFound) => done(found));
    worker.once("error", (e) => done({ none: "unreadable" }, errorReason(e)));
    worker.once("exit", () => done({ none: "unreadable" }));
  });
}

// For the tests: forget every page and failure.
export function forgetArticlePages(): void {
  state.kept.clear();
  state.bytes = 0;
  state.failures.clear();
}
