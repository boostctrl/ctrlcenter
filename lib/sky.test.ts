import { describe, expect, it } from "vitest";
import { settingsSchema } from "./schema/settings";
import { widgetInstanceSchema } from "./schema";
import { holidaysAhead, nextMoonWords, skyShown, skyTitle, skyWhere } from "./sky";
import { isOtherClock, placeZoneOf, readSky } from "./sky-load";

const settings = (over: object = {}) => settingsSchema.parse({ timezone: "UTC", calendarPage: { holidays: "us" }, ...over });
// 2:30 PM in Washington, the default place.
const NOW = Date.parse("2026-12-22T19:30:00Z");
const NY = "America/New_York";

describe("readSky", () => {
  it("has the days around today, the moons to come and the holidays ahead", () => {
    const sky = readSky(settings(), NOW, NY);
    expect(sky).toMatchObject({ place: "Washington", placeZone: NY, southern: false });
    expect(Object.keys(sky.sun)).toEqual(["2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24"]);
    const [rise, set] = sky.sun["2026-12-22"] as [number, number];
    // 7:23 AM and 4:50 PM there, to a couple of minutes.
    expect(Math.abs(rise - Date.parse("2026-12-22T12:23:00Z"))).toBeLessThan(3 * 60_000);
    expect(Math.abs(set - Date.parse("2026-12-22T21:50:00Z"))).toBeLessThan(3 * 60_000);
    expect(sky.moon["2026-12-22"]).toEqual([3, expect.any(Number)]);
    expect(sky.moons.map((m) => m.name)).toEqual(["Full moon", "New moon", "Full moon", "New moon"]);
    expect(sky.moons.map((m) => new Date(m.at).toISOString().slice(0, 10))).toEqual(["2026-12-24", "2027-01-07", "2027-01-22", "2027-02-06"]);
    expect(sky.holidays.slice(0, 3)).toEqual([
      { date: "2026-12-25", name: "Christmas Day" },
      { date: "2027-01-01", name: "New Year's Day" },
      { date: "2027-01-18", name: "Martin Luther King Jr. Day" },
    ]);
    // Nothing of where exactly the site is.
    expect(JSON.stringify(sky)).not.toMatch(/latitude|longitude|38\.|77\./);
  });

  it("goes by the site's clock without the place's, and has no holidays without a country", () => {
    expect(placeZoneOf("Europe/Paris", "Nowhere/Land")).toBe("Europe/Paris");
    expect(placeZoneOf("not a zone", null)).toBe("UTC");
    const sky = readSky(settings({ calendarPage: { holidays: "" } }), NOW);
    expect(sky.placeZone).toBe("UTC");
    expect(sky.holidays).toEqual([]);
    expect(skyShown(sky, ["holidays", "sun"])).toEqual(["sun"]);
  });

  // #1261: Sydney's sunrise was 12:42 PM on a site set to Chicago.
  it("knows a clock that can't be the place's, unless the forecast says it is", () => {
    const at = (zone: string, longitude: number) => isOtherClock(zone, longitude, 2026);
    expect(at("America/Chicago", 151.2)).toBe(true);
    expect(at("UTC", -77)).toBe(true);
    // Across the date line, a day apart by the clock and none by the sun.
    expect(at("Pacific/Auckland", -176.5)).toBe(false);
    // Its own, daylight saving or a wide zone and all.
    for (const [zone, longitude] of [["America/Chicago", -87.6], ["Europe/Madrid", -3.7], ["Australia/Sydney", 151.2], ["Asia/Kolkata", 72.9], ["Atlantic/Reykjavik", -21.9]] as const) expect(at(zone, longitude), zone).toBe(false);
    const sydney = settings({ timezone: "America/Chicago", weather: { latitude: -33.87, longitude: 151.21, place: "Sydney, New South Wales, AU" } });
    expect(readSky(sydney, NOW)).toMatchObject({ placeZone: "America/Chicago", otherClock: true });
    expect(readSky(sydney, NOW, "Australia/Sydney").otherClock).toBe(false);
    expect(readSky(sydney, NOW, "America/Chicago").otherClock).toBe(false);
  });

  it("says where the sun doesn't rise", () => {
    const tromso = readSky(settings({ weather: { latitude: 69.65, longitude: 18.96, place: "Tromsø" } }), NOW);
    expect(tromso.sun["2026-12-22"]).toBe("down");
  });
});

