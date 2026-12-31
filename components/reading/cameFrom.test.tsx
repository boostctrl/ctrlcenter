import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ComponentProps, ReactNode } from "react";
import { ViewAsAccount } from "../SiteHref";
import StoryLink from "./StoryLink";
import StoryHops from "./StoryHops";
import { StoriesInList, StoriesOnBoard, StoryBack, StoryHop } from "./cameFrom";

// Where a story's own link back leads (#1431), and what shows that a press was
// heard. The router is played here: a link followed only says so, and `open`
// draws the page it leads to.
const at = vi.hoisted(() => ({ pending: false, path: "/" }));
vi.mock("next/navigation", () => ({ usePathname: () => at.path }));
vi.mock("next/link", () => ({
  default: ({ onNavigate, prefetch, ...props }: ComponentProps<"a"> & { onNavigate?: (e: { preventDefault: () => void }) => void; prefetch?: boolean }) => (
    <a
      {...props}
      data-prefetch={prefetch}
      onClick={(e) => {
        e.preventDefault();
        if (!e.ctrlKey) onNavigate?.({ preventDefault: () => {} });
      }}
    />
  ),
  useLinkStatus: () => ({ pending: at.pending }),
}));

const STORY = "/reading/news/one";
const link = () => (
  <StoryLink story={{ url: "https://news.example/1", page: STORY }} none={null}>
    Park reopens
  </StoryLink>
);
// The story's page, by its link back. `entry` is what the history has for it:
// nothing for one that's new there.
const open = (path: string, entry: unknown = null) => {
  cleanup();
  at.path = path;
  window.history.replaceState(entry, "", path);
  render(
    <>
      <StoryBack />
      <StoryHop href="/reading/news/two">Snow</StoryHop>
    </>
  );
  return screen.getAllByRole("link")[0];
};
const press = (name: string, init?: MouseEventInit) => fireEvent.click(screen.getByRole("link", { name }), init);
const says = (a: HTMLElement) => [a.textContent, a.getAttribute("href")];
const went = vi.fn();

