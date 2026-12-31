import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ViewAsAccount } from "@/components/SiteHref";
import { READ_KEY, keepPlace, keptPlace } from "@/components/reading/store";
import type { ArticleElement } from "@/lib/article";
import type { NoText, Story, StoryText } from "@/lib/story";
import StoryPage, { NoStory } from "./StoryPage";

// A story read in the app (#1430): what the page says of it, what opening it
// remembers and asks for, and what it says when there's no text or no story.

const NOW = Date.UTC(2026, 11, 30, 15);
const words = (text: string): ArticleElement => ({ tag: "p", children: [text] });
const story: Story = {
  id: "park",
  key: "https://news.example/park",
  title: "Riverside park reopens",
  url: "https://news.example/park",
  publishedAt: NOW - 86_400_000,
  author: "Dana Whitfield",
  feed: "Local news",
  summary: "The park is open again.",
  text: { article: { nodes: [words("Two years after the flood.")] }, lang: "en", dir: "ltr" },
  newer: { id: "newer", title: "Library extends its hours" },
  older: { id: "older", title: "Snow on Thursday" },
  others: { list: "Local news", newer: [], older: [] },
};
const page = (over: Partial<Story> = {}) => <StoryPage card="news" story={{ ...story, ...over }} now={NOW} bar={null} />;
const none = (why: NoText, over: Partial<Story> = {}) => page({ text: { none: why }, ...over });
const readHere = () => JSON.parse(window.localStorage.getItem(READ_KEY) ?? "[]") as string[];

