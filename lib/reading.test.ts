import { describe, expect, it } from "vitest";
import {
  AHEAD_SLACK_MS,
  cappedWords,
  dayAndTime,
  dayHeading,
  forgetRead,
  lastLooked,
  leadStories,
  leadTime,
  lookAgain,
  parseLook,
  parseRead,
  READ_KEEP,
  READING_PER_FEED,
  readingItems,
  rowSpans,
  readingKey,
  rememberRead,
  SEEN_KEEP,
  seenId,
  SITTING_MS,
  storiesByDay,
  storyTime,
  whatsNew,
  type ReadingItem,
  type ReadingSource,
} from "./reading";
import type { Feed } from "./feed";

const H = 3_600_000;
const NOW = Date.UTC(2026, 11, 22, 18);
const feed = (title: string, items: Feed["items"]): Feed => ({ title, items });
const pic = (widget: string, image: string) => `/pic/${widget}/${image}`;
// A card with one feed, as most are.
const card = (id: string, title: string, read: Feed | null | "late", part = `https://${id}.example/feed`): ReadingSource => ({
  id,
  title,
  feed: read,
  parts: read === "late" ? [] : [{ id: part, host: `${id}.example`, feed: read }],
});
// The id of the feed `card` gives a card.
const of = (id: string) => `https://${id}.example/feed`;
const story = (title: string, at: number | null, more: Partial<Feed["items"][number]> = {}) => ({ title, url: `https://s.example/${encodeURIComponent(title)}`, publishedAt: at, ...more });

