import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import MediaShelf from "./MediaShelf";
import type { MediaCard } from "@/lib/media";

// A row of the Media page (#840), as its try-out found it.
const viewer = vi.hoisted(() => ({ zone: "America/New_York" }));
vi.mock("@/components/PrefsProvider", () => ({ useViewerZone: () => ({ timezone: viewer.zone, zoneTag: "" }) }));

const NOW = Date.parse("2026-06-15T16:00:00Z");
const DAY = 86_400_000;
const card = (over: Partial<MediaCard>): MediaCard => ({ key: over.name ?? "k", kind: "movie", name: "Arrival", year: 2016, detail: "", at: NOW, poster: null, ...over });
const lines = (name: string) => [...screen.getByRole("heading", { name }).closest("article")!.querySelectorAll("p")].map((p) => p.textContent);

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  viewer.zone = "America/New_York";
});

describe("a card's date", () => {
  it("says the year of something added in another", () => {
    render(<MediaShelf title="Recently added" kind="added" empty="" cards={[card({ name: "Old", at: NOW - 400 * DAY }), card({ name: "Recent", at: NOW - 20 * DAY })]} />);
    expect(lines("Old")).toContain("Added May 11, 2025");
    expect(lines("Recent")).toContain("Added May 26");
  });
  it("takes a date added in the future as today", () => {
    render(<MediaShelf title="Recently added" kind="added" empty="" cards={[card({ name: "Ahead", at: NOW + 5 * DAY })]} />);
    expect(lines("Ahead")).toContain("Added today");
  });
  it("leaves the line out for an episode with no air date", () => {
    render(<MediaShelf title="This week on TV" kind="airs" empty="" cards={[card({ name: "Silo", kind: "episode", detail: "S02E05", at: null })]} />);
    expect(lines("Silo")).toEqual(["S02E05"]);
  });
  it("gives a film's day as the date it is, and every way it comes out that day", () => {
    // Tomorrow's date, which an instant would put on today's evening in
    // New York.
    const tomorrow = Date.parse("2026-06-16T00:00:00Z");
    render(<MediaShelf title="Coming soon" kind="out" empty="" cards={[card({ name: "Opens", at: tomorrow, allDay: true, release: ["Cinemas", "Digital"] })]} />);
    expect(lines("Opens")).toContain("In cinemas and digital · Tomorrow");
  });
});

// The site in Los Angeles keeps a release while it's today there; a viewer
// in Berlin, past their midnight, was told "Yesterday" (#840's review).
describe("a release, for a viewer ahead of the site's zone", () => {
  it("is never yesterday while the site still counts it as today", () => {
    viewer.zone = "Europe/Berlin";
    // 8 PM on the 19th in Los Angeles: 5 AM on the 20th in Berlin.
    vi.setSystemTime(Date.parse("2026-12-20T04:00:00Z"));
    const day = (date: string) => Date.parse(`${date}T00:00:00Z`);
    render(
      <MediaShelf
        title="Coming soon"
        kind="out"
        empty=""
        cards={[
          card({ name: "Still today there", at: day("2026-12-19"), allDay: true, release: ["Digital"] }),
          card({ name: "Their today", at: day("2026-12-20"), allDay: true, release: ["Physical"] }),
          card({ name: "Their tomorrow", at: day("2026-12-21"), allDay: true, release: ["Cinemas"] }),
        ]}
      />
    );
    expect(lines("Still today there")).toContain("Digital · Today");
    expect(lines("Their today")).toContain("On disc · Today");
    expect(lines("Their tomorrow")).toContain("In cinemas · Tomorrow");
  });
});