const asked = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
beforeEach(() => {
  window.localStorage.clear();
  asked.mockReset();
  vi.stubGlobal("fetch", asked);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("a story's page", () => {
  it("has its title, its feed, when and who, its text, the original and the stories either side", () => {
    render(page());
    expect(screen.getByRole("heading", { level: 1, name: "Riverside park reopens" })).toBeTruthy();
    expect(document.querySelector("header")!.textContent).toMatch(/Local news, Yesterday, .+, By Dana Whitfield, 1 min read/);
    const text = screen.getByRole("article");
    expect([text.textContent, text.lang, text.dir]).toEqual(["Two years after the flood.", "en", "ltr"]);
    // Its summary is for when there's no more.
    expect(screen.queryByText("The park is open again.")).toBeNull();
    const original = screen.getByRole("link", { name: "Open the original" });
    expect(original.getAttribute("href")).toBe("https://news.example/park");
    // It says nothing of where it was followed from.
    expect(original.getAttribute("rel")).toBe("noreferrer");
    expect(screen.getByRole("link", { name: "Reading" }).getAttribute("href")).toBe("/reading");
    const beside = within(screen.getByRole("navigation", { name: "Next and previous stories" }));
    expect(beside.getAllByRole("link").map((a) => [a.textContent, a.getAttribute("href")])).toEqual([
      ["PreviousLibrary extends its hours", "/reading/news/newer"],
      ["NextSnow on Thursday", "/reading/news/older"],
    ]);
    expect(asked).not.toHaveBeenCalled();
  });

  it("marks it read by opening it, and can leave it unread", async () => {
    const user = userEvent.setup();
    render(page());
    expect(readHere()).toEqual([story.key]);
    await user.click(screen.getByRole("button", { name: "Mark as unread" }));
    expect(readHere()).toEqual([]);
    await user.click(screen.getByRole("button", { name: "Mark as read" }));
    expect(readHere()).toEqual([story.key]);
  });

  it("starts afresh with the next one", async () => {
    const user = userEvent.setup();
    const { rerender } = render(page());
    await user.click(screen.getByRole("button", { name: "Mark as unread" }));
    rerender(page({ id: "older", key: "older", title: "Snow on Thursday" }));
    expect(readHere()).toEqual(["older"]);
    expect(screen.getByRole("button", { name: "Mark as unread" })).toBeTruthy();
  });

  it("offers no original where its feed gives no address", () => {
    render(none("summaryOnly", { url: "" }));
    expect(screen.queryByRole("link", { name: /original|Read it on/ })).toBeNull();
  });

  it("says when there's more of it than is kept, and where", () => {
    render(page({ text: { article: { nodes: [words("A")], cut: true } } }));
    expect(screen.getByRole("link", { name: "Read the rest on news.example" }).getAttribute("href")).toBe(story.url);
  });

  it("says at both ends when it may not be all of an article, or that it isn't, and never both", () => {
    const { rerender } = render(page({ text: { article: { nodes: [words("A")], partial: true } } }));
    expect(screen.getAllByText(/This may not be the whole article/)).toHaveLength(2);
    expect(document.querySelector("[data-missing]")!.compareDocumentPosition(screen.getByRole("article")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByRole("link", { name: "Read it on news.example" }).getAttribute("href")).toBe(story.url);
    rerender(page({ text: { article: { nodes: [words("A")], partial: true, cut: true } } }));
    expect(screen.queryByText(/may not be/)).toBeNull();
    expect(screen.getByText("This isn't the whole story. The original has the rest.")).toBeTruthy();
    expect(screen.getByRole("heading", { level: 2, name: "There's more of this story" })).toBeTruthy();
  });

  it("says when its feed has only its start, or may have, and not how long that takes to read", () => {
    const { rerender } = render(page({ text: { article: { nodes: [words("A")] }, start: "maybe" } }));
    expect(screen.getByRole("heading", { level: 2, name: "This is all its feed has" })).toBeTruthy();
    expect(screen.getByText("There may be more of it on its site.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Read it on news.example" }).getAttribute("href")).toBe(story.url);
    expect(document.querySelector("[data-missing]")).toBeNull();
    expect(screen.queryByText(/min read/)).toBeNull();
    rerender(page({ text: { article: { nodes: [words("A")] }, start: "surely" } }));
    expect(screen.getByText("This isn't the whole story. The original has the rest.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Read the rest on news.example" })).toBeTruthy();
    for (const part of [{ cut: true }, { partial: true }] as const) {
      rerender(page({ text: { article: { nodes: [words("A")], ...part } } }));
      expect(screen.queryByText(/min read/)).toBeNull();
    }
    rerender(page());
    expect(screen.getByText("1 min read")).toBeTruthy();
  });
});

// #1433. jsdom lays nothing out, so the page here is what this says it is: a
// window 800 tall, and a story of five blocks of 1,000 that begins 300 down.
describe("the place in a story, and the title as it opens", () => {
  const long: StoryText = { article: { nodes: Array.from({ length: 5 }, (_, n) => words(`Part ${n}.`)) } };
  const moveTo = (y: number) => {
    Object.assign(window, { scrollY: y });
    window.dispatchEvent(new Event("scroll"));
  };
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.stubGlobal("innerHeight", 800);
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
    vi.stubGlobal("scrollTo", ({ top }: { top: number }) => moveTo(top));
    Object.assign(window, { scrollY: 0 });
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      const block = this.tagName === "ARTICLE" ? null : [...(this.parentElement?.children ?? [])].indexOf(this);
      const top = 300 - window.scrollY + (block ?? 0) * 1_000;
      return { top, height: block === null ? 5_000 : 1_000, bottom: top + (block === null ? 5_000 : 1_000) } as DOMRect;
    });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });
  const settle = () => act(() => vi.advanceTimersByTime(300));

  it("is kept as it's read, and gone back to, with a way to the top", async () => {
    const { unmount } = render(page({ text: long }));
    expect(window.scrollY).toBe(0);
    moveTo(300 + 2_250 - 96);
    settle();
    expect(keptPlace(story.key)).toEqual({ block: 2, into: 0.25 });
    unmount();
    Object.assign(window, { scrollY: 0 });
    render(page({ text: long }));
    expect(window.scrollY).toBe(300 + 2_250 - 96);
    expect(screen.getByText("Back where you left off")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Start from the top" }));
    settle();
    expect(window.scrollY).toBe(0);
    expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1 }));
    expect(keptPlace(story.key)).toBeNull();
  });

  it("is let go at a story's end, and never taken from another page's", () => {
    const { unmount } = render(page({ text: long }));
    moveTo(2_000);
    settle();
    moveTo(300 + 5_000 - 800);
    settle();
    expect(keptPlace(story.key)).toBeNull();
    moveTo(2_000);
    settle();
    const kept = keptPlace(story.key);
    // Back: the browser puts the page where the list was before it's drawn.
    fireEvent.popState(window);
    moveTo(4_000);
    settle();
    unmount();
    moveTo(3_000);
    settle();
    expect(keptPlace(story.key)).toEqual(kept);
  });

  it("says nothing where the browser has gone back there itself", () => {
    keepPlace(story.key, { block: 3, into: 0 });
    Object.assign(window, { scrollY: 300 + 3_000 - 96 });
    render(page({ text: long }));
    expect(window.scrollY).toBe(300 + 3_000 - 96);
    expect(screen.queryByText("Back where you left off")).toBeNull();
  });

  it("isn't gone back to by someone who read on while the text came, or under View as", async () => {
    keepPlace(story.key, { block: 3, into: 0 });
    let answer: (response: Response) => void = () => {};
    asked.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const { unmount } = render(none("canFetch"));
    moveTo(500);
    answer(Response.json(long));
    await screen.findByRole("article");
    expect(window.scrollY).toBe(500);
    unmount();
    Object.assign(window, { scrollY: 0 });
    render(<ViewAsAccount account="sam">{page({ text: long })}</ViewAsAccount>);
    expect(window.scrollY).toBe(0);
    moveTo(2_000);
    settle();
    expect(keptPlace(story.key)).toEqual({ block: 3, into: 0 });
  });

  it("puts the focus on the title, unless someone has moved it", () => {
    const { rerender, unmount } = render(page());
    expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1 }));
    rerender(page({ id: "older", key: "older", title: "Snow on Thursday" }));
    expect(document.activeElement!.textContent).toBe("Snow on Thursday");
    unmount();
    const field = document.body.appendChild(document.createElement("input"));
    field.focus();
    render(page());
    expect(document.activeElement).toBe(field);
    field.remove();
  });
});

