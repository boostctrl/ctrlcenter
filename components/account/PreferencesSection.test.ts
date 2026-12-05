import { describe, it, expect } from "vitest";
import { zoneHint } from "./PreferencesSection";

// What a time zone left unchosen falls back to (#727): the browser's on its
// own screen, the site's for anything sent.
describe("zoneHint", () => {
  const what = "For the clocks, the greeting and the calendar.";
  it("says only what it's for once one is chosen", () => {
    expect(zoneHint({ chosen: "Asia/Tokyo", browser: "Europe/Paris", site: "UTC", signedIn: true })).toBe(what);
  });
  it("names the browser's and, signed in, the site's for what's sent", () => {
    expect(zoneHint({ chosen: "", browser: "America/New_York", site: "America/Chicago", signedIn: true })).toBe(
      `${what} None chosen, so this browser's, America/New_York, is used here, and the site's, America/Chicago, for anything sent to you.`
    );
    expect(zoneHint({ chosen: "", browser: "America/New_York", site: "America/Chicago", signedIn: false })).toBe(
      `${what} None chosen, so this browser's, America/New_York, is used.`
    );
  });
  it("names the site's when the browser's is the same, or unknown", () => {
    expect(zoneHint({ chosen: "", browser: "UTC", site: "UTC", signedIn: true })).toBe(`${what} None chosen, so the site's, UTC, is used.`);
    expect(zoneHint({ chosen: "", browser: "", site: "UTC", signedIn: false })).toBe(`${what} None chosen, so the site's, UTC, is used.`);
  });
});