describe("a poster that can't be had", () => {
  const poster = "/api/media/poster/" + "a".repeat(32);
  const shown = () => document.querySelector("article img");
  const letter = (name: string) => screen.getByRole("heading", { name }).closest("article")!.querySelector("[aria-hidden]")?.textContent;

  it("falls back to the title's letter when it fails", () => {
    render(<MediaShelf title="Recently added" kind="added" empty="" cards={[card({ name: "Conclave", poster })]} />);
    const img = shown()!;
    // As the browser has it while it's on its way.
    Object.defineProperty(img, "complete", { value: false, configurable: true });
    img.dispatchEvent(new Event("error"));
    return vi.waitFor(() => {
      expect(shown()).toBeNull();
      expect(letter("Conclave")).toBe("C");
    });
  });
  it("is asked for again, and drawn once it's there", () => {
    vi.useFakeTimers({ now: NOW });
    const asked: { onload?: () => void; onerror?: () => void; src?: string }[] = [];
    vi.stubGlobal(
      "Image",
      class {
        constructor() {
          asked.push(this);
        }
      }
    );
    try {
      render(<MediaShelf title="Recently added" kind="added" empty="" cards={[card({ name: "Conclave", poster })]} />);
      act(() => void vi.advanceTimersByTime(10 * 60_000));
      expect(asked).toHaveLength(0);
      Object.defineProperty(shown()!, "complete", { value: false, configurable: true });
      act(() => void shown()!.dispatchEvent(new Event("error")));
      act(() => void vi.advanceTimersByTime(45_000));
      expect(asked.map((i) => i.src)).toEqual([poster]);
      // Still not there: the letter stays, and the next is once the server's
      // five minutes are over.
      act(() => asked[0].onerror!());
      expect(letter("Conclave")).toBe("C");
      act(() => void vi.advanceTimersByTime(5 * 60_000));
      expect(asked).toHaveLength(1);
      act(() => void vi.advanceTimersByTime(30_000));
      expect(asked).toHaveLength(2);
      act(() => asked[1].onload!());
      expect(shown()?.getAttribute("src")).toBe(poster);
      act(() => void vi.advanceTimersByTime(10 * 60_000));
      expect(asked).toHaveLength(2);
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it("finds one that failed before the page came to life", () => {
    // Done, with nothing to draw: what a failed load leaves.
    const complete = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, "complete");
    const width = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, "naturalWidth");
    Object.defineProperty(HTMLImageElement.prototype, "complete", { get: () => true, configurable: true });
    Object.defineProperty(HTMLImageElement.prototype, "naturalWidth", { get: () => 0, configurable: true });
    try {
      render(<MediaShelf title="Recently added" kind="added" empty="" cards={[card({ name: "Anora", poster })]} />);
      expect(shown()).toBeNull();
      expect(letter("Anora")).toBe("A");
    } finally {
      if (complete) Object.defineProperty(HTMLImageElement.prototype, "complete", complete);
      if (width) Object.defineProperty(HTMLImageElement.prototype, "naturalWidth", width);
    }
  });
});

describe("a long name", () => {
  const long = "Supercalifragilisticexpialidociousandthensomemoreofthesame";
  it("is whole for a screen reader and on hover, and breaks rather than running off the card", () => {
    render(<MediaShelf title="Recently added" kind="added" empty="" cards={[card({ name: long, year: 2026, detail: "Director's cut" })]} />);
    const heading = screen.getByRole("heading", { name: long });
    expect(heading.getAttribute("title")).toBe(long);
    expect(screen.getByText("2026 · Director's cut").getAttribute("title")).toBe("2026 · Director's cut");
    expect(heading.className).toMatch(/line-clamp-2/);
    expect(heading.className).toContain("[overflow-wrap:anywhere]");
  });
  // #840's review: a title on the card was its accessible name, so a screen
  // reader said each card's name twice.
  it("gives the card no name of its own beside its heading's", () => {
    render(<MediaShelf title="Recently added" kind="added" empty="" cards={[card({ name: "Conclave", year: 2024 })]} />);
    expect(screen.getByRole("heading", { name: "Conclave" }).closest("article")!.hasAttribute("title")).toBe(false);
    expect(screen.getByRole("article").getAttribute("aria-label")).toBeNull();
  });
});

describe("a row from the keyboard", () => {
  // Each element observed, with the callback to report it laid out.
  let report: (() => void) | null = null;
  beforeEach(() => {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(private cb: () => void) {}
        observe() {
          report = () => act(() => this.cb());
        }
        disconnect() {}
      }
    );
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    report = null;
  });
  const laidOut = (scroll: number, client: number) => {
    const row = document.querySelector<HTMLElement>("[data-media-row]")!;
    Object.defineProperty(row, "scrollWidth", { value: scroll, configurable: true });
    Object.defineProperty(row, "clientWidth", { value: client, configurable: true });
    report!();
    return row;
  };
  const cards = Array.from({ length: 8 }, (_, i) => card({ name: `Film ${i}`, key: `k${i}` }));

  it("is no Tab stop while nothing in it runs past the screen", () => {
    render(<MediaShelf title="Coming soon" kind="out" empty="" cards={cards} />);
    const row = laidOut(900, 900);
    expect(row.hasAttribute("tabindex")).toBe(false);
  });
  it("is one when it does, and Home and End go to its ends", () => {
    render(<MediaShelf title="Coming soon" kind="out" empty="" cards={cards} />);
    const row = laidOut(1200, 390);
    expect(row.tabIndex).toBe(0);
    const scrollTo = vi.fn();
    row.scrollTo = scrollTo as unknown as typeof row.scrollTo;
    fireEvent.keyDown(row, { key: "End" });
    expect(scrollTo).toHaveBeenLastCalledWith({ left: 1200 });
    fireEvent.keyDown(row, { key: "Home" });
    expect(scrollTo).toHaveBeenLastCalledWith({ left: 0 });
  });
});

describe("what an admin is told of a source", () => {
  // #840's second try-out: on an empty row the admin's reason came before
  // the row's own words, under "Only admins see which", where the kind was
  // everyone's to read.
  it("comes after what everyone is told, said to be for admins alone", () => {
    render(
      <MediaShelf
        title="This week on TV"
        kind="airs"
        empty="Can't be read just now. Try again later."
        cards={[]}
        trouble={[{ name: "Sonarr 4K", line: "Can't reach it: Timed out", href: "/admin/integrations?edit=sonarr-4k" }]}
      />
    );
    const text = screen.getByRole("region", { name: "This week on TV" }).textContent!;
    expect(text.indexOf("Can't be read just now")).toBeGreaterThan(-1);
    expect(text.indexOf("Can't be read just now")).toBeLessThan(text.indexOf("Seen by admins only:"));
    expect(text.indexOf("Seen by admins only:")).toBeLessThan(text.indexOf("Sonarr 4K: Can't reach it"));
    expect(text).not.toContain("Only admins see which");
  });
  it("names it and why, and links to it with words wide enough to press", () => {
    render(
      <MediaShelf
        title="Recently added"
        kind="added"
        empty=""
        cards={[card({ name: "Conclave" })]}
        notes={["Plex can't be read just now, so what's new on it isn't here."]}
        trouble={[{ name: "Plex", line: "Can't reach it: Timed out", href: "/admin/integrations?edit=plex" }]}
      />
    );
    const link = screen.getByRole("link", { name: "Open it in Integrations" });
    expect(link.getAttribute("href")).toBe("/admin/integrations?edit=plex");
    expect(link.className).toContain("max-md:min-h-11");
    expect(link.closest("li")!.textContent).toBe("Plex: Can't reach it: Timed out. Open it in Integrations");
  });
});