describe("a story with no text in its feed", () => {
  it("has its summary, why, and the way to the original, and asks for nothing", () => {
    for (const why of ["summaryOnly", "paywalled", "refused", "scripts", "slowDown", "tooLarge", "notPublic", "gone", "unreadable", "unreachable"] as const) {
      const { unmount } = render(none(why));
      expect(screen.queryByRole("article")).toBeNull();
      expect(screen.getByText("The park is open again.")).toBeTruthy();
      expect(screen.getByRole("heading", { level: 2 }).textContent, why).toBeTruthy();
      // One way to it, and at the top only where it leads to a page that's gone.
      expect(screen.getAllByRole("link", { name: /original|Read it on/ }).map((a) => [a.textContent, a.getAttribute("href")]), why).toEqual([[why === "gone" ? "Open the original" : "Read it on news.example", story.url]]);
      expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
      unmount();
    }
    expect(asked).not.toHaveBeenCalled();
  });

  const picture = "/api/feed/picture?feed=news&p=lead";
  const fetched: StoryText = { article: { nodes: [{ tag: "figure", children: [{ tag: "img", src: "/api/feed/picture?feed=news&story=park&p=own", alt: "" }] }, words("The whole of it.")] }, lang: "nl", dir: "ltr" };

  // #1437: opening it is what sends the server out, by the card and its id.
  it("asks for its article once it's opened, where that may be had", async () => {
    let answer: (response: Response) => void = () => {};
    asked.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    render(none("canFetch", { picture }));
    expect(asked).toHaveBeenCalledOnce();
    expect(asked.mock.calls[0][0]).toBe("/api/feed/article");
    expect(asked.mock.calls[0][1]).toMatchObject({ method: "POST", body: JSON.stringify({ feed: "news", story: "park" }) });
    expect(screen.getByRole("status").textContent).toContain("Loading the story");
    expect(screen.getByText("The park is open again.")).toBeTruthy();
    expect(document.querySelector("img")!.getAttribute("src")).toBe(picture);
    answer(Response.json(fetched));
    const text = await screen.findByRole("article");
    expect([text.textContent, text.lang]).toEqual(["The whole of it.", "nl"]);
    // Its own pictures in place of the feed's, and its text of its summary.
    expect([...document.querySelectorAll("img")].map((i) => i.getAttribute("src"))).toEqual(["/api/feed/picture?feed=news&story=park&p=own"]);
    expect(screen.queryByText("The park is open again.")).toBeNull();
  });

  it("can be asked again when too many were being fetched, or nothing answered", async () => {
    const user = userEvent.setup();
    asked.mockResolvedValueOnce(Response.json({ none: "busy" }));
    asked.mockResolvedValueOnce(new Response(null, { status: 429 }));
    asked.mockRejectedValueOnce(new TypeError("offline"));
    asked.mockResolvedValueOnce(Response.json(fetched));
    render(none("canFetch"));
    for (const [n, why] of ["Too many are being fetched at once.", "A lot of stories were fetched from here in the last few minutes.", "This server didn't answer."].entries()) {
      await screen.findByText(why);
      await user.click(screen.getByRole("button", { name: "Try again" }));
      await waitFor(() => expect(asked).toHaveBeenCalledTimes(n + 2));
    }
    expect((await screen.findByRole("article")).textContent).toBe("The whole of it.");
  });

  it("has what its feed says when the article can't be fetched just now, and can ask again", async () => {
    const user = userEvent.setup();
    asked.mockResolvedValueOnce(new Response(null, { status: 429 }));
    asked.mockResolvedValueOnce(Response.json(fetched));
    render(page({ text: { none: "canFetch", own: { article: { nodes: [words("The start of it.")] }, start: "maybe" } } }));
    expect(screen.queryByRole("article")).toBeNull();
    expect((await screen.findByRole("article")).textContent).toBe("The start of it.");
    expect(screen.getByRole("heading", { level: 2, name: "This is all its feed has" })).toBeTruthy();
    expect(screen.getByText(/couldn't be fetched just now\. A lot of stories/)).toBeTruthy();
    expect(screen.queryByText(/min read/)).toBeNull();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.getByRole("article").textContent).toBe("The whole of it."));
  });

  it("says why once the answer is that it can't be had", async () => {
    asked.mockResolvedValue(Response.json({ none: "paywalled" }));
    render(none("canFetch"));
    expect(await screen.findByRole("heading", { level: 2, name: "This one isn't free to read" })).toBeTruthy();
  });
});

