// A board's card for the sky and the days (#1229): sunrise, sunset and the
// day's length, the moon, and the next public holidays. What the calendar
// page's header has, for a board with no calendar on it. Worked out on the
// server (lib/sky-load.ts), which the page is sent only the answers of: not
// the site's coordinates, nor the holidays' rules. Pure, for the card, a
// kiosk's ambient view and tests.
import { daysApart, formatDay, relativeDay, sunClock, type DayMoon, type DaySun } from "./calendar-page";
import { dayKeyAt } from "./calendar";
import type { Holiday } from "./holidays";
import type { SkyPart } from "./schema";

export type SkyData = {
  // The site's place by its short name ("Chicago"), and its clock.
  place: string;
  placeZone: string;
  // That the clock is the site's, and can't be the place's own (#1261).
  otherClock?: boolean;
  southern: boolean;
  // On each date from the day before the server's to a few after: a reader's
  // day can be either side of it.
  sun: Record<string, DaySun>;
  moon: Record<string, DayMoon>;
  // The next full and new moons, two of each, in order.
  moons: NextMoon[];
  // The public holidays from the day before on, a few more than a card
  // lists. None without a country.
  holidays: Holiday[];
};
export type NextMoon = { name: "Full moon" | "New moon"; at: number };

// How many holidays a card lists, and how many one made taller has room for
// (#1261).
export const SKY_HOLIDAYS = 3;
export const SKY_HOLIDAYS_MOST = 6;

const PARTS = ["sun", "moon", "holidays"] as const satisfies readonly SkyPart[];
const NAMES: Record<SkyPart, string> = { sun: "Sun", moon: "moon", holidays: "holidays" };

// What a card goes by without a title of its own: what's on it.
export function skyTitle(parts: readonly SkyPart[]): string {
  const names = PARTS.filter((p) => parts.length === 0 || parts.includes(p)).map((p) => NAMES[p]);
  const said = names.length === 3 ? `${names[0]}, ${names[1]} & ${names[2]}` : names.join(" & ");
  return said.charAt(0).toUpperCase() + said.slice(1);
}

// The parts a card has something for: no holidays without a country.
export const skyShown = (sky: SkyData, parts: readonly SkyPart[]): SkyPart[] => PARTS.filter((p) => parts.includes(p) && (p !== "holidays" || sky.holidays.length > 0));

// The full or new moon to come, whichever is first, and its day: "tomorrow",
// "on Thu, Dec 24". One that falls today is the phase the day
// already goes by, so it's the one after.
export function nextMoonWords(moons: readonly NextMoon[], today: string, zone: string): string {
  const next = moons.map((m) => ({ ...m, day: dayKeyAt(m.at, zone) })).find((m) => m.day > today);
  if (!next) return "";
  return `${next.name} ${relativeDay(next.day, today) === "Tomorrow" ? "tomorrow" : `on ${formatDay(next.day, { weekday: "short", month: "short", day: "numeric" })}`}`;
}

// A holiday as a card lists it: how many days off it is, and its date.
export type HolidayAhead = { name: string; date: string; days: number; when: string };

// The holidays from today on. One with a day off in its place ("Boxing Day"
// on a Saturday, then "Boxing Day (substitute day)") is one of the three,
// with both dates. In the US that day can be the first of the two:
// "Independence Day (observed)" on Friday, July 3.
export function holidaysAhead(holidays: readonly Holiday[], today: string, most = SKY_HOLIDAYS): HolidayAhead[] {
  const short = (date: string) => formatDay(date, { weekday: "short", month: "short", day: "numeric" });
  const ahead: HolidayAhead[] = [];
  for (const h of holidays.filter((h) => h.date >= today)) {
    // Within the week: next year's has a day off in its place too.
    const itself = ahead.find((a) => (h.name.startsWith(`${a.name} (`) && daysApart(a.date, h.date) <= 7) || (a.name.startsWith(`${h.name} (`) && daysApart(a.date, h.date) <= 3));
    if (itself) {
      itself.when += ` and ${short(h.date)}`;
      if (h.name.length < itself.name.length) itself.name = h.name;
    }
    else ahead.push({ ...h, days: daysApart(today, h.date), when: short(h.date) });
  }
  return ahead.slice(0, most);
}

// Whose sun it is, for beside its times: the place, and its clock where
// that isn't the reader's, or not the place's own ("Chicago time"). `times` is
// false where the sun doesn't rise or set, with no time to say it of.
export function skyWhere(sky: Pick<SkyData, "place" | "placeZone" | "otherClock">, timezone: string, times = true): string {
  const zone = times ? sunClock(sky, timezone) : "";
  return [sky.place === zone ? "" : sky.place, zone && `${zone} time`].filter(Boolean).join(", ");
}
