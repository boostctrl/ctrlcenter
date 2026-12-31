import { describe, expect, it, beforeEach, vi } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import ReadingList from "./ReadingList";
import { ViewAsAccount } from "../SiteHref";
import { lookAgain, type Reading, type ReadingItem } from "@/lib/reading";
import { FEEDS_KEY, LOOK_KEY, READ_KEY } from "./store";

// The reading page under its heading (#841, #1147): what's new up top, the
// chips, the lead stories, the rest by day, and what's kept on the device.
// It's drawn in this machine's zone outside the app, so the times here are
// midday, the same day wherever the tests run.
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  // As Next has it: what the address says, a replaceState included.
  useSearchParams: () => new URLSearchParams(window.location.search),
}));
// What a story opened from here goes on through (#1501).
const through = vi.hoisted(() => ({ stories: [] as readonly { href: string; title: string; from?: string }[] }));
vi.mock("./cameFrom", async (original) => ({
  ...(await original<typeof import("./cameFrom")>()),
  StoriesInList: ({ stories, children }: { stories: typeof through.stories; children: React.ReactNode }) => {
    through.stories = stories;
    return children;
  },
}));
const H = 3_600_000;
const NOW = new Date(2026, 11, 22, 15).getTime();
const story = (key: string, title: string, at: number | null, more: Partial<ReadingItem> = {}): ReadingItem => ({ key, title, url: key, at, when: at, feeds: ["news.0"], ...more });
// A page of its own each time: a look is taken once for each list of
// stories.
const page = (more: Partial<Reading> = {}): Reading => ({
  feeds: [
    { id: "news.0", name: "Local news" },
    { id: "rel.0", name: "Releases" },
  ],
  items: [
    story("https://n/1", "Park reopens", NOW - H, { summary: "<b>not markup</b>", picture: "/api/feed/picture?feed=news&p=x" }),
    story("https://r/1", "Version 2", NOW - 2 * H, { feeds: ["rel.0"] }),
    story("https://n/2", "Snow on Thursday", NOW - 3 * H),
    story("https://n/3", "Library hours", NOW - 4 * H),
    story("https://n/4", "Market moves", NOW - 26 * H),
  ],
  cards: { news: ["news.0"], rel: ["rel.0"] },
  notes: [],
  capped: [],
  ...more,
});
const draw = (reading = page()) => render(<ReadingList reading={reading} now={NOW} />);
// These open on their sites, and each says so to a screen reader (#1431).
const SITE = " (opens in a new tab)";
const readOnDevice = () => JSON.parse(localStorage.getItem(READ_KEY) ?? "[]") as string[];

beforeEach(() => {
  localStorage.clear();
  window.history.replaceState(null, "", "/reading");
});