// Neither person's is changed by the admin's look at a member's pages (#786).
describe("a story under View as", () => {
  const theirs = (what: React.ReactNode) => render(<ViewAsAccount account="sam">{what}</ViewAsAccount>);
  it("marks nothing, and stays there", () => {
    theirs(page());
    expect(readHere()).toEqual([]);
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByRole("link", { name: "Reading" }).getAttribute("href")).toBe("/admin/view-as/sam/reading");
    expect(screen.getByRole("link", { name: /Snow on Thursday/ }).getAttribute("href")).toBe("/admin/view-as/sam/reading/news/older");
  });

  it("fetches nothing", () => {
    theirs(none("canFetch"));
    expect(asked).not.toHaveBeenCalled();
    expect(screen.getByRole("heading", { level: 2, name: "Its text is fetched when they open it" })).toBeTruthy();
    cleanup();
    theirs(page({ text: { none: "canFetch", own: { article: { nodes: [words("The start of it.")] }, start: "maybe" } } }));
    expect(asked).not.toHaveBeenCalled();
    expect(screen.getByRole("article").textContent).toBe("The start of it.");
  });
});

// On a wide screen, beside the story.
describe("the feed's other stories", () => {
  const other = (n: number, over = {}) => ({ key: `k${n}`, title: `Story ${n}`, url: `https://news.example/${n}`, page: `/reading/news/${n}`, publishedAt: null, ...over });
  const beside = () => screen.queryByRole("navigation", { name: "More from Local news" });
  it("are listed after it, in the feed's order, those read said so and those that leave marked", () => {
    window.localStorage.setItem(READ_KEY, JSON.stringify(["k2"]));
    render(page({ others: { list: "Local news", newer: [other(1)], older: [other(2), other(3, { page: undefined })] } }));
    expect(within(beside()!).getAllByRole("link").map((a) => [a.textContent, a.getAttribute("href"), a.getAttribute("target")])).toEqual([
      ["Story 1", "/reading/news/1", null],
      ["Story 2, read", "/reading/news/2", null],
      ["Story 3 (opens in a new tab)", "https://news.example/3", "_blank"],
    ]);
    expect(beside()!.querySelectorAll("[data-leaves]")).toHaveLength(1);
    expect(screen.getByRole("article").compareDocumentPosition(beside()!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("are as many as there's room for, the nearest kept, and none makes no list", () => {
    vi.stubGlobal("innerHeight", 400);
    // Its heading and its room, then 60 a story.
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (this: HTMLElement) {
      return 50 + 60 * [...this.querySelectorAll("li")].filter((li) => !li.hidden).length;
    });
    const { unmount } = render(page({ others: { list: "Local news", newer: [1, 2, 3, 4].map((n) => other(n)), older: [5, 6, 7, 8].map((n) => other(n)) } }));
    const shown = () => [...beside()!.querySelectorAll("li")].filter((li) => !li.hidden).map((li) => li.textContent);
    expect(shown()).toEqual(["Story 3", "Story 4", "Story 5", "Story 6", "Story 7"]);
    expect(beside()!.hasAttribute("data-tall")).toBe(false);
    vi.stubGlobal("innerHeight", 90);
    fireEvent(window, new Event("resize"));
    expect(shown()).toEqual(["Story 5"]);
    expect(beside()!.hasAttribute("data-tall")).toBe(true);
    unmount();
    vi.restoreAllMocks();
    render(page());
    expect(beside()).toBeNull();
  });
});

describe("no story to show", () => {
  it("says it's gone from its feed, or that the feed can't be read and to try again", () => {
    const { rerender } = render(<NoStory missing="story" here="/reading/news/x" bar={null} />);
    expect(screen.getByRole("heading", { level: 1, name: "This story isn't in its feed any more" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Try again" })).toBeNull();
    rerender(<NoStory missing="feed" here="/reading/news/x" bar={null} />);
    expect(screen.getByRole("heading", { level: 1, name: "Couldn't read this story's feed" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Try again" }).getAttribute("href")).toBe("/reading/news/x");
  });
});
