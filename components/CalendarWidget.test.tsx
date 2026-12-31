import { describe, it, expect, vi } from "vitest";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import CalendarWidget from "./CalendarWidget";
import AgendaList from "./AgendaList";
import CalendarWeek from "./CalendarWeek";
import { SOURCE_COLORS, type CalendarEntry, type CalendarSource } from "@/lib/calendar-page";

const refresh = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("./PrefsProvider", () => ({ useLocalePrefs: () => ({ timezone: "UTC", units: "imperial", zoneTag: "" }) }));

// A Tuesday, noon.
const NOW = Date.parse("2026-12-22T12:00:00Z");
const HOUR = 3_600_000;
const own: CalendarSource = { id: "calendar", kind: "feed", label: "Calendar", color: 1 };
const holidays: CalendarSource = { id: "holidays", kind: "holidays", label: "Holidays", color: SOURCE_COLORS.holidays };
const timed = (id: string, title: string, start: string, over: Partial<CalendarEntry> = {}): CalendarEntry => ({ id, source: "calendar", title, start: Date.parse(start), allDay: false, ...over });
const holiday: CalendarEntry = { id: "h0", source: "holidays", title: "Christmas Day", start: Date.parse("2026-12-25T00:00:00Z"), allDay: true, detail: "Public holiday, United States" };

describe("the calendar card", () => {
  // #954: a feed that couldn't be read read as a quiet week.
  it("says a calendar couldn't be read, and keeps No upcoming events for a quiet week", () => {
    const { unmount } = render(<CalendarWidget entries={[]} now={NOW} enabled unreadable />);
    screen.getByText("This calendar couldn't be read just now.");
    expect(screen.queryByText("No upcoming events.")).toBeNull();
    unmount();
    render(<CalendarWidget entries={[]} now={NOW} enabled />);
    // The narrow card's and the wide one's; its width shows one.
    expect(screen.getAllByText("No upcoming events.")).toHaveLength(2);
  });

  it("leaves the card out when it's set to hide and nothing's coming up, not when it couldn't be read (#1322)", () => {
    const { container, rerender } = render(<CalendarWidget entries={[]} now={NOW} enabled hideWhenEmpty />);
    expect(container.innerHTML).toBe("");
    rerender(<CalendarWidget entries={[]} now={NOW} enabled hideWhenEmpty unreadable />);
    screen.getByText("This calendar couldn't be read just now.");
  });

  it("is headed with the calendar's name, or Upcoming without one", () => {
    const { rerender } = render(<CalendarWidget title="Family" entries={[]} now={NOW} enabled />);
    screen.getByRole("heading", { name: "Family" });
    rerender(<CalendarWidget entries={[]} now={NOW} enabled />);
    screen.getByRole("heading", { name: "Upcoming" });
    rerender(<CalendarWidget title="Family" entries={[]} now={NOW} enabled view="month" />);
    screen.getByRole("heading", { name: "Family" });
    rerender(<CalendarWidget entries={[]} now={NOW} enabled view="month" />);
    screen.getByRole("heading", { name: "Calendar" });
  });

  it("still shows what it could read beside a calendar it couldn't, and says so", () => {
    render(<CalendarWidget entries={[holiday]} sources={[own, holidays, { id: "episodes", kind: "episodes", label: "Episodes", color: 11, late: true }]} now={NOW} enabled unreadable />);
    expect(screen.getAllByText("Christmas Day").length).toBeGreaterThan(0);
    screen.getByText("This calendar couldn't be read just now.");
    screen.getByText("Still waiting for the episodes coming.");
    expect(screen.queryByText("No upcoming events.")).toBeNull();
  });
});

