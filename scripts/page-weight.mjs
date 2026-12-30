// What a page costs a phone that hasn't been here before (#1440): the bytes
// that cross the network, compressed as they're sent and headers included, by
// kind. `npm run smoke` weighs the pages in page-weight.json as a signed-out
// phone, and fails when one has outgrown what's written there.
//
// The bytes are the same from one run to the next, to within a few hundred
// (the page itself, whose times differ), so the room below is for changes, not
// for noise. Left out: an app's icon, which is as the icon set has it that
// day, and anything not from this server. Links fetched ahead of a tap (_rsc)
// are counted, as data: a phone pays for them too.
import { devices } from "playwright-core";

export const PHONE = { ...devices["iPhone 13"], defaultBrowserType: undefined };

// How much more than its baseline a page, or one kind of thing on it, may
// take: a tenth. A small kind has these bytes instead, as a tenth of a page's
// few requests for data is less than one answer.
const ROOM = 0.1;
const LEAST = 8 * 1024;

const KINDS = { Document: "page", Script: "script", Stylesheet: "style", Font: "font", Image: "image", Fetch: "data", XHR: "data" };
const ORDER = ["page", "script", "style", "font", "image", "data", "other"];

const totalOf = (kinds) => Object.values(kinds).reduce((sum, bytes) => sum + bytes, 0);
const kb = (bytes) => `${Math.round(bytes / 1024)} KB`;

// "152 KB (page 20, script 100, …)", the kinds always in one order.
export function describeWeight(kinds) {
  const parts = ORDER.filter((kind) => kinds[kind]).map((kind) => `${kind} ${Math.round(kinds[kind] / 1024)}`);
  return `${kb(totalOf(kinds))} (${parts.join(", ")})`;
}

// What's wrong with `now` against `baseline`, a sentence each; both are
// { "/": { script: bytes, … }, … }. A page at under half its baseline is
// wrong too: more likely it wasn't all counted than that it got so light, and
// a check that counts nothing passes for good.
export function outgrown(now, baseline) {
  const found = [];
  const compare = (what, is, was, allowed) => {
    if (is > allowed) found.push(`${what} takes ${kb(is)}, where it took ${kb(was)}${was > 0 ? ` (${Math.round((is / was - 1) * 100)}% more)` : ""}`);
  };
  for (const [page, was] of Object.entries(baseline)) {
    const is = now[page];
    if (!is) {
      found.push(`${page} wasn't weighed`);
      continue;
    }
    compare(page, totalOf(is), totalOf(was), totalOf(was) * (1 + ROOM));
    for (const kind of ORDER) {
      const before = was[kind] ?? 0;
      compare(`${page}: its ${kind}`, is[kind] ?? 0, before, before + Math.max(before * ROOM, LEAST));
    }
    if (totalOf(is) < totalOf(was) / 2) found.push(`${page} takes ${kb(totalOf(is))}, under half of the ${kb(totalOf(was))} it took: lower its baseline, if all of it was counted`);
  }
  return found;
}

// Loads one page in `context`, a new one so nothing is cached, and adds up
// what it took, once nothing has been under way for `quietMs`.
export async function weigh(context, url, { quietMs = 1_000, timeoutMs = 20_000 } = {}) {
  const { origin } = new URL(url);
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send("Network.enable");
  const under = new Map();
  const kinds = {};
  let changed = Date.now();
  cdp.on("Network.requestWillBeSent", ({ requestId, request, type }) => {
    under.set(requestId, { url: request.url, kind: KINDS[type] ?? "other" });
    changed = Date.now();
  });
  const ended = ({ requestId, encodedDataLength = 0 }) => {
    const request = under.get(requestId);
    under.delete(requestId);
    changed = Date.now();
    if (!request?.url.startsWith(`${origin}/`) || request.url.startsWith(`${origin}/api/icons/cdn/`)) return;
    kinds[request.kind] = (kinds[request.kind] ?? 0) + encodedDataLength;
  };
  cdp.on("Network.loadingFinished", ended);
  cdp.on("Network.loadingFailed", ended);
  const answer = await page.goto(url, { waitUntil: "load" });
  if (!answer?.ok()) throw new Error(`${url} answered HTTP ${answer?.status()}`);
  const loaded = Date.now();
  while (Date.now() - loaded < timeoutMs && (under.size > 0 || Date.now() - changed < quietMs)) await page.waitForTimeout(100);
  await page.close();
  return kinds;
}