describe("readingItems (#841)", () => {
  it("has a story's page here from whichever of its cards has one (#1431)", () => {
    const both = { title: "a", url: "https://n/1", publishedAt: H };
    const { items } = readingItems(
      [card("news", "", feed("News", [both, { title: "b", url: "https://n/2", publishedAt: H }])), card("more", "", feed("More", [both]))],
      pic,
      NOW,
      (widget, i) => (widget === "more" ? `/reading/more/${i.title}` : undefined)
    );
    expect(items.map((i) => i.page)).toEqual(["/reading/more/a", undefined]);
  });

  it("puts every card's stories together, newest first, each with its feed", () => {
    const { items, feeds } = readingItems(
      [
        card("news", "", feed("Local news", [{ title: "n1", url: "https://n/1", publishedAt: 10 * H }, { title: "n2", url: "https://n/2", publishedAt: 4 * H }])),
        card("rel", "Releases", feed("R", [{ title: "r1", url: "https://r/1", publishedAt: 7 * H, summary: "s", image: "https://img/r1.png" }])),
      ],
      pic,
      NOW
    );
    expect(feeds).toEqual([
      { id: of("news"), name: "Local news" },
      { id: of("rel"), name: "Releases" },
    ]);
    expect(items.map((i) => [i.title, i.feeds])).toEqual([
      ["n1", [of("news")]],
      ["r1", [of("rel")]],
      ["n2", [of("news")]],
    ]);
    expect(items[1]).toMatchObject({ summary: "s", picture: "/pic/rel/https://img/r1.png", at: 7 * H, when: 7 * H });
    expect("picture" in items[0]).toBe(false);
  });

  it("leaves out the pictures of a card kept off them (#1147)", () => {
    const { items } = readingItems(
      [card("rel", "Releases", feed("R", [{ title: "r1", url: "https://r/1", publishedAt: 7 * H, image: "https://img/r1.png" }]))],
      () => null,
      NOW
    );
    expect(items[0].title).toBe("r1");
    expect("picture" in items[0]).toBe(false);
  });

  it("says which cards couldn't be read or are late, and gives a chip only to a feed with a story", () => {
    const { feeds, notes } = readingItems(
      [
        card("a", "  ", feed("Own title", [{ title: "x", url: "", publishedAt: null }])),
        card("b", "Mine", null),
        card("c", "", "late"),
        card("d", "Quiet", feed("", [])),
      ],
      pic,
      NOW
    );
    expect(feeds).toEqual([{ id: of("a"), name: "Own title" }]);
    expect(notes.map((n) => n.text)).toEqual(["Can't read Mine right now.", "Feed is slow to answer. Reload the page in a moment to look again."]);
  });

  it("lists a story two cards carry once, with both", () => {
    const same = { title: "same", url: "https://same", publishedAt: 5 * H };
    const { items } = readingItems(
      [card("a", "", feed("A", [same])), card("b", "", feed("B", [same, { title: "other", url: "https://o", publishedAt: H }]))],
      pic,
      NOW
    );
    expect(items.map((i) => [i.title, i.feeds])).toEqual([
      ["same", [of("a"), of("b")]],
      ["other", [of("b")]],
    ]);
  });

  // #1501: where the story before it leads.
  it("has an address here for a story there's no more of, and only until a card has its text", () => {
    const same = { title: "same", url: "https://same", publishedAt: 5 * H };
    const only = { title: "only", url: "https://only", publishedAt: H };
    const { items } = readingItems(
      [card("a", "", feed("A", [same])), card("b", "", feed("B", [{ ...same, full: true }, only]))],
      pic,
      NOW,
      (id, i) => (i.full ? `/page/${id}/${i.title}` : undefined),
      (id, i) => `/brief/${id}/${i.title}`
    );
    expect(items.map(({ page, brief }) => [page, brief])).toEqual([
      ["/page/b/same", undefined],
      [undefined, "/brief/b/only"],
    ]);
  });

  it("says a story's a video when either card's feed does (#1501)", () => {
    const same = { title: "same", url: "https://same", publishedAt: 5 * H };
    const { items } = readingItems([card("a", "", feed("A", [same])), card("b", "", feed("B", [{ ...same, video: true }, { title: "other", url: "https://o", publishedAt: H }]))], pic, NOW);
    expect(items.map((i) => i.video)).toEqual([true, undefined]);
  });

  it("keeps an undated story beside its neighbours, and an undated feed below the dated ones", () => {
    const { items } = readingItems(
      [
        card("a", "", feed("A", [{ title: "a1", url: "https://a/1", publishedAt: 9 * H }, { title: "a-undated", url: "https://a/2", publishedAt: null }, { title: "a3", url: "https://a/3", publishedAt: 2 * H }])),
        card("b", "", feed("B", [{ title: "b1", url: "https://b/1", publishedAt: 5 * H }])),
        card("c", "", feed("C", [{ title: "never", url: "https://c/1", publishedAt: null }])),
      ],
      pic,
      NOW
    );
    expect(items.map((i) => [i.title, i.at, i.when])).toEqual([
      ["a1", 9 * H, 9 * H],
      ["a-undated", null, 9 * H],
      ["b1", 5 * H, 5 * H],
      ["a3", 2 * H, 2 * H],
      ["never", null, null],
    ]);
  });

  it("keys a story by its link, or by its title and time without one", () => {
    expect(readingKey({ url: "https://x", title: "t", publishedAt: 1 })).toBe("https://x");
    expect(readingKey({ url: "", title: "t", publishedAt: 1 })).toBe("t|1");
    expect(readingKey({ url: "", title: "t", publishedAt: null })).toBe("t|");
  });
});