// #1248: "Still waiting" stayed for up to a minute after they'd come.
it("asks again in a few seconds for what hadn't answered, but not under an editor", async () => {
  vi.useFakeTimers();
  vi.stubGlobal("fetch", async () => Response.json({ started: 1 }));
  try {
    const sources: CalendarSource[] = [own, { id: "episodes", kind: "episodes", label: "Episodes", color: 7, late: true }];
    const card = <CalendarWidget entries={[]} sources={sources} now={NOW} enabled />;
    const { rerender } = render(<div inert>{card}</div>);
    await act(() => vi.advanceTimersByTimeAsync(4_000));
    expect(refresh).not.toHaveBeenCalled();
    rerender(<section>{card}</section>);
    await act(() => vi.advanceTimersByTimeAsync(4_000));
    expect(refresh).toHaveBeenCalledTimes(1);
  } finally {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});

it("says a calendar with a name has nothing coming up, over what's beside it", () => {
  const { rerender } = render(<CalendarWidget title="Bins" named entries={[holiday]} sources={[own, holidays]} now={NOW} enabled />);
  expect(screen.getAllByText("Nothing coming up on Bins itself.")).toHaveLength(2);
  rerender(<CalendarWidget title="Bins" named entries={[holiday, timed("a", "Recycling", "2026-12-23T08:00:00Z")]} sources={[own, holidays]} now={NOW} enabled />);
  expect(screen.queryByText(/Nothing coming up/)).toBeNull();
  // Nor of one that couldn't be read, which isn't known.
  rerender(<CalendarWidget title="Bins" named unreadable entries={[holiday]} sources={[own, holidays]} now={NOW} enabled />);
  expect(screen.queryByText(/Nothing coming up/)).toBeNull();
});

it("marks a month's day with a dot for each source, in its colour", () => {
  const blue = timed("a", "Dentist", "2026-12-25T15:00:00Z");
  const { container } = render(<CalendarWidget view="month" entries={[blue, { ...blue, id: "b" }, holiday]} sources={[{ ...own, color: 6 }, holidays]} now={NOW} enabled />);
  expect([...container.querySelectorAll<HTMLElement>("[aria-hidden] > [style]")].map((d) => d.style.background).sort()).toEqual(["var(--cal-4)", "var(--cal-6)"]);
  // Which is which, under it (#1476).
  expect(within(screen.getByRole("list", { name: "Which color is which" })).getAllByRole("listitem").map((l) => l.textContent)).toEqual(["Calendar", "Holidays"]);
});

// #1476: an empty month was a grid with nothing to say, and a wide one half blank.
it("says a month has nothing on, and lists what's next beside a wide one", () => {
  const { rerender } = render(<CalendarWidget view="month" entries={[]} sources={[own, holidays]} now={NOW} enabled />);
  screen.getByText("Nothing on this month.");
  expect(screen.queryByRole("list", { name: "Which color is which" })).toBeNull();
  rerender(<CalendarWidget view="month" entries={[]} sources={[own, holidays]} now={NOW} enabled unreadable />);
  expect(screen.queryByText("Nothing on this month.")).toBeNull();
  rerender(<CalendarWidget view="month" entries={[holiday]} sources={[own, holidays]} now={NOW} enabled />);
  expect(screen.queryByText("Nothing on this month.")).toBeNull();
  expect(screen.getAllByText("Christmas Day")[0].closest("a")?.getAttribute("href")).toBe("/calendar?day=2026-12-25");
});

// Its try-out: at a board's full width, the right half of the card was blank.
// From what width there are two is the smoke test's (monthCard).
it("lists twice as many beside a month where there's room, in two columns, the soonest down the first", () => {
  const days = Array.from({ length: 12 }, (_, i) => timed(`d${i}`, `Day ${i}`, `2026-12-${23 + (i % 8)}T1${i % 8}:00:00Z`)).slice(0, 7);
  const lists = (entries: CalendarEntry[]) => {
    const { container, unmount } = render(<CalendarWidget view="month" entries={entries} sources={[own]} now={NOW} enabled count={4} />);
    const found = [...container.querySelectorAll<HTMLElement>("ul[data-rows]")].map((ul) => ({ rows: ul.children.length, down: ul.style.getPropertyValue("--rows"), shown: ul.parentElement!.className }));
    unmount();
    return found;
  };
  expect(lists(days)).toEqual([
    { rows: 4, down: "", shown: "@min-[65rem]/month:hidden" },
    { rows: 7, down: "4", shown: "hidden @min-[65rem]/month:block" },
  ]);
  // No more rows than there are, or the empty ones leave a gap.
  expect(lists(days.slice(0, 2))[1]).toMatchObject({ rows: 2, down: "2" });
});

// Its try-out: "Next" had nothing under it, and why was in small print under the
// month, where a card too narrow for the list still has it.
it("says why there's nothing next beside a month, where the list would be", () => {
  const late: CalendarSource = { id: "episodes", kind: "episodes", label: "Episodes", color: 11, late: true };
  const { rerender } = render(<CalendarWidget view="month" entries={[]} sources={[own]} now={NOW} enabled unreadable />);
  const next = () => within(screen.getByText("Next").parentElement!);
  const under = (words: string) => screen.getAllByText(words).filter((p) => !screen.getByText("Next").parentElement!.contains(p));
  next().getByText("This calendar couldn't be read just now.");
  expect(next().queryByText("No upcoming events.")).toBeNull();
  expect(under("This calendar couldn't be read just now.")).toHaveLength(1);
  // Over what could be read, so those days aren't taken for all there is.
  rerender(<CalendarWidget view="month" entries={[holiday]} sources={[own, holidays, late]} now={NOW} enabled unreadable />);
  const words = screen.getByText("Next").parentElement!.textContent!;
  expect(["couldn't be read", "Christmas Day", "Still waiting for the episodes coming."].map((w) => words.indexOf(w)).every((at, i, all) => at > (all[i - 1] ?? 0))).toBe(true);
});

// Its try-out: the whole month was one link, to today.
it("opens a month's day on that day, with one Tab stop for them all, and has its days read out", () => {
  const { rerender } = render(<CalendarWidget view="month" entries={[holiday, timed("a", "Dentist", "2026-12-25T15:00:00Z")]} sources={[own, holidays]} now={NOW} enabled />);
  const days = within(screen.getByRole("group", { name: "Days of December 2026" })).getAllByRole("link");
  expect(days.length % 7).toBe(0);
  expect(screen.getByRole("link", { name: "Friday, December 25, 2 events" }).getAttribute("href")).toBe("/calendar?day=2026-12-25");
  expect(days.filter((d) => d.tabIndex === 0).map((d) => d.getAttribute("aria-current"))).toEqual(["date"]);
  screen.getByRole("link", { name: "December 2026" });
  // Not where the page isn't theirs to open.
  rerender(<CalendarWidget view="month" entries={[]} now={NOW} enabled pageOpen={false} />);
  expect(screen.queryAllByRole("link")).toEqual([]);
});

describe("the card's list", () => {
  it("lists the next few, what's beside the calendar among them, and leaves out what's over", () => {
    const entries = [
      timed("a", "Breakfast", "2026-12-22T08:00:00Z", { end: NOW - 3 * HOUR }),
      timed("b", "Dentist", "2026-12-23T15:00:00Z", { where: "High Street" }),
      holiday,
      timed("c", "Dinner", "2026-12-26T18:00:00Z"),
    ];
    render(<AgendaList entries={entries} sources={[own, holidays]} now={NOW} count={2} />);
    const items = screen.getAllByRole("listitem");
    expect(items.map((i) => i.textContent)).toEqual(["Tomorrow3:00 PMDentistHigh Street", "Fri, Dec 25All dayChristmas DayPublic holiday, United States"]);
  });

  // Its try-out: a list of five ended at tomorrow's dentist.
  it("gives episodes and films at most half of it while there's enough else, and says how many it passed over", () => {
    const show = (i: number) => timed(`e${i}`, `Show ${i}`, `2026-12-22T1${i}:00:00Z`, { source: "episodes", detail: `S01E0${i}` });
    const own4 = ["Dentist", "Choir", "Parents' evening", "Skating"].map((t, i) => timed(`a${i}`, t, `2026-12-2${3 + i}T09:00:00Z`));
    const film: CalendarEntry = { id: "m", source: "movies", title: "Aftersun", start: Date.parse("2026-12-24T00:00:00Z"), allDay: true, detail: "Digital release" };
    const shows = [show(5), show(6), show(7), show(8)];
    const titles = () => screen.getAllByRole("listitem").map((li) => li.querySelector("p")?.textContent);
    const { rerender } = render(<AgendaList entries={[...shows, film, ...own4]} sources={[own]} now={NOW} count={5} />);
    expect(titles()).toEqual(["Show 5", "Show 6", "Dentist", "Choir", "Parents' evening"]);
    screen.getByText("And 3 more episodes and films in between.");
    // Where the page is theirs, it leads to the first one's day there (#1476).
    expect(screen.queryByRole("link")).toBeNull();
    rerender(<AgendaList entries={[...shows, film, ...own4]} sources={[own]} now={NOW} count={5} pageOpen />);
    expect(screen.getByRole("link", { name: "And 3 more episodes and films in between." }).getAttribute("href")).toBe("/calendar?day=2026-12-22");
    // With little else they fill it, and nothing's passed over.
    rerender(<AgendaList entries={[...shows, film, own4[0]]} sources={[own]} now={NOW} count={5} />);
    expect(titles()).toEqual(["Show 5", "Show 6", "Show 7", "Show 8", "Dentist"]);
    expect(screen.queryByText(/listed/)).toBeNull();
    // A film's date isn't something on all day.
    rerender(<AgendaList entries={[film]} sources={[own]} now={NOW} count={5} />);
    expect(screen.queryByText("All day")).toBeNull();
  });

  it("says nothing is upcoming when all it was sent is over", () => {
    render(<AgendaList entries={[timed("a", "Breakfast", "2026-12-22T08:00:00Z")]} sources={[own]} now={NOW} count={5} />);
    screen.getByText("No upcoming events.");
  });
});

// #1535: Saturday's was told of only when it was among the next five things.
describe("an announcement on the card's list", () => {
  const five = ["Bins", "Dentist", "Choir", "Skating", "Dinner", "Library"].map((t, i) => timed(`a${i}`, t, `2026-12-2${3 + Math.floor(i / 2)}T1${i}:00:00Z`));
  const notice = (id: string, title: string, start: string) => timed(id, title, start, { source: "notices" });
  const titles = () => screen.getAllByRole("listitem").map((li) => li.querySelector("p")?.textContent);
  const list = (entries: CalendarEntry[], count = 5) => render(<AgendaList entries={entries} sources={[own]} now={NOW} count={count} pageOpen />);

  it("is there when it's in the coming week, with how many come before it", () => {
    list([...five, notice("n", "Router swap", "2026-12-26T09:00:00Z")]);
    expect(titles()).toEqual(["Bins", "Dentist", "Choir", "Skating", "Router swap"]);
    expect(screen.getByRole("link", { name: "And 2 more in between." }).getAttribute("href")).toBe("/calendar?day=2026-12-25");
  });

  it("takes no place on a shorter list, from another, or when it's further off", () => {
    list([...five, notice("n", "Router swap", "2026-12-26T09:00:00Z")], 2);
    expect(titles()).toEqual(["Bins", "Dentist"]);
    cleanup();
    list([...five, notice("n", "Router swap", "2026-12-29T09:00:00Z")]);
    expect(titles()).toEqual(["Bins", "Dentist", "Choir", "Skating", "Dinner"]);
    expect(screen.queryByText(/in between/)).toBeNull();
    cleanup();
    list([...five.slice(0, 4), notice("m", "Guests", "2026-12-25T08:00:00Z"), notice("n", "Router swap", "2026-12-26T09:00:00Z")]);
    expect(titles()).toEqual(["Bins", "Dentist", "Choir", "Skating", "Guests"]);
  });
});

describe("the card's week", () => {
  const days = () => within(screen.getAllByRole("list")[0]).getAllByRole("listitem").filter((li) => li.parentElement?.tagName === "OL");

  it("has a column for each of the seven days from today, four things to a day", () => {
    const busy = Array.from({ length: 6 }, (_, i) => timed(`b${i}`, `Call ${i}`, `2026-12-23T1${i}:00:00Z`));
    render(<CalendarWeek entries={[...busy, holiday]} sources={[own, holidays]} now={NOW} />);
    expect(days().map((d) => d.querySelector("p")?.textContent)).toEqual(["TodayDec 22", "WedDec 23", "ThuDec 24", "FriDec 25", "SatDec 26", "SunDec 27", "MonDec 28"]);
    const [, wednesday, , friday] = days();
    expect(within(wednesday).getAllByRole("listitem")).toHaveLength(4);
    within(wednesday).getByText("+2 more");
    // What takes the day says what it is, in place of a time.
    within(friday).getByText("Public holiday, United States");
  });

  it("doesn't say nothing's coming up on it where one of its own is past what it lists", () => {
    const films = Array.from({ length: 8 }, (_, i): CalendarEntry => ({ id: `m${i}`, source: "movies", title: `Film ${i}`, start: Date.parse(`2027-01-0${i + 1}T00:00:00Z`), allDay: true }));
    const { rerender } = render(<CalendarWeek entries={films} sources={[own]} now={NOW} own="Family" />);
    screen.getByText("Nothing coming up on Family itself.");
    rerender(<CalendarWeek entries={[...films, timed("t", "Swimming", "2027-01-12T09:00:00Z")]} sources={[own]} now={NOW} own="Family" />);
    expect(screen.queryByText("Swimming")).toBeNull();
    expect(screen.queryByText(/Nothing coming up/)).toBeNull();
  });

  it("opens each thing's day on the calendar page, and the day of what it has no room for, where that page is theirs", () => {
    const busy = Array.from({ length: 6 }, (_, i) => timed(`b${i}`, `Call ${i}`, `2026-12-23T1${i}:00:00Z`));
    const { rerender } = render(<CalendarWeek entries={[...busy, holiday]} sources={[own, holidays]} now={NOW} pageOpen />);
    expect(screen.getByRole("link", { name: /Christmas Day/ }).getAttribute("href")).toBe("/calendar?day=2026-12-25");
    expect(screen.getByRole("link", { name: "+2 more on Wednesday, December 23" }).getAttribute("href")).toBe("/calendar?day=2026-12-23");
    // Its heading too, which is all there is to press on a day with nothing
    // on, and no Tab stop on another.
    const [empty, busyDay] = ["Thu Dec 24", "Wed Dec 23"].map((d) => screen.getAllByRole("link").find((l) => l.textContent === d.replace(/ (?=[A-Z])/, ""))!);
    expect([empty.getAttribute("href"), empty.tabIndex]).toEqual(["/calendar?day=2026-12-24", 0]);
    expect([busyDay.getAttribute("href"), busyDay.tabIndex]).toEqual(["/calendar?day=2026-12-23", -1]);
    rerender(<CalendarWeek entries={[...busy, holiday]} sources={[own, holidays]} now={NOW} />);
    expect(screen.queryByRole("link")).toBeNull();
    rerender(<AgendaList entries={[holiday]} sources={[own]} now={NOW} count={5} pageOpen />);
    expect(screen.getByRole("link", { name: /Christmas Day/ }).getAttribute("href")).toBe("/calendar?day=2026-12-25");
  });

  it("lists as many to a day as a card given a height has room for", () => {
    const busy = Array.from({ length: 8 }, (_, i) => timed(`b${i}`, `Call ${i}`, `2026-12-23T1${i}:00:00Z`));
    // Room for six.
    const sized = vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
    const drawn = vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockImplementation(function (this: HTMLElement) {
      return this.querySelectorAll("li li").length * 100;
    });
    const shown = vi.spyOn(HTMLElement.prototype, "getClientRects").mockReturnValue([{}] as unknown as DOMRectList);
    try {
      const card = (sizes: string) => (
        <div className={sizes}>
          <div className="card-scroll">
            <CalendarWeek entries={busy} sources={[own]} now={NOW} />
          </div>
        </div>
      );
      const { unmount } = render(card("widget-sized"));
      screen.getByText("+2 more");
      unmount();
      render(card(""));
      screen.getByText("+4 more");
    } finally {
      for (const spy of [sized, drawn, shown]) spy.mockRestore();
    }
  });

  it("says where something is", () => {
    render(<CalendarWeek entries={[timed("a", "Dentist", "2026-12-23T15:00:00Z", { where: "High Street" }), { ...holiday, detail: undefined, where: "Town hall" }]} sources={[own]} now={NOW} />);
    screen.getByText(/ · High Street$/);
    screen.getByText("Town hall");
  });

  it("lists the next three things after the week, each with its day, and no episodes", () => {
    const entries = [
      timed("a", "Dentist", "2026-12-23T15:00:00Z"),
      timed("e", "Severance", "2026-12-30T02:00:00Z", { source: "episodes", detail: "S01E03 · Episode 3" }),
      timed("b", "Skating", "2027-01-03T15:00:00Z"),
      { id: "m", source: "movies", title: "Aftersun", start: Date.parse("2027-01-04T00:00:00Z"), allDay: true, detail: "Digital release" },
      timed("c", "Term starts", "2027-01-05T08:00:00Z"),
      timed("d", "Car service", "2027-01-06T08:00:00Z"),
    ];
    const { rerender } = render(<CalendarWeek entries={entries} sources={[own]} now={NOW} />);
    const later = screen.getByText("Later").closest("li")!;
    expect(within(later).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["SkatingSun, Jan 3 · 3:00 PM", "AftersunMon, Jan 4 · Digital release", "Term startsTue, Jan 5 · 8:00 AM"]);
    rerender(<CalendarWeek entries={entries.slice(0, 2)} sources={[own]} now={NOW} />);
    expect(screen.queryByText("Later")).toBeNull();
  });

  // Its try-out: a busy Sunday's four places were all Sonarr's and Radarr's.
  it("leaves out episodes and films before the calendar's own on a full day, and gives an episode its number alone", () => {
    const show = (i: number) => timed(`e${i}`, `Show ${i}`, `2026-12-23T0${i}:00:00Z`, { source: "episodes", detail: `S01E0${i} · Episode ${i}` });
    render(<CalendarWeek entries={[show(1), show(2), show(3), show(4), timed("a", "Dentist", "2026-12-23T15:00:00Z"), timed("b", "Choir", "2026-12-23T18:00:00Z")]} sources={[own]} now={NOW} />);
    const [, wednesday] = days();
    expect(within(wednesday).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["Show 11:00 AM · S01E01", "Show 22:00 AM · S01E02", "Dentist3:00 PM", "Choir6:00 PM"]);
    within(wednesday).getByText("+2 more");
  });

  it("shows something lasting several days on each, and an announcement until it's taken down on today", () => {
    render(
      <CalendarWeek
        entries={[
          { id: "a", source: "calendar", title: "Away", start: Date.parse("2026-12-24T00:00:00Z"), end: Date.parse("2026-12-27T00:00:00Z"), allDay: true },
          timed("n", "Slow uploads", "2026-12-01T09:00:00Z", { untilRemoved: true, detail: "Incident" }),
        ]}
        sources={[own]}
        now={NOW}
      />
    );
    expect(days().map((d) => within(d).queryAllByRole("listitem").map((li) => li.querySelector("p")?.textContent))).toEqual([["Slow uploads"], [], ["Away"], ["Away"], ["Away"], [], []]);
  });
});