describe("what a card says", () => {
  const moons = readSky(settings(), NOW, NY).moons;
  it("names the next full or new moon, past the one today is named for", () => {
    expect(nextMoonWords(moons, "2026-12-21", NY)).toBe("Full moon on Wed, Dec 23");
    expect(nextMoonWords(moons, "2026-12-22", "UTC")).toBe("Full moon on Thu, Dec 24");
    expect(nextMoonWords(moons, "2026-12-23", "UTC")).toBe("Full moon tomorrow");
    expect(nextMoonWords(moons, "2026-12-24", "UTC")).toBe("New moon on Thu, Jan 7");
    expect(nextMoonWords([], "2026-12-24", "UTC")).toBe("");
  });

  it("lists three holidays from today on", () => {
    const holidays = readSky(settings(), NOW, NY).holidays;
    expect(holidaysAhead(holidays, "2026-12-25").map((h) => [h.name, h.days])).toEqual([
      ["Christmas Day", 0],
      ["New Year's Day", 7],
      ["Martin Luther King Jr. Day", 24],
    ]);
    expect(holidaysAhead(holidays, "2026-12-26")[0].days).toBe(6);
  });

  it("lists one with a day off in its place once, with both dates", () => {
    const uk = readSky(settings({ calendarPage: { holidays: "uk" } }), NOW, "Europe/London").holidays;
    expect(holidaysAhead(uk, "2026-12-22").map((h) => `${h.name}: ${h.when}`)).toEqual(["Christmas Day: Fri, Dec 25", "Boxing Day: Sat, Dec 26 and Mon, Dec 28", "New Year's Day: Fri, Jan 1"]);
    // Past the day itself, the one in its place stands alone.
    expect(holidaysAhead(uk, "2026-12-27")[0]).toMatchObject({ name: "Boxing Day (substitute day)", when: "Mon, Dec 28", days: 1 });
  });

  // The US takes a Saturday's day off the Friday before.
  it("lists one whose day off comes first once too, by its own name", () => {
    const us = readSky(settings(), Date.parse("2026-06-25T12:00:00Z"), NY).holidays;
    expect(holidaysAhead(us, "2026-06-25").map((h) => `${h.name}: ${h.when}`)).toEqual([
      "Independence Day: Fri, Jul 3 and Sat, Jul 4",
      "Labor Day: Mon, Sep 7",
      "Columbus Day: Mon, Oct 12",
    ]);
    expect(holidaysAhead(us, "2026-07-04")[0]).toMatchObject({ name: "Independence Day", when: "Sat, Jul 4", days: 0 });
  });

  it("says whose sun it is, and by whose clock where that isn't the reader's", () => {
    const chicago = { place: "Chicago", placeZone: "America/Chicago" };
    expect(skyWhere(chicago, "America/Chicago")).toBe("Chicago");
    expect(skyWhere(chicago, "Asia/Tokyo")).toBe("Chicago time");
    expect(skyWhere({ ...chicago, place: "Evanston" }, "Asia/Tokyo")).toBe("Evanston, Chicago time");
    expect(skyWhere({ place: "Tromsø", placeZone: "Europe/Oslo" }, "Asia/Tokyo", false)).toBe("Tromsø");
    // Whose clock it is, even on the reader's own, where it's not the place's.
    expect(skyWhere({ place: "Sydney", placeZone: "America/Chicago", otherClock: true }, "America/Chicago")).toBe("Sydney, Chicago time");
  });

  it("is headed by what's on it", () => {
    expect(skyTitle(["sun", "moon", "holidays"])).toBe("Sun, moon & holidays");
    expect(skyTitle(["moon", "sun"])).toBe("Sun & moon");
    expect(skyTitle(["holidays"])).toBe("Holidays");
    expect(skyTitle(["moon"])).toBe("Moon");
    expect(skyTitle([])).toBe("Sun, moon & holidays");
  });

  it("has everything unless it's set to less, and drops what it doesn't know", () => {
    expect(widgetInstanceSchema.parse({ id: "a", type: "sky" })).toEqual({ id: "a", type: "sky", title: "", parts: ["sun", "moon", "holidays"] });
    expect(widgetInstanceSchema.parse({ id: "a", type: "sky", parts: ["moon", "tides"] })).toMatchObject({ parts: ["moon"] });
    expect(widgetInstanceSchema.parse({ id: "a", type: "sky", parts: [] })).toMatchObject({ parts: [] });
  });
});
