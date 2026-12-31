import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type http from "node:http";
import { articlePage, failedLately, forgetArticlePages, keptPage, MAX_PAGE_BYTES, type PageAnswer } from "./article-page";
import { outsideWorld } from "./testing/outside";

// Pages as sites have them, on an internet of the test's own, read by the
// real thread. Each path of news.example is one.
const WORDS = "The council agreed on Tuesday to keep the footbridge open while the river work goes on, after two hours of talk. ";
const around = (article: string, head = "", lang = 'lang="en-GB"') => `<!doctype html><html ${lang}><head><title>Bridge stays open - The Courier</title>${head}</head><body>
  <header><nav><a href="/">Home</a> <a href="/sport">Sport</a> <a href="/sign-in">Sign in</a></nav></header>
  <main>${article}</main>
  <aside><h3>Most read</h3><ul><li><a href="/1">A story</a></li><li><a href="/2">Another</a></li></ul></aside>
  <footer>Subscribe to our newsletter. <form action="/join"><input name="email"><button>Join</button></form></footer>
  <script>document.cookie = "read=1"</script></body></html>`;
const article = `<article><h1>Bridge stays open</h1><p class="lead">${WORDS.repeat(2)}<a href="report.pdf">The report</a>.</p>
  <figure><img src="/img/bridge.jpg" width="800" height="600" alt="The bridge" onerror="alert(1)"><figcaption>The bridge on Tuesday</figcaption></figure>
  <h2>What happens next</h2><p onclick="alert(2)">${WORDS.repeat(3)}</p><script>alert(3)</script><p>${WORDS.repeat(3)}<a href="javascript:alert(4)">Vote</a></p>
  <iframe src="https://www.youtube.com/embed/x"></iframe></article>`;

const PAGES: Record<string, (req: http.IncomingMessage, res: http.ServerResponse) => void> = {};
const html = (page: string, status = 200) => (_req: http.IncomingMessage, res: http.ServerResponse) => void res.writeHead(status, { "content-type": "text/html; charset=utf-8", "set-cookie": "id=1" }).end(page);
let world: Awaited<ReturnType<typeof outsideWorld>>;
beforeAll(async () => {
  Object.assign(PAGES, {
    "/2026/story": html(around(article)),
    "/moved": (_req: unknown, res: http.ServerResponse) => void res.writeHead(301, { location: "/2026/story" }).end(),
    "/based": html(around(article, '<base href="https://cdn.example/x/">')),
    "/odd-base": html(around(article, '<base href="javascript:alert(1)//">')),
    "/rtl": html(around(`<article>${`<p>${"كلمات كثيرة عن الجسر والنهر والمدينة. ".repeat(12)}</p>`.repeat(3)}</article>`, "", 'lang="ar" dir="rtl"')),
    "/no-body": html(`<!doctype html><title>Bridge</title>${article}`),
    "/paywall": html(around(article, '<script type="application/ld+json">{"@type":"NewsArticle","isAccessibleForFree" : "False"}</script>')),
    "/locked": html(around(article, '<meta property="article:content_tier" content="locked">')),
    "/free": html(around(article, '<script type="application/ld+json">{"isAccessibleForFree":true}</script><meta property="article:content_tier" content="free">')),
    "/first-lines": html(around("<article><h1>Bridge stays open</h1><p>The council agreed on Tuesday.</p><p>Subscribe to read on.</p></article>")),
    "/401": html("Sign in", 401),
    "/402": html("Pay", 402),
    "/403": html("Are you a robot?", 403),
    "/404": html("Not here", 404),
    "/410": html("Gone", 410),
    "/429": html("Too many requests", 429),
    "/later": (_req: unknown, res: http.ServerResponse) => void res.writeHead(503, { "retry-after": "7200" }).end("Back soon"),
    // A site's check of who asks, and a page that a script fills.
    "/check": html(`<html lang="en"><head><title>news.example</title></head><body><p id="msg">Please enable JS and disable any ad blocker</p><script src="https://check.example/c.js"></script></body></html>`),
    "/app": html(`<!doctype html><html lang="de"><head><title>Kurier</title></head><body><noscript>Bitte aktivieren Sie JavaScript, um diese Seite zu lesen.</noscript><div id="root"></div></body></html>`),
    "/451": html("Not in your country", 451),
    "/500": html("Oops", 500),
    "/pdf": (_req: unknown, res: http.ServerResponse) => void res.writeHead(200, { "content-type": "application/pdf" }).end("%PDF"),
    "/large": html(around(article + `<p>${"a ".repeat(MAX_PAGE_BYTES / 2)}</p>`)),
    // Just inside the size cap, and past any time or memory there is for it.
    "/deep": html(`<body>${"<div>".repeat(300_000)}${article}`),
    "/wide": html(`<body>${"<p>a</p><b>".repeat(170_000)}${article}`),
    "/to-nas": (_req: unknown, res: http.ServerResponse) => void res.writeHead(302, { location: "http://nas.example/admin" }).end(),
    "/loop": (_req: unknown, res: http.ServerResponse) => void res.writeHead(302, { location: "/loop" }).end(),
    "/never": () => undefined,
  });
  const answer = (req: http.IncomingMessage, res: http.ServerResponse) => (PAGES[(req.url ?? "/").split("?")[0]] ?? html("?", 404))(req, res);
  world = await outsideWorld({ "news.example": { at: "93.184.216.34", answer }, "nas.example": { at: "192.168.1.10", answer: html(around(article)) } });
});
afterAll(() => world.close());
beforeEach(() => {
  forgetArticlePages();
  world.asked.length = 0;
});
const read = (path: string) => articlePage(`https://news.example${path}`);
const text = (answer: PageAnswer) => JSON.stringify("article" in answer ? answer.article.nodes : null);

