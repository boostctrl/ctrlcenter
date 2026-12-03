import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { CalendarEvent } from "@/lib/calendar";

// The month on a phone (#645): dots in the days, and the day pressed lists
// its events under the grid.
vi.mock("./PrefsProvider", () => ({ useLocalePrefs: () => ({ timezone: "UTC" }) }));
const { default: CalendarMonth } = await import("./CalendarMonth");

const NOW = Date.UTC(2026, 11, 3, 12);
const at = (d: number, h: number, m = 0) => Date.UTC(2026, 11, d, h, m);
const EVENTS: CalendarEvent[] = [
  { summary: "Dinner with the Hendersons", start: at(3, 18, 30), end: at(3, 21), allDay: false, location: "Downtown" },
  { summary: "Standup", start: at(3, 9), end: at(3, 9, 15), allDay: false },
  { summary: "Bins out", start: at(5, 0), end: at(6, 0), allDay: true },
];
const dayList = () => screen.getByRole("heading", { level: 3 }).parentElement!;

describe("the month on a phone (#645)", () => {
  it("lists today's events to start, in order, then the day pressed", async () => {
    const user = userEvent.setup();
    render(<CalendarMonth events={EVENTS} now={NOW} />);
    expect(screen.getByRole("heading", { level: 3 }).textContent).toBe("Thursday, December 3");
    expect(screen.getByRole("button", { name: "Thursday, December 3, 2 events" }).getAttribute("aria-pressed")).toBe("true");
    expect([...dayList().querySelectorAll("li")].map((li) => li.textContent)).toEqual([
      "9:00 AMStandup",
      "6:30 PMDinner with the HendersonsDowntown",
    ]);
    await user.click(screen.getByRole("button", { name: "Saturday, December 5, 1 event" }));
    expect(screen.getByRole("heading", { level: 3 }).textContent).toBe("Saturday, December 5");
    expect(dayList().textContent).toContain("Bins out");
    await user.click(screen.getByRole("button", { name: "Monday, December 7" }));
    expect(dayList().textContent).toContain("Nothing on this day.");
  });

  it("starts another month on its first day", async () => {
    const user = userEvent.setup();
    render(<CalendarMonth events={EVENTS} now={NOW} />);
    await user.click(screen.getByRole("button", { name: "Next month" }));
    expect(screen.getByRole("heading", { level: 3 }).textContent).toBe("Friday, January 1");
  });
});