describe("readingItems, feed by feed (#1147)", () => {
  // A card of three feeds, as the card's merged list and each feed's own.
  const world = feed("World", [story("w1", NOW - H), story("w2", NOW - 5 * H)]);
  const tech = feed("", [story("t1", NOW - 2 * H)]);
  const several: ReadingSource = {
    id: "mix",
    title: "Morning",
    feed: feed("World", [world.items[0], tech.items[0], world.items[1]]),
    parts: [
      { id: "https://w.example/rss", host: "w.example", feed: world },
      { id: "https://t.example/rss", host: "t.example", feed: tech },
      { id: "https://down.example/rss", host: "down.example", feed: null },
    ],
  };

  it("gives each of a card's feeds a chip, by its own title or its host, and says one can't be read without its address", () => {
    const { feeds, items, notes } = readingItems([several], pic, NOW);
    expect(feeds).toEqual([
      { id: "https://w.example/rss", name: "World" },
      { id: "https://t.example/rss", name: "t.example" },
    ]);
    expect(items.map((i) => [i.title, i.feeds])).toEqual([
      ["w1", ["https://w.example/rss"]],
      ["t1", ["https://t.example/rss"]],
      ["w2", ["https://w.example/rss"]],
    ]);
    expect(notes.map((n) => n.text)).toEqual(["Morning: one of its 3 feeds can't be read right now."]);
    expect(JSON.stringify({ feeds, items, notes })).not.toContain("down.example");
  });

  it("gives a feed two cards carry one chip, and tells two feeds by one name apart", () => {
    const { feeds, items } = readingItems(
      [
        several,
        // The same feed again, on a card of its own.
        card("solo", "World news", world, "https://w.example/rss"),
        // Two cards titled alike, with different feeds.
        card("n1", "News", feed("The Herald", [story("h1", NOW - 3 * H)])),
        card("n2", "News", feed("The Post", [story("p1", NOW - 4 * H)])),
        card("n3", "News", feed("", [story("x1", NOW - 6 * H)])),
      ],
      pic,
      NOW
    );
    expect(feeds.map((f) => f.name)).toEqual(["World", "t.example", "News (The Herald)", "News (The Post)", "News"]);
    // A feed in a card of several whose own title is another card's name.
    const both = readingItems(
      [card("w", "World", feed("Elsewhere", [story("e1", NOW - H)])), several, card("w2", "World", feed("", [story("z1", NOW - 9 * H)]))],
      pic,
      NOW
    );
    expect(both.feeds.map((f) => f.name)).toEqual(["World (Elsewhere)", "World (Morning)", "t.example", "World"]);
    expect(items.find((i) => i.title === "w1")?.feeds).toEqual(["https://w.example/rss"]);
  });

  it("gives each card its feeds among the chips, one another card carries too, and a feed one id wherever it is (#1147, #1237)", () => {
    const { cards } = readingItems([several, card("solo", "World news", world, "https://w.example/rss"), card("quiet", "Quiet", feed("", []))], pic, NOW);
    const [w, t] = ["https://w.example/rss", "https://t.example/rss"];
    expect(cards).toEqual({ mix: [w, t], solo: [w] });
    // With its first address taken out, the next feed keeps its id.
    const less = { ...several, feed: tech, parts: several.parts.slice(1) };
    expect(readingItems([less], pic, NOW).feeds).toEqual([{ id: t, name: "t.example" }]);
  });

  it("doesn't sort a story by a date ahead of now, and keeps the date to show", () => {
    const ahead = NOW + 3 * 24 * H;
    const { items } = readingItems(
      [
        card("venue", "", feed("Venue", [story("gig", ahead), story("review", NOW - 2 * H), story("fast clock", NOW + AHEAD_SLACK_MS - 1)])),
        card("news", "", feed("News", [story("n1", NOW - H)])),
        card("events", "", feed("Events", [story("fair", ahead)])),
      ],
      pic,
      NOW
    );
    expect(items.map((i) => [i.title, i.at, i.ahead, i.when])).toEqual([
      ["fast clock", NOW + AHEAD_SLACK_MS - 1, undefined, NOW + AHEAD_SLACK_MS - 1],
      ["n1", NOW - H, undefined, NOW - H],
      ["gig", null, ahead, NOW - 2 * H],
      ["review", NOW - 2 * H, undefined, NOW - 2 * H],
      ["fair", null, ahead, null],
    ]);
  });

  it("says which cards have more than the page shows", () => {
    const many = (n: number) => Array.from({ length: n }, (_, i) => story(`s${i}`, NOW - i * H));
    const full: ReadingSource = { id: "big", title: "Big", feed: feed("Big", many(READING_PER_FEED)), parts: [{ id: "a", host: "a", feed: feed("Big", many(READING_PER_FEED + 1)) }] };
    const exact = card("exact", "Exact", feed("Exact", many(READING_PER_FEED)));
    const { capped } = readingItems([full, exact, card("small", "Small", feed("Small", many(3)))], pic, NOW);
    expect(capped).toEqual([{ card: "big", name: "Big" }]);
    expect(cappedWords(capped.map((c) => c.name))).toBe("Big has more stories than the newest 30 shown here.");
    expect(cappedWords(["A", "B", "C"])).toBe("A, B and C each have more stories than the newest 30 shown here.");
    expect(cappedWords([])).toBeNull();
    // By its chip's name, where another feed has the same one (#1241).
    const twin: ReadingSource = { ...full, id: "twin", parts: [{ ...full.parts[0], id: "b" }] };
    const both = readingItems([card("big", "Big", feed("Big", many(3))), twin], pic, NOW);
    expect(both.feeds).toEqual([{ id: of("big"), name: "Big", twin: true }, { id: "b", name: "Big 2", twin: true }]);
    expect(both.capped).toEqual([{ card: "twin", name: "Big 2" }]);
  });

  it("puts what tells two long names apart first, where it isn't cut off (#1241)", () => {
    const long = "Everything from the neighbourhood association";
    const { feeds } = readingItems([card("a", long, feed("Herald", [story("a", NOW)])), card("b", long, feed("Weekly", [story("b", NOW)]))], pic, NOW);
    expect(feeds.map((f) => f.name)).toEqual([`Herald (${long})`, `Weekly (${long})`]);
  });
});