describe("ReadingList (#841)", () => {
  it("shows a feed's text as text, its picture through this server, and says which feed is slow", () => {
    const { container } = draw(page({ notes: [{ card: "slow", text: "Slow news is slow to answer. Reload the page in a moment to look again." }] }));
    expect(screen.getByText("<b>not markup</b>")).toBeTruthy();
    expect(container.querySelector("b")).toBeNull();
    expect(container.querySelector("img")?.getAttribute("src")).toBe("/api/feed/picture?feed=news&p=x");
    expect(screen.getByText(/Slow news is slow to answer/)).toBeTruthy();
  });

  it("shows only the feeds picked, and remembers them on the device", () => {
    const first = draw();
    fireEvent.click(screen.getByRole("button", { name: "Releases" }));
    expect(screen.queryByText("Park reopens")).toBeNull();
    expect(screen.getByText("Version 2")).toBeTruthy();
    expect(JSON.parse(localStorage.getItem(FEEDS_KEY)!)).toEqual(["rel.0"]);
    first.unmount();
    // Opened again, the chip is still on (#1147).
    draw();
    expect(screen.getByRole("button", { name: "Releases" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByText("Park reopens")).toBeNull();
  });

  it("opens on the card's feeds its link came from, over what's remembered, until a chip is pressed (#1147)", () => {
    localStorage.setItem(FEEDS_KEY, JSON.stringify(["news.0"]));
    window.history.replaceState(null, "", "/reading?card=rel");
    const first = render(<ReadingList reading={page()} now={NOW} />);
    expect(screen.queryByText("Park reopens")).toBeNull();
    expect(screen.getByText("Version 2")).toBeTruthy();
    // Opening it changes nothing that's remembered.
    expect(JSON.parse(localStorage.getItem(FEEDS_KEY)!)).toEqual(["news.0"]);
    fireEvent.click(screen.getByRole("button", { name: "Show every feed" }));
    expect(screen.getByText("Park reopens")).toBeTruthy();
    expect(JSON.parse(localStorage.getItem(FEEDS_KEY)!)).toEqual([]);
    expect(window.location.search).toBe("");
    // The button went with the press; the focus is on the chips, not lost.
    expect(document.activeElement?.closest("[role=group]")?.getAttribute("aria-label")).toBe("Show only these feeds");
    first.unmount();
    // A card with nothing here (late, or not this reader's) shows every
    // feed, not the ones remembered from before.
    localStorage.setItem(FEEDS_KEY, JSON.stringify(["news.0"]));
    window.history.replaceState(null, "", "/reading?card=toString");
    draw();
    expect(screen.getByText("Park reopens")).toBeTruthy();
    expect(screen.getByText("Version 2")).toBeTruthy();
  });

  it("says only what's about the feeds on show, and all of it with every feed (#1241)", () => {
    draw(page({ notes: [{ card: "down", text: "Can't read Clipped right now." }, { card: "rel", text: "Releases: one of its 2 feeds can't be read right now." }], capped: [{ card: "news", name: "Local news" }] }));
    expect(screen.getByText(/Clipped/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Releases" }));
    expect(screen.queryByText(/Clipped/)).toBeNull();
    expect(screen.queryByText(/more stories than/)).toBeNull();
    expect(screen.getByText(/one of its 2 feeds/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Show every feed" }));
    expect(screen.getByText(/Clipped/)).toBeTruthy();
    expect(screen.getByText(/Local news has more stories/)).toBeTruthy();
  });

  it("names a feed two cards carry once in the foot, and a new twin's stories aren't new for its name (#1241)", () => {
    const first = draw(page({ capped: [{ card: "news", name: "Local news" }, { card: "again", name: "Local news" }] }));
    expect(screen.getByText(/^Local news has more stories/)).toBeTruthy();
    first.unmount();
    // Another "Local news" comes before the one that's known.
    const known = page();
    draw({
      ...known,
      feeds: [{ id: "twin.0", name: "Local news", twin: true }, { id: "news.0", name: "Local news 2", twin: true }, known.feeds[1]],
      items: [...known.items, story("https://t/1", "Old one", NOW - 30 * H, { feeds: ["twin.0"] })],
    });
    expect(screen.getByText("6 stories from 3 feeds")).toBeTruthy();
  });

  it("tells an admin where the feeds are set when none can be read (#1241)", () => {
    const nothing = { feeds: [], cards: {}, items: [], capped: [] };
    const { rerender } = render(<ReadingList reading={{ ...nothing, notes: [{ card: "news", text: "Can't read Local news right now." }] }} now={NOW} admin />);
    screen.getByText("Can't read Local news right now.");
    expect(screen.getByRole("link", { name: "Open Boards & widgets" }).getAttribute("href")).toBe("/admin/boards");
    // Nor when they can, and have none (#1427).
    rerender(<ReadingList reading={{ ...nothing, notes: [] }} now={NOW} admin />);
    screen.getByText("Nothing in the feeds yet");
    screen.getByRole("link", { name: "Open Boards & widgets" });
    rerender(<ReadingList reading={{ ...nothing, notes: [] }} now={NOW} admin={false} />);
    screen.getByText("A story shows here once one of its feeds has one.");
    expect(screen.queryByRole("link", { name: /Boards/ })).toBeNull();
  });

  it("picks nothing by a feed that isn't on the page any more", () => {
    localStorage.setItem(FEEDS_KEY, JSON.stringify(["gone.0"]));
    draw();
    expect(screen.getByText("Park reopens")).toBeTruthy();
  });

  it("reads a story opened with the middle button, not one right-clicked", () => {
    draw();
    const story = screen.getByRole("link", { name: `Park reopens${SITE}` });
    fireEvent(story, new MouseEvent("auxclick", { bubbles: true, button: 2 }));
    expect(readOnDevice()).toEqual([]);
    fireEvent(story, new MouseEvent("auxclick", { bubbles: true, button: 1 }));
    expect(readOnDevice()).toEqual(["https://n/1"]);
  });

  it("remembers what's read on the device", () => {
    const { container } = draw();
    fireEvent.click(screen.getByRole("button", { name: "Read: Park reopens" }));
    expect(readOnDevice()).toEqual(["https://n/1"]);
    expect(container.querySelectorAll("li[data-read]")).toHaveLength(1);
    expect(screen.getByText(/4 of 5 unread\./)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Mark all as read" }));
    expect(container.querySelectorAll("li[data-read]")).toHaveLength(5);
    // Undo puts back what was read before, the story read on its own too,
    // where a second press of the same button used to unmark every story.
    expect(screen.queryByRole("button", { name: "Mark all as read" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(container.querySelectorAll("li[data-read]")).toHaveLength(1);
    expect(readOnDevice()).toEqual(["https://n/1"]);
    expect(screen.getByRole("button", { name: "Mark all as read" })).toBeTruthy();
  });

  it("offers Mark all as read again, beside Undo, once other feeds' unread stories are on show", () => {
    draw();
    fireEvent.click(screen.getByRole("button", { name: "Releases" }));
    fireEvent.click(screen.getByRole("button", { name: "Mark all as read" }));
    fireEvent.click(screen.getByRole("button", { name: "Show every feed" }));
    expect(screen.getByRole("button", { name: "Undo" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Mark all as read" }));
    expect(readOnDevice()).toHaveLength(5);
  });

  it("says nothing more under a feed it can't read", () => {
    draw({ feeds: [], cards: {}, items: [], notes: [{ card: "slow", text: "Can't read Local news right now." }], capped: [] });
    expect(screen.getByText("Can't read Local news right now.")).toBeTruthy();
    expect(screen.queryByText(/Nothing in the feeds/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Mark all as read" })).toBeNull();
  });

  it("under View as, shows nothing as read or new, marks nothing and keeps nothing", () => {
    localStorage.setItem(READ_KEY, JSON.stringify(["https://n/1"]));
    const { container } = render(
      <ViewAsAccount account="sam">
        <ReadingList reading={page()} now={NOW} />
      </ViewAsAccount>
    );
    expect(container.querySelectorAll("li[data-read]")).toHaveLength(0);
    expect(screen.queryByRole("button", { name: "Mark all as read" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Read: / })).toBeNull();
    fireEvent.click(screen.getByRole("link", { name: `Park reopens${SITE}` }));
    expect(readOnDevice()).toEqual(["https://n/1"]);
    fireEvent.click(screen.getByRole("button", { name: "Releases" }));
    expect(screen.queryByText("Park reopens")).toBeNull();
    expect(localStorage.getItem(FEEDS_KEY)).toBeNull();
    expect(localStorage.getItem(LOOK_KEY)).toBeNull();
    expect(screen.getByText("1 story")).toBeTruthy();
  });
});

describe("ReadingList, worth opening (#1147)", () => {
  it("says what's there on a first visit, and what's new since the last look after it", () => {
    const first = draw();
    expect(screen.getByRole("status").textContent).toContain("5 stories from 2 feeds");
    expect(screen.queryByText("New")).toBeNull();
    first.unmount();
    // The look before had only two of these stories, a day ago.
    localStorage.setItem(LOOK_KEY, JSON.stringify(lookAgain(null, ["https://n/3", "https://n/4"], NOW - 24 * H)));
    draw();
    expect(screen.getByRole("status").textContent).toBe("3 new since you last looked");
    expect(screen.getByText(/^That was yesterday at /)).toBeTruthy();
    expect(screen.getAllByText("New")).toHaveLength(3);
    // Each feed's chip says how many of its stories are new.
    expect(screen.getByRole("button", { name: /^Local news,\s*2 new$/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /^Releases,\s*1 new$/ })).toBeTruthy();
    // One that's read isn't new any more, in the count up top too.
    fireEvent.click(screen.getByRole("button", { name: "Read: Version 2" }));
    expect(screen.getAllByText("New")).toHaveLength(2);
    expect(screen.getByRole("status").textContent).toContain("2 new since you last looked");
    // Its feed's chip counts only what's still marked new.
    expect(screen.getByRole("button", { name: /^Releases$/ })).toBeTruthy();
  });

  it("says nothing is new when nothing is", () => {
    const reading = page();
    localStorage.setItem(LOOK_KEY, JSON.stringify(lookAgain(null, reading.items.map((i) => i.key), NOW - 24 * H)));
    draw(reading);
    expect(screen.getByRole("status").textContent).toContain("Nothing new since you last looked");
  });

  it("leads with the day's stories, the pictured one first, and lists the rest under their days with their times", () => {
    const { container } = draw();
    const leads = within(screen.getByRole("region", { name: "Lead stories" })).getAllByRole("listitem");
    expect(leads.map((li) => within(li).getByRole("heading").textContent)).toEqual(["Park reopens", "Version 2", "Snow on Thursday"].map((t) => t + SITE));
    expect(leads[0].querySelector("[data-lead]")?.getAttribute("data-lead")).toBe("big");
    expect(leads[0].textContent).toContain("Today, 2:00 PM");
    const today = screen.getByRole("region", { name: /^Today/ });
    expect(within(today).getAllByRole("listitem").map((li) => li.textContent)).toEqual([expect.stringContaining("11:00 AM")]);
    expect(within(today).getByText("1 more story")).toBeTruthy();
    const yesterday = screen.getByRole("region", { name: /^Yesterday/ });
    expect(within(yesterday).getByRole("link", { name: `Market moves${SITE}` })).toBeTruthy();
    // Every story is listed once.
    expect(container.querySelectorAll("li")).toHaveLength(5);
  });

  it("stands leads with no picture side by side on a wide screen, not the first alone beside two (#1147)", () => {
    const pictured = draw();
    const withPicture = within(screen.getByRole("region", { name: "Lead stories" })).getAllByRole("listitem");
    expect(withPicture[0].className).toContain("lg:row-span-2");
    pictured.unmount();
    const plain = page();
    plain.items = plain.items.map((i) => ({ ...i, picture: undefined }));
    draw(plain);
    const leads = within(screen.getByRole("region", { name: "Lead stories" })).getAllByRole("listitem");
    expect(leads).toHaveLength(3);
    expect(leads[0].querySelector("[data-lead]")?.getAttribute("data-lead")).toBe("big");
    expect(leads[0].className).not.toContain("row-span");
    expect(leads[0].className).toContain("lg:col-span-1");
    expect(leads[0].parentElement?.className).toContain("lg:grid-cols-3");
  });

  it("opens a story by its one link, marks it read, and keeps a failed picture's place", () => {
    const { container } = draw();
    const links = screen.getAllByRole("link");
    expect(links).toHaveLength(5);
    expect(links[0].className).toContain("row-open");
    fireEvent.click(links[0]);
    expect(readOnDevice()).toEqual(["https://n/1"]);
    // A lead's frame stays when its picture fails, with its feed's name.
    const frame = container.querySelector("[data-picture]")!;
    fireEvent.error(frame.querySelector("img")!);
    expect(frame.getAttribute("data-picture")).toBe("failed");
    expect(frame.querySelector("img")).toBeNull();
    expect(frame.textContent).toBe("Local news");
  });

  it("reaches a story's link before the circle that marks it read", () => {
    const { container } = draw();
    for (const li of container.querySelectorAll("li")) {
      const [first, second] = [...li.querySelectorAll("a, button")];
      expect(first.tagName).toBe("A");
      expect(second.getAttribute("aria-label")).toMatch(/^Read: /);
    }
  });

  it("leaves a row's failed picture as an empty space", () => {
    const { container } = draw(page({ items: [...page().items, story("https://n/5", "Bus route", NOW - 30 * H, { picture: "/api/feed/picture?feed=news&p=y" })] }));
    const row = within(screen.getByRole("region", { name: /^Yesterday/ })).getByRole("link", { name: `Bus route${SITE}` }).closest("li")!;
    fireEvent.error(row.querySelector("img")!);
    expect(row.querySelector("img")).toBeNull();
    expect(row.querySelector(".invisible")).toBeTruthy();
    expect(container.querySelectorAll("[data-picture]")).toHaveLength(1);
  });

  // #1257: where a feed's host refuses its pictures, every row had a gap.
  it("closes the gaps of a feed whose pictures all fail, and of no other", () => {
    const at = (n: number, feeds: string[]) => story(`https://${feeds[0]}/p${n}`, `${feeds[0]} ${n}`, NOW - (30 + n) * H, { picture: `/api/feed/picture?feed=${feeds[0]}&p=${n}`, feeds });
    const rows = [1, 2, 3, 4].flatMap((n) => [at(n, ["n"]), at(n + 10, ["v"])]);
    const { container } = draw(page({ items: [...page().items, ...rows] }));
    const img = (n: number, feed: string) => container.querySelector(`img[src="/api/feed/picture?feed=${feed}&p=${n}"]`)!;
    const gaps = () => container.querySelectorAll("li .invisible").length;
    Object.defineProperty(img(11, "v"), "complete", { value: true });
    Object.defineProperty(img(11, "v"), "naturalWidth", { value: 640 });
    fireEvent.load(img(11, "v"));
    for (const n of [1, 2]) fireEvent.error(img(n, "n"));
    for (const n of [12, 13, 14]) fireEvent.error(img(n, "v"));
    expect(gaps()).toBe(5);
    fireEvent.error(img(3, "n"));
    // The other feed's keep theirs: one of its pictures came.
    expect(gaps()).toBe(3);
    fireEvent.error(img(4, "n"));
    expect(gaps()).toBe(3);
  });

  it("puts a story with no date to go by last, and says a date ahead of now", () => {
    draw(
      page({
        items: [
          story("https://n/1", "Park reopens", NOW - H),
          story("https://v/1", "Winter fair", null, { ahead: NOW + 72 * H, when: NOW - H }),
          story("https://u/1", "Pinned", null, { when: null }),
        ],
      })
    );
    expect(screen.getByText("Dated Dec 25")).toBeTruthy();
    const undated = screen.getByRole("region", { name: "No date" });
    expect(within(undated).getByRole("link", { name: `Pinned${SITE}` })).toBeTruthy();
  });

  it("has a story go on through what's on the page, in the order it stands in, with the feeds picked (#1501)", () => {
    const at = { "https://n/1": { page: "/reading/news/1" }, "https://r/1": { brief: "/reading/rel/1" }, "https://n/2": { page: "/reading/news/2" }, "https://n/4": { page: "/reading/news/4", picture: "/api/feed/picture?feed=news&p=y" } };
    // The third has no address of any kind here.
    const items = page().items.map((i) => ({ ...i, ...at[i.key as keyof typeof at] }));
    draw(page({ items }));
    const onPage = () => screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent!.replace(SITE, ""));
    expect(through.stories.map((s) => s.title)).toEqual(onPage().filter((title) => title !== "Library hours"));
    expect(through.stories).toContainEqual({ href: "/reading/rel/1", title: "Version 2", from: "Releases" });
    fireEvent.click(screen.getByRole("button", { name: "Local news" }));
    expect(through.stories.map((s) => s.title)).toEqual(onPage().filter((title) => title !== "Library hours"));
    expect(through.stories.map((s) => s.title)).not.toContain("Version 2");
  });

  it("says which story is a video, in words (#1501)", () => {
    draw(page({ items: [story("https://n/1", "Park reopens", NOW - H), story("https://n/2", "Robots", NOW - 2 * H, { video: true })] }));
    expect(screen.getAllByText("Video").map((v) => v.closest("li")!.querySelector("h3")!.textContent)).toEqual([`Robots${SITE}`]);
  });

  it("says which cards have more than it shows, and tells an admin where the feeds are set", () => {
    render(<ReadingList reading={page({ capped: [{ card: "news", name: "Local news" }] })} now={NOW} admin />);
    expect(screen.getByText("Local news has more stories than the newest 30 shown here.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Boards & widgets" }).getAttribute("href")).toBe("/admin/boards");
  });
});

// #824, #1267: on a 320px phone "Tuesday, December 22" ran into "6 more
// stories", and large text in a wide font ran it past the card's edge.
describe("ReadingList's day heading on a narrow phone", () => {
  it("lets the count go under the heading, and the date break only when it's wider than the card", () => {
    draw();
    const today = screen.getByRole("region", { name: /^Today/ });
    const heading = within(today).getByRole("heading", { level: 2 });
    expect(heading.className).toMatch(/\bmin-w-0 grow basis-\[min-content\]/);
    expect(heading.parentElement?.className).toMatch(/\bflex-wrap\b/);
    const date = heading.querySelector("span.text-ink-60");
    expect(date?.className).toMatch(/\bw-max max-w-full\b/);
    expect(date?.className).not.toMatch(/whitespace-nowrap/);
    expect(within(today).getByText("1 more story").className).toMatch(/\bshrink-0\b/);
  });
});