describe("articlePage (#1435)", () => {
  it("finds a page's article and makes it safe, less what's around it", async () => {
    const got = await read("/2026/story");
    expect(got).toMatchObject({ lang: "en-GB" });
    const words = text(got);
    expect(words).toContain("What happens next");
    expect(words).toContain('{"tag":"img","src":"https://news.example/img/bridge.jpg","alt":"The bridge","width":800,"height":600}');
    expect(words).toContain('"href":"https://news.example/2026/report.pdf"');
    expect(words).toContain("Vote");
    expect(words).toContain("Watch the video on news.example");
    for (const gone of ["Sport", "Most read", "newsletter", "alert", "javascript:", "youtube", "script", "onclick"]) expect(words, gone).not.toContain(gone);
  });

  it("asks once, as CtrlCenter, with nothing of anyone's", async () => {
    await read("/moved");
    expect(world.asked.map((a) => a.path)).toEqual(["/moved", "/2026/story"]);
    for (const { headers } of world.asked) {
      expect(headers["user-agent"]).toBe("CtrlCenter");
      expect(headers.cookie ?? headers.authorization ?? headers.referer).toBeUndefined();
    }
  });

  it("goes by the page's own address for its links, or the one it says", async () => {
    expect(text(await read("/moved"))).toContain("https://news.example/2026/report.pdf");
    expect(text(await read("/based"))).toContain("https://cdn.example/x/report.pdf");
    // One that's nowhere to go leaves its whole links alone.
    expect(text(await read("/odd-base"))).not.toContain("report.pdf");
  });

  it("reads a page that leaves out its body, and one written right to left", async () => {
    expect(text(await read("/no-body"))).toContain("What happens next");
    expect(await read("/rtl")).toMatchObject({ lang: "ar", dir: "rtl" });
  });

  it("passes on nothing of a page that says it isn't free, or of one that refuses", async () => {
    for (const [path, none] of [
      ["/paywall", "paywalled"],
      ["/locked", "paywalled"],
      ["/401", "refused"],
      ["/402", "refused"],
      ["/403", "refused"],
      ["/451", "refused"],
      ["/429", "slowDown"],
      ["/later", "slowDown"],
      ["/check", "scripts"],
      ["/app", "scripts"],
      ["/404", "gone"],
      ["/410", "gone"],
      ["/500", "unreachable"],
      ["/pdf", "unreadable"],
      ["/first-lines", "unreadable"],
      ["/large", "tooLarge"],
      ["/to-nas", "notPublic"],
      ["/loop", "unreadable"],
    ]) {
      // Each as the first of its site's.
      forgetArticlePages();
      expect(await read(path), path).toEqual({ none });
    }
    expect("article" in (await read("/free"))).toBe(true);
    expect(world.asked.some((a) => a.host === "nas.example")).toBe(false);
  });

  it("asks nothing on the admin's own network, and says that's why", async () => {
    for (const address of ["http://nas.example/a", "http://192.168.1.10/a", "http://127.0.0.1/a", "http://wiki.local/a", "http://nas:8080/a", "https://news.example:8443/a", "file:///etc/passwd"]) expect(await articlePage(address), address).toEqual({ none: "notPublic" });
    // Which nobody has, on a network or off it.
    for (const address of ["https://nobody.example/a", "nonsense"]) expect(await articlePage(address), address).toEqual({ none: "unreachable" });
    expect(world.asked).toEqual([]);
  });

  it("stops a page that would take for ever, and goes on with the next", async () => {
    const from = Date.now();
    const slow = ["/deep", "/wide", "/deep?2"].map(read);
    const next = read("/2026/story");
    // This thread is free all the while.
    let beats = 0;
    const heart = setInterval(() => beats++, 50);
    for (const answer of await Promise.all(slow)) if ("none" in answer) expect(answer).toEqual({ none: "unreadable" });
    clearInterval(heart);
    expect(text(await next)).toContain("What happens next");
    expect(Date.now() - from).toBeLessThan(12_000);
    expect(beats).toBeGreaterThan(5);
  }, 20_000);

  it("gives up on a site that never answers", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    try {
      const got = read("/never");
      await vi.waitFor(() => expect(world.asked).toHaveLength(1), { timeout: 2_000 });
      await vi.advanceTimersByTimeAsync(8_100);
      expect(await got).toEqual({ none: "unreachable" });
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("what's kept of a page", () => {
  afterAll(() => vi.restoreAllMocks());

  it("is one visit to the site for a day, however many ask", async () => {
    expect(keptPage("https://news.example/2026/story")).toBeNull();
    const all = await Promise.all([read("/2026/story"), read("/2026/story"), read("/2026/story")]);
    expect(await read("/2026/story")).toEqual(all[0]);
    expect(keptPage("https://news.example/2026/story")).toEqual(all[0]);
    expect(world.asked).toHaveLength(1);
    const now = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(now + 23 * 3_600_000);
    await read("/2026/story");
    expect(world.asked).toHaveLength(1);
    clock.mockReturnValue(now + 25 * 3_600_000);
    await read("/2026/story");
    expect(world.asked).toHaveLength(2);
    clock.mockRestore();
  });

  it("is why there was none, for half an hour", async () => {
    await read("/404");
    expect(await read("/404")).toEqual({ none: "gone" });
    expect(world.asked).toHaveLength(1);
    const now = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(now + 29 * 60_000);
    await read("/404");
    expect(world.asked).toHaveLength(1);
    clock.mockReturnValue(now + 31 * 60_000);
    await read("/404");
    expect(world.asked).toHaveLength(2);
    clock.mockRestore();
  });

  // What's known of the site's other pages by then.
  const another = () => failedLately("https://news.example/another");
  const later = (ms: number) => vi.spyOn(Date, "now").mockReturnValue(Date.now() + ms);

  it("is that its site turns this server away, after two stories, for all of its pages and six hours", async () => {
    await read("/403");
    expect(another()).toBeNull();
    await read("/401");
    expect(await read("/2026/story")).toEqual({ none: "refused" });
    expect(another()).toBe("refused");
    expect(failedLately("https://other.example/another")).toBeNull();
    expect(world.asked).toHaveLength(2);
    const clock = later(6 * 3_600_000 + 1);
    expect(another()).toBeNull();
    // It gives one now, so it takes three in a row, and what's here already is
    // still to be read.
    expect("article" in (await read("/2026/story"))).toBe(true);
    for (const path of ["/402", "/403"]) await read(path);
    expect(another()).toBeNull();
    await read("/451");
    expect(another()).toBe("refused");
    expect(failedLately("https://news.example/2026/story")).toBeNull();
    expect("article" in (await read("/2026/story"))).toBe(true);
    clock.mockRestore();
  });

  it.each([
    ["paywalled", ["/paywall", "/locked", "/paywall?2"]],
    ["scripts", ["/check", "/app", "/check?2"]],
  ])("is that its site's stories are %s, after three of them", async (why, paths) => {
    for (const path of paths.slice(0, 2)) await read(path);
    expect(another()).toBeNull();
    // One that's read between them says that others may be.
    await read("/2026/story");
    await read(paths[2]);
    expect(another()).toBeNull();
    for (const path of paths) await read(`${path}${path.includes("?") ? "&" : "?"}3`);
    expect(another()).toBe(why);
    expect(world.asked).toHaveLength(4 + 2);
    expect(await read("/404")).toEqual({ none: why });
    expect(world.asked).toHaveLength(4 + 2);
  });

  it("isn't, for one story asked for again, or for one that fails otherwise", async () => {
    await read("/403");
    const clock = later(31 * 60_000);
    await read("/403");
    expect(world.asked).toHaveLength(2);
    expect(another()).toBeNull();
    for (const path of ["/paywall", "/500", "/404", "/first-lines", "/large", "/check"]) await read(path);
    expect(another()).toBeNull();
    clock.mockRestore();
  });

  it("is that its site is asked too often, at once, for as long as it says", async () => {
    expect(await read("/429")).toEqual({ none: "slowDown" });
    expect(await read("/2026/story")).toEqual({ none: "slowDown" });
    expect(world.asked).toHaveLength(1);
    let clock = later(31 * 60_000);
    expect("article" in (await read("/2026/story"))).toBe(true);
    expect(await read("/later")).toEqual({ none: "slowDown" });
    clock.mockRestore();
    clock = later((31 + 115) * 60_000);
    expect(another()).toBe("slowDown");
    clock.mockRestore();
    clock = later((31 + 121) * 60_000);
    expect(another()).toBeNull();
    clock.mockRestore();
  });

  it("is no more than sixteen megabytes, the oldest gone first", async () => {
    // Three bytes a character, and as many of them as a story has at most.
    const heavy = around(`<article>${`<p>${"\u6a4b\u306f\u958b\u3044\u3066\u3044\u308b\u3002".repeat(400)}</p>`.repeat(90)}</article>`);
    for (let n = 0; n < 22; n++) PAGES[`/heavy/${n}`] = html(heavy);
    for (let n = 0; n < 22; n += 2) await Promise.all([read(`/heavy/${n}`), read(`/heavy/${n + 1}`)]);
    const sizes = Array.from({ length: 22 }, (_, n) => {
      const kept = keptPage(`https://news.example/heavy/${n}`);
      return kept ? Buffer.byteLength(JSON.stringify(kept)) : 0;
    });
    expect(sizes[0]).toBe(0);
    const total = sizes.reduce((a, b) => a + b, 0);
    expect(total).toBeLessThanOrEqual(16 * 1024 * 1024);
    expect(total).toBeGreaterThan(15 * 1024 * 1024);
  }, 30_000);

  it("turns one more away while too many are being fetched, and forgets it did", async () => {
    let let_go: () => void = () => undefined;
    const held = new Promise<void>((go) => (let_go = go));
    for (let n = 0; n < 40; n++) PAGES[`/held/${n}`] = (req, res) => void held.then(() => html(around(article))(req, res));
    const all = Array.from({ length: 40 }, (_, n) => read(`/held/${n}`));
    const last = await all[39];
    expect(last).toEqual({ none: "busy" });
    expect(world.asked.length).toBeLessThanOrEqual(6);
    let_go();
    const answers = await Promise.all(all);
    expect(answers.filter((a) => "article" in a)).toHaveLength(26);
    expect("article" in (await read("/held/39"))).toBe(true);
  }, 60_000);
});