const item = (title: string, at: number | null, more: Partial<ReadingItem> = {}): ReadingItem => ({ key: title, title, url: `https://s.example/${title}`, at, when: at, feeds: ["a.0"], ...more });

describe("the lead stories and the days (#1147)", () => {
  it("leads with the newest day's stories, pictures first, one from each feed before a second, and those read before after the rest", () => {
    const items = [
      item("a-plain", NOW - H),
      item("a-pic-1", NOW - 2 * H, { picture: "/p/1" }),
      item("a-pic-2", NOW - 3 * H, { picture: "/p/2" }),
      item("b-pic", NOW - 20 * H, { picture: "/p/3", feeds: ["b.0"] }),
      item("old-pic", NOW - 40 * H, { picture: "/p/4", feeds: ["c.0"] }),
    ];
    expect(leadStories(items, "UTC").map((i) => i.title)).toEqual(["a-pic-1", "a-pic-2", "a-plain"]);
    const today = [...items.slice(0, 3), item("b-late", NOW - 5 * H, { picture: "/p/5", feeds: ["b.0"] }), ...items.slice(3)];
    expect(leadStories(today, "UTC").map((i) => i.title)).toEqual(["a-pic-1", "b-late", "a-pic-2"]);
    // Yesterday's pictures don't stand over today's one plain story.
    expect(leadStories([items[0], ...items.slice(3)], "UTC").map((i) => i.title)).toEqual(["a-plain", "b-pic"]);
    // One read before the page was opened gives its place to one that wasn't.
    expect(leadStories(items, "UTC", new Set(["a-pic-1", "a-plain"])).map((i) => i.title)).toEqual(["a-pic-2", "b-pic", "a-pic-1"]);
    // With one picture, the newest of the rest stand beside it.
    expect(leadStories([items[0], items[1], item("b-plain", NOW - 4 * H, { feeds: ["b.0"] })], "UTC").map((i) => i.title)).toEqual(["a-pic-1", "a-plain", "b-plain"]);
  });

  it("leads with nothing that has no date of its own", () => {
    expect(leadStories([item("undated", null, { picture: "/p" }), item("ahead", null, { ahead: NOW + H, when: NOW })], "UTC")).toEqual([]);
    expect(leadStories([], "UTC")).toEqual([]);
  });

  it("puts stories under their days in the reader's zone, with the undated last", () => {
    const items = [
      // 6 PM UTC is noon in Chicago; 3 AM UTC is the evening before there.
      item("noon", NOW),
      item("late", Date.UTC(2026, 11, 22, 3)),
      item("beside", null, { when: Date.UTC(2026, 11, 22, 3) }),
      item("never", null, { when: null }),
    ];
    expect(storiesByDay(items, "America/Chicago").map((d) => [d.day, d.items.map((i) => i.title)])).toEqual([
      ["2026-12-22", ["noon"]],
      ["2026-12-21", ["late", "beside"]],
      [null, ["never"]],
    ]);
    expect(storiesByDay(items, "UTC").map((d) => d.day)).toEqual(["2026-12-22", null]);
  });

  it("fills every row of a day, however many stories it has (#1241)", () => {
    for (let count = 1; count <= 12; count++) {
      const spans = Array.from({ length: count }, (_, n) => rowSpans(n, count));
      for (const columns of ["two", "three"] as const) {
        let filled = 0;
        for (const span of spans) {
          filled += span[columns];
          expect(filled).toBeLessThanOrEqual(6);
          if (filled === 6) filled = 0;
        }
        expect(filled).toBe(0);
      }
    }
    expect(rowSpans(0, 3)).toEqual({ two: 3, three: 2 });
  });

  it("names a day, and says a story's time under it", () => {
    expect(dayHeading("2026-12-22", "2026-12-22")).toEqual({ name: "Today", date: "Tuesday, December 22" });
    expect(dayHeading("2026-12-21", "2026-12-22")).toEqual({ name: "Yesterday", date: "Monday, December 21" });
    expect(dayHeading("2026-12-18", "2026-12-22")).toEqual({ name: "Friday, December 18", date: null });
    expect(dayHeading("2025-12-30", "2026-01-02")).toEqual({ name: "Tuesday, December 30, 2025", date: null });
    expect(storyTime({ at: NOW }, NOW, "America/Chicago")).toBe("12:00 PM");
    expect(storyTime({ at: null }, NOW, "UTC")).toBe("No date");
    expect(storyTime({ at: null, ahead: NOW + 3 * H }, NOW, "UTC")).toBe("Dated 9:00 PM");
    expect(storyTime({ at: null, ahead: NOW + 3 * 24 * H }, NOW, "UTC")).toBe("Dated Dec 25");
  });

  it("says a moment by its day and time", () => {
    const at = (day: number, hour: number) => Date.UTC(2026, 11, day, hour, 12);
    expect(dayAndTime(at(22, 9), NOW, "UTC")).toBe("today at 9:12 AM");
    expect(dayAndTime(at(21, 18), NOW, "UTC")).toBe("yesterday at 6:12 PM");
    expect(dayAndTime(at(18, 18), NOW, "UTC")).toBe("on Friday at 6:12 PM");
    expect(dayAndTime(at(3, 18), NOW, "UTC")).toBe("on December 3");
    expect(dayAndTime(Date.UTC(2025, 5, 3), NOW, "UTC")).toBe("on June 3, 2025");
    expect(leadTime(at(22, 9), NOW, "UTC")).toBe("Today, 9:12 AM");
    expect(leadTime(at(18, 18), NOW, "UTC")).toBe("Friday, 6:12 PM");
    expect(leadTime(at(3, 18), NOW, "UTC")).toBe("December 3");
  });
});

