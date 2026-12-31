import { describe, it, expect } from "vitest";
import { announcementSchema, statusAnnouncementSchema } from "@/lib/schema";
import {
  announcementLine,
  announcementName,
  bannerLine,
  blankAnnouncement,
  excerpt,
  kindLine,
  incidentAbout,
  newAnnouncementProblem,
  scheduleLine,
} from "./announcementView";

// The Announcements page's one list (#589).
const banner = (over: Record<string, unknown> = {}) => announcementSchema.parse({ enabled: true, message: "", tone: "info", dismissible: true, ...over });
const note = (over: Record<string, unknown> = {}) => statusAnnouncementSchema.parse({ id: "a", ...over });

describe("excerpt", () => {
  it("drops the markdown marks and collapses the space", () => {
    expect(excerpt("**Maintenance  tonight**\n10–11pm — [status](https://s.test)")).toBe("Maintenance tonight 10–11pm — status");
  });

  it("cuts a long message at a word", () => {
    const cut = excerpt("Upgrading the storage pool this evening, some services may blip for a few minutes while it runs", 40);
    expect(cut).toBe("Upgrading the storage pool this…");
  });
});

describe("the banner's row", () => {
  it("shows its message, and says when it is off or empty", () => {
    expect(bannerLine(banner({ message: "Back at **nine**" }))).toBe("Back at nine");
    expect(bannerLine(banner({ message: "Back at nine", enabled: false }))).toBe("Off · Back at nine");
    expect(bannerLine(banner())).toBe("No message yet");
  });
});

describe("an announcement's row", () => {
  it("is called by its title, else the start of its message", () => {
    expect(announcementName(note({ title: " NAS upgrade " }))).toBe("NAS upgrade");
    expect(announcementName(note({ body: "Upgrading the NAS tonight" }))).toBe("Upgrading the NAS tonight");
    expect(announcementName(note())).toBe("Untitled announcement");
  });

  it("says what kind it is, what it covers and what it says", () => {
    expect(announcementLine(note({ title: "NAS upgrade", body: "10–11pm", kind: "maintenance", apps: ["nas", "plex"] }))).toBe(
      "Maintenance · 2 apps under maintenance · 10–11pm"
    );
    // The message is already its name.
    expect(announcementLine(note({ body: "Upgrading the NAS tonight" }))).toBe("Notice");
    expect(announcementLine(note({ title: "Outage", kind: "incident" }))).toBe("Incident");
  });

  // #1397: one with no apps chosen looked like any other, and held nothing.
  it("says when a maintenance window holds no alerts, until it's over", () => {
    const window = note({ title: "NAS upgrade", kind: "maintenance", startsAt: "2020-01-01T22:00:00.000Z", endsAt: "2020-01-01T23:00:00.000Z" });
    expect(announcementLine(note({ title: "NAS upgrade", kind: "maintenance" }))).toBe("Maintenance · No apps chosen, so no alerts are held");
    expect(announcementLine(window, { state: "expired", timeZone: "UTC" })).toBe("Maintenance");
    expect(kindLine(window)).toBe("Maintenance · no apps");
    expect(kindLine({ ...window, apps: ["nas"] })).toBe("Maintenance · 1 app");
    expect(kindLine(note({ kind: "incident" }))).toBe("Incident");
  });

  // #728: a scheduled one's row didn't say when it runs.
  it("says when it runs, in the form's zone", () => {
    const window = note({ title: "NAS upgrade", kind: "maintenance", startsAt: "2030-01-01T22:00:00.000Z", endsAt: "2030-01-01T23:00:00.000Z" });
    expect(announcementLine(window, { state: "scheduled", timeZone: "UTC" })).toMatch(/^Maintenance · Tue, Jan 1, 10:00\s?–\s?11:00\s?PM · No apps chosen, so no alerts are held$/);
    expect(announcementLine(note({ startsAt: "2030-01-01T22:00:00.000Z", title: "T" }), { state: "scheduled", timeZone: "UTC" })).toMatch(
      /^Notice · Starts /
    );
    expect(announcementLine(note({ endsAt: "2030-01-01T23:00:00.000Z", title: "T" }), { state: "active", timeZone: "UTC" })).toMatch(/^Notice · Until /);
    // Over, or with times that can't be read: nothing to say about when.
    expect(announcementLine(note({ endsAt: "2020-01-01T00:00:00.000Z", title: "T" }), { state: "expired", timeZone: "UTC" })).toBe("Notice");
    expect(announcementLine(note({ endsAt: "next tuesday", title: "T" }), { state: "active", timeZone: "UTC" })).toBe("Notice");
  });

  it("says when it shows", () => {
    expect(scheduleLine(note(), "active")).toBe("Shown until you remove it");
    expect(scheduleLine(note({ startsAt: "2030-01-01T00:00:00.000Z" }), "scheduled")).toBe("Scheduled");
    expect(scheduleLine(note({ endsAt: "2030-01-01T00:00:00.000Z" }), "active")).toBe("Showing, with an end");
    expect(scheduleLine(note({ startsAt: "2020-01-01T00:00:00.000Z" }), "active")).toBe("Showing, with no end");
    expect(scheduleLine(note({ endsAt: "2020-01-01T00:00:00.000Z" }), "expired")).toBe("Over");
    expect(scheduleLine(note({ endsAt: "next tuesday" }), "active")).toBe("Check its times");
  });
});

describe("a new announcement", () => {
  it("starts as an empty notice, and needs something to say", () => {
    const fresh = blankAnnouncement("n1");
    expect(fresh).toEqual({ id: "n1", title: "", body: "", kind: "info", startsAt: "", endsAt: "", apps: [] });
    expect(newAnnouncementProblem(fresh)).toBe("It needs a title or a message.");
    expect(newAnnouncementProblem({ ...fresh, body: "Back soon" })).toBeNull();
    // A slip in its times would have it over before it began.
    const times = { startsAt: "2027-01-02T20:00:00Z", endsAt: "2027-01-02T06:00:00Z" };
    expect(newAnnouncementProblem({ ...fresh, title: "Upgrade", ...times })).toMatch(/^It ends before it starts\./);
    expect(newAnnouncementProblem({ ...fresh, title: "Upgrade", ...times, endsAt: "2027-01-03T06:00:00Z" })).toBeNull();
  });

  it("starts an incident with the app that's down, and since when", () => {
    const now = Date.parse("2026-12-31T12:00:00Z");
    expect(incidentAbout("Old NAS", now - 90_500, now)).toEqual({ title: "Old NAS is down", startsAt: "2026-12-31T11:58:00.000Z" });
    // An address anyone can type: no time, one to come, or an app that isn't there.
    expect(incidentAbout("Old NAS", NaN, now)?.startsAt).toBe("");
    expect(incidentAbout("Old NAS", now + 3_600_000, now)?.startsAt).toBe("");
    expect(incidentAbout(undefined, now, now)).toBeNull();
  });
});