beforeEach(() => {
  at.pending = false;
  went.mockReset();
  vi.spyOn(window.history, "go").mockImplementation(went);
  vi.spyOn(window.history, "length", "get").mockReturnValue(9);
  window.history.replaceState(null, "", "/reading?card=news");
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("leads back to the board it was opened on, by its name, however many stories on", () => {
  render(
    <StoriesOnBoard href="/b/kitchen" name="Kitchen">
      {link()}
    </StoriesOnBoard>
  );
  press("Park reopens");
  expect(says(open(STORY))).toEqual(["Kitchen", "/b/kitchen"]);
  const first: unknown = window.history.state;
  press("Kitchen");
  expect(went).toHaveBeenLastCalledWith(-1);
  // On to the next, whose way back is a step longer.
  press("Snow");
  open("/reading/news/two");
  press("Kitchen");
  expect(went).toHaveBeenLastCalledWith(-2);
  // Back to the first, or reloading it: its own entry knows.
  open(STORY, first);
  press("Kitchen");
  expect(went).toHaveBeenLastCalledWith(-1);
});

it("leads back to Reading as it was, and to its top from a story opened by its address", () => {
  expect(says(open(STORY))).toEqual(["Reading", "/reading"]);
  press("Reading");
  expect(went).not.toHaveBeenCalled();
  // One opened in a tab of its own has nothing behind it.
  cleanup();
  render(link());
  press("Park reopens", { ctrlKey: true });
  expect(says(open(STORY))).toEqual(["Reading", "/reading"]);
  cleanup();
  window.history.replaceState(null, "", "/reading?card=news");
  render(link());
  press("Park reopens");
  expect(says(open(STORY))).toEqual(["Reading", "/reading?card=news"]);
  press("Reading");
  expect(went).toHaveBeenLastCalledWith(-1);
});

// A reload while a story's picture is open leaves the page on the picture's own
// entry in the history (#1523), a step further on.
it("counts the step of a picture that was open over it", () => {
  open(STORY, { storyFrom: { href: "/reading", name: "Reading", back: 1 }, overPage: true });
  press("Reading");
  expect(went).toHaveBeenLastCalledWith(-2);
  press("Snow");
  open("/reading/news/two");
  press("Reading");
  expect(went).toHaveBeenLastCalledWith(-3);
});

// #1501: from Reading, with several feeds' stories together.
describe("the stories before and after one", () => {
  const LIST = [
    { href: "/reading/tech/a", title: "Chips", from: "Tech" },
    { href: STORY, title: "Park reopens", from: "Local news" },
    { href: "/reading/comics/b", title: "Four panels", from: "Comics" },
    { href: "/reading/news/two", title: "Snow", from: "Local news" },
  ];
  const FEED = { previous: null, next: { href: "/reading/news/two", title: "Snow" } };
  const list = (stories = LIST) => <StoriesInList stories={stories}>{link()}</StoriesInList>;
  const beside = (path: string, entry: unknown = null, as = (what: ReactNode) => what) => {
    cleanup();
    at.path = path;
    window.history.replaceState(entry, "", path);
    render(as(<StoryHops {...FEED} />));
    return screen.getAllByRole("link").map((a) => [a.textContent, a.getAttribute("href")]);
  };
  const OWN = [["NextSnow", "/reading/news/two"]];

  it("are the list's, as it was when the story was pressed, from one to the next", () => {
    const { rerender } = render(list());
    press("Park reopens");
    // What comes to the list since is for the next time.
    rerender(list([]));
    expect(beside(STORY)).toEqual([
      ["Previous, from TechChips", "/reading/tech/a"],
      ["Next, from ComicsFour panels", "/reading/comics/b"],
    ]);
    fireEvent.click(screen.getByRole("link", { name: /^Next/ }));
    expect(beside("/reading/comics/b").map(([said]) => said)).toEqual(["Previous, from Local newsPark reopens", "Next, from Local newsSnow"]);
    fireEvent.click(screen.getByRole("link", { name: /^Next/ }));
    // The last of it goes nowhere, and not round into its feed.
    expect(beside("/reading/news/two").map(([said]) => said)).toEqual(["Previous, from ComicsFour panels"]);
  });

  it("are its feed's for one opened by its address, on a board, or that isn't in the list", () => {
    expect(beside(STORY)).toEqual(OWN);
    cleanup();
    render(list());
    press("Park reopens");
    beside(STORY);
    const entry: unknown = window.history.state;
    expect(beside("/reading/news/elsewhere", entry)).toEqual(OWN);
    cleanup();
    render(
      <StoriesOnBoard href="/" name="Home">
        {link()}
      </StoriesOnBoard>
    );
    press("Park reopens");
    expect(beside(STORY)).toEqual(OWN);
  });

  it("are its feed's once the list is another's, or the page was loaded again", async () => {
    render(list());
    press("Park reopens");
    beside(STORY);
    const entry = window.history.state as { storyFrom: { list: number } };
    expect(beside(STORY, entry)).not.toEqual(OWN);
    // As after a reload, the entry's list is one nobody has.
    expect(beside(STORY, { storyFrom: { ...entry.storyFrom, list: entry.storyFrom.list - 1 } })).toEqual(OWN);
  });

  it("stay under View as", () => {
    const as = (what: ReactNode) => <ViewAsAccount account="sam">{what}</ViewAsAccount>;
    render(as(list()));
    press("Park reopens");
    expect(beside(`/admin/view-as/sam${STORY}`, null, as).map(([, href]) => href)).toEqual(["/admin/view-as/sam/reading/tech/a", "/admin/view-as/sam/reading/comics/b"]);
  });

  it("say nothing of the list in an address", () => {
    render(list());
    press("Park reopens");
    beside(STORY);
    expect(window.location.search + window.location.hash).toBe("");
    // Nor is it kept with the page: only which list it was.
    expect(JSON.stringify(window.history.state)).not.toMatch(/Chips|Four panels/);
  });
});

it("has the list where it was, and the keyboard on the story, when the list is drawn afresh", () => {
  const top = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({ top: 300 } as DOMRect);
  const by = vi.fn();
  vi.stubGlobal("scrollBy", by);
  render(link());
  expect(by).not.toHaveBeenCalled();
  press("Park reopens");
  const list: unknown = window.history.state;
  open(STORY);
  cleanup();
  window.history.replaceState(list, "", "/reading");
  top.mockReturnValue({ top: 1_700 } as DOMRect);
  render(link());
  expect(by).toHaveBeenCalledWith({ top: 1_400, behavior: "instant" });
  expect(document.activeElement).toBe(screen.getByRole("link"));
  // Once: a reload later leaves it where the reader has gone since.
  cleanup();
  render(link());
  expect(by).toHaveBeenCalledTimes(1);
  vi.unstubAllGlobals();
});

it("goes as near as the list's end lets it, and leaves it there", () => {
  let top = 364;
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(() => ({ top }) as DOMRect);
  // Read since, the story is near the foot of a page that has 925 to scroll.
  const by = vi.fn(({ top: far }: { top: number }) => void (top -= Math.min(far, 925)));
  vi.stubGlobal("scrollBy", by);
  render(link());
  press("Park reopens");
  const list: unknown = window.history.state;
  open(STORY);
  cleanup();
  window.history.replaceState(list, "", "/reading");
  top = 1_330;
  const { rerender } = render(link());
  expect(top).toBe(405);
  expect(document.activeElement).toBe(screen.getByRole("link"));
  // Not tried again as the list is drawn again, under someone who reads on.
  rerender(link());
  window.dispatchEvent(new Event("resize"));
  expect(by).toHaveBeenCalledTimes(1);
  vi.unstubAllGlobals();
});

it("stays under View as", () => {
  const as = (children: ReactNode) => <ViewAsAccount account="sam">{children}</ViewAsAccount>;
  render(
    as(
      <StoriesOnBoard href="/" name="Home">
        {link()}
      </StoriesOnBoard>
    )
  );
  press("Park reopens");
  cleanup();
  at.path = `/admin/view-as/sam${STORY}`;
  render(as(<StoryBack />));
  expect(says(screen.getByRole("link"))).toEqual(["Home", "/admin/view-as/sam"]);
});

it("shows at once that a story was pressed, until it's here", () => {
  const { rerender, container } = render(link());
  expect(container.querySelector("[data-going]")).toBeNull();
  at.pending = true;
  rerender(link());
  // A child of the link itself, which is what's washed over.
  expect(container.querySelector("a > [data-going]")!.textContent).toBe(", opening");
});