describe("what's read, on the device", () => {
  it("remembers and forgets, newest last, and keeps at most READ_KEEP", () => {
    expect(rememberRead(["a", "b"], ["a", "c"])).toEqual(["b", "a", "c"]);
    expect(forgetRead(["a", "b", "c"], ["b"])).toEqual(["a", "c"]);
    const many = Array.from({ length: READ_KEEP }, (_, i) => `k${i}`);
    const after = rememberRead(many, ["new"]);
    expect(after).toHaveLength(READ_KEEP);
    expect(after.at(-1)).toBe("new");
    expect(after[0]).toBe("k1");
  });

  it("reads back only a list of strings", () => {
    expect(parseRead(null)).toEqual([]);
    expect(parseRead("not json")).toEqual([]);
    expect(parseRead('{"a":1}')).toEqual([]);
    expect(parseRead('["a",2,"b"]')).toEqual(["a", "b"]);
  });
});

describe("what's new since the last look (#1147)", () => {
  const ids = (...keys: string[]) => keys.map(seenId);

  it("keeps what's still on the page among the seen, however many arrive after it", () => {
    let look = lookAgain(null, ["old"], NOW);
    // A busy feed brings more than the seen list keeps, while "old" stays.
    for (let day = 1; day <= 20; day++) {
      const busy = Array.from({ length: 100 }, (_, n) => `d${day}-${n}`);
      look = lookAgain(look, ["old", ...busy], NOW + day * 86_400_000);
    }
    expect(lookAgain(look, ["old"], NOW + 21 * 86_400_000).fresh).not.toContain(seenId("old"));
  });

  it("has nothing new on a first visit, and remembers what it showed", () => {
    const first = lookAgain(null, ["a", "b", "a"], NOW);
    expect(first).toEqual({ began: NOW, at: NOW, since: null, seen: ids("a", "b"), fresh: [], feeds: [] });
    // What arrives while that visit lasts is new, though there's no last
    // look yet (#1147).
    expect(lookAgain(first, ["c", "a", "b"], NOW + 60_000)).toMatchObject({ since: null, seen: ids("c", "a", "b"), fresh: ids("c") });
  });

  it("calls none of a feed's backlog new when the feed is, only what's dated since (#1241)", () => {
    const about = (key: string) => ({ feeds: [key.split("-")[0]], at: key.endsWith("now") ? NOW + 5 * H : NOW - 5 * H });
    const first = lookAgain(null, ["quick-1"], NOW, about);
    // One slow at first, in the same sitting; then a card added days on.
    expect(lookAgain(first, ["slow-1", "quick-2", "quick-1"], NOW + 60_000, about).fresh).toEqual(ids("quick-2"));
    const later = lookAgain(first, ["added-now", "added-1", "quick-2", "quick-1"], NOW + 6 * H, about);
    expect(later.fresh).toEqual(ids("added-now", "quick-2"));
    // A story it shares with a feed already here doesn't vouch for it.
    const shared = (key: string) => (key === "quick-1" ? { ...about(key), feeds: ["quick", "added"] } : about(key));
    expect(lookAgain(first, ["added-1", "added-2", "quick-1"], NOW + 6 * H, shared).fresh).toEqual([]);
    // Known by its name from then on, though none of its stories stayed.
    expect(lookAgain(later, ["added-7", "quick-9"], NOW + 24 * H, about).fresh).toEqual(ids("added-7", "quick-9"));
  });

  it("keeps the new stories new for a sitting, then starts from the last opening", () => {
    const first = lookAgain(null, ["a", "b"], NOW);
    // The next morning: c and d have arrived.
    const morning = NOW + 14 * H;
    const second = lookAgain(first, ["d", "c", "b"], morning);
    expect(second).toEqual({ began: morning, at: morning, since: NOW, seen: ids("a", "d", "c", "b"), fresh: ids("d", "c"), feeds: [] });
    // A reload ten minutes on, with one more: the same look, and it too.
    const reload = lookAgain(second, ["e", "d", "c", "b"], morning + 10 * 60_000);
    expect(reload).toMatchObject({ began: morning, at: morning + 10 * 60_000, since: NOW, fresh: ids("d", "c", "e") });
    // After the sitting, only what has arrived since its last opening.
    const later = lookAgain(reload, ["f", "e", "d"], morning + SITTING_MS);
    expect(later).toMatchObject({ began: morning + SITTING_MS, since: morning + 10 * 60_000, fresh: ids("f") });
    // A clock set back is the same sitting.
    expect(lookAgain(later, ["f"], NOW)).toMatchObject({ began: later.began, at: later.at, since: later.since, fresh: ids("f") });
  });

  it("doesn't call a feed's stories new when it was only away for a look", () => {
    const first = lookAgain(null, ["a", "b"], NOW);
    const without = lookAgain(first, ["a"], NOW + 2 * H);
    expect(lookAgain(without, ["a", "b"], NOW + 4 * H).fresh).toEqual([]);
  });

  it("keeps a short id for each story, and at most SEEN_KEEP of them", () => {
    expect(seenId("https://example.com/a")).toMatch(/^[0-9a-z]{1,11}$/);
    expect(seenId("https://example.com/a")).toBe(seenId("https://example.com/a"));
    expect(seenId("https://example.com/a")).not.toBe(seenId("https://example.com/b"));
    const many = Array.from({ length: SEEN_KEEP + 5 }, (_, i) => `k${i}`);
    const look = lookAgain(lookAgain(null, many.slice(0, 5), NOW), many, NOW + H);
    expect(look.seen).toHaveLength(SEEN_KEEP);
    expect(look.seen.at(-1)).toBe(seenId(`k${SEEN_KEEP + 4}`));
  });

  it("reads back only a look", () => {
    const look = lookAgain(lookAgain(null, ["a"], NOW), ["a", "b"], NOW + H);
    expect(parseLook(JSON.stringify(look))).toEqual(look);
    expect(parseLook(null)).toBeNull();
    expect(parseLook("not json")).toBeNull();
    expect(parseLook("[1]")).toBeNull();
    expect(parseLook('{"began":"x","at":1}')).toBeNull();
    expect(parseLook('{"began":1,"at":2,"since":"x","seen":["a",3],"fresh":7}')).toEqual({ began: 1, at: 2, since: null, seen: ["a"], fresh: [], feeds: [] });
  });

  it("says when the reader last looked", () => {
    expect(lastLooked(NOW - 30_000, NOW, "UTC")).toBe("a moment ago");
    expect(lastLooked(NOW - 12 * 60_000, NOW, "UTC")).toBe("12 minutes ago");
    expect(lastLooked(NOW - 3 * H, NOW, "UTC")).toBe("today at 3:00 PM");
    expect(lastLooked(NOW - 24 * H, NOW, "UTC")).toBe("yesterday at 6:00 PM");
  });

  it("says what's new up top, or what's there on a first visit", () => {
    const counts = { stories: 36, unread: 12, arrived: 5, fresh: 5, feeds: 2, since: NOW - 24 * H, latest: NOW - H };
    expect(whatsNew(counts, NOW, "UTC")).toEqual({ headline: "5 new since you last looked", detail: "That was yesterday at 6:00 PM. 12 of 36 unread." });
    expect(whatsNew({ ...counts, arrived: 0, fresh: 0, unread: 0 }, NOW, "UTC")).toEqual({ headline: "Nothing new since you last looked", detail: "That was yesterday at 6:00 PM. All read." });
    expect(whatsNew({ ...counts, fresh: 0 }, NOW, "UTC").headline).toBe("You've read everything new");
    expect(whatsNew({ ...counts, since: null, unread: 36, fresh: 0 }, NOW, "UTC")).toEqual({ headline: "36 stories from 2 feeds", detail: "The latest is from today at 5:00 PM." });
    expect(whatsNew({ ...counts, since: null, unread: 36, fresh: 2 }, NOW, "UTC").headline).toBe("2 new since you first looked");
    expect(whatsNew({ stories: 1, unread: 1, arrived: 0, fresh: 0, feeds: 1, since: null, latest: null }, NOW, "UTC")).toEqual({ headline: "1 story", detail: "" });
  });
});
