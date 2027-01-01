import { describe, it, expect } from "vitest";
import {
  activeIncidents,
  announcementState,
  maintenanceAhead,
  maintenanceApps,
  visibleAnnouncements,
  announcementWindowLabel,
  windowProblem,
} from "./status-announcements";
import type { StatusAnnouncement } from "./schema";

// A fixed "now" for the timing tests: Jul 11 2026, 12:00 UTC.
const NOW = Date.UTC(2026, 6, 11, 12, 0);

function entry(overrides: Partial<StatusAnnouncement> = {}): StatusAnnouncement {
  return {
    id: "a",
    title: "",
    body: "",
    kind: "info",
    startsAt: "",
    endsAt: "",
    apps: [],
    ...overrides,
  };
}

describe("announcementState", () => {
  it("is active when both bounds are unset", () => {
    expect(announcementState(entry(), NOW)).toBe("active");
  });

  it("is scheduled when the start is in the future", () => {
    expect(
      announcementState(entry({ startsAt: "2026-07-11T18:00:00.000Z" }), NOW)
    ).toBe("scheduled");
  });

  it("is active once the start has passed and there is no end", () => {
    expect(
      announcementState(entry({ startsAt: "2026-07-11T06:00:00.000Z" }), NOW)
    ).toBe("active");
  });

  it("is active inside a start–end window", () => {
    expect(
      announcementState(
        entry({
          startsAt: "2026-07-11T10:00:00.000Z",
          endsAt: "2026-07-11T14:00:00.000Z",
        }),
        NOW
      )
    ).toBe("active");
  });

  it("is expired once the end has passed", () => {
    expect(
      announcementState(entry({ endsAt: "2026-07-11T06:00:00.000Z" }), NOW)
    ).toBe("expired");
  });

  it("treats the end instant itself as expired (inclusive)", () => {
    expect(
      announcementState(entry({ endsAt: new Date(NOW).toISOString() }), NOW)
    ).toBe("expired");
  });

  it("ignores an end at or before its start (misconfigured window)", () => {
    // A backwards window degrades toward "shown", like unparsable dates: the
    // start is kept, the end is ignored — the entry must neither expire before
    // it ever ran nor render a backwards range.
    const backwards = {
      startsAt: "2026-07-11T20:00:00.000Z",
      endsAt: "2026-07-11T06:00:00.000Z",
    };
    // Before the start it's scheduled (the past end doesn't expire it)…
    expect(announcementState(entry(backwards), NOW)).toBe("scheduled");
    // …and after the start it's active indefinitely.
    expect(
      announcementState(entry(backwards), Date.UTC(2026, 6, 11, 21, 0))
    ).toBe("active");
    // Zero-length window (end === start): same treatment.
    expect(
      announcementState(
        entry({
          startsAt: "2026-07-11T06:00:00.000Z",
          endsAt: "2026-07-11T06:00:00.000Z",
        }),
        NOW
      )
    ).toBe("active");
  });

  it("ignores an unparsable date (treated as unset → active)", () => {
    expect(
      announcementState(entry({ startsAt: "not a date", endsAt: "junk" }), NOW)
    ).toBe("active");
  });

  it("ignores an unparsable end so a good future start still schedules", () => {
    expect(
      announcementState(
        entry({ startsAt: "2026-07-11T18:00:00.000Z", endsAt: "nope" }),
        NOW
      )
    ).toBe("scheduled");
  });
});

describe("visibleAnnouncements", () => {
  it("drops expired entries", () => {
    const list = [
      entry({ id: "gone", endsAt: "2026-07-11T06:00:00.000Z" }),
      entry({ id: "here" }),
    ];
    const visible = visibleAnnouncements(list, NOW);
    expect(visible.map((v) => v.announcement.id)).toEqual(["here"]);
    expect(visible[0].state).toBe("active");
  });

  it("orders active before scheduled", () => {
    const list = [
      entry({ id: "sched", startsAt: "2026-07-11T18:00:00.000Z" }),
      entry({ id: "act" }),
    ];
    expect(
      visibleAnnouncements(list, NOW).map((v) => v.announcement.id)
    ).toEqual(["act", "sched"]);
  });

  it("orders active by soonest end, windowless last", () => {
    const list = [
      entry({ id: "windowless" }),
      entry({ id: "late", endsAt: "2026-07-11T20:00:00.000Z" }),
      entry({ id: "soon", endsAt: "2026-07-11T14:00:00.000Z" }),
    ];
    expect(
      visibleAnnouncements(list, NOW).map((v) => v.announcement.id)
    ).toEqual(["soon", "late", "windowless"]);
  });

  it("orders scheduled by soonest start", () => {
    const list = [
      entry({ id: "later", startsAt: "2026-07-12T10:00:00.000Z" }),
      entry({ id: "sooner", startsAt: "2026-07-11T18:00:00.000Z" }),
    ];
    expect(
      visibleAnnouncements(list, NOW).map((v) => v.announcement.id)
    ).toEqual(["sooner", "later"]);
  });
});

describe("announcementWindowLabel", () => {
  it("formats a scheduled start–end range in the given zone", () => {
    // 13:00–15:00 UTC is 8:00–10:00 AM in America/Chicago (CDT, UTC-5).
    expect(
      announcementWindowLabel(
        {
          startsAt: "2026-07-11T13:00:00.000Z",
          endsAt: "2026-07-11T15:00:00.000Z",
        },
        "scheduled",
        "America/Chicago"
      )
    ).toBe("Sat, Jul 11, 8:00 – 10:00 AM");
  });

  it("expands a scheduled window across a day boundary", () => {
    expect(
      announcementWindowLabel(
        {
          startsAt: "2026-07-11T23:00:00.000Z",
          endsAt: "2026-07-12T01:00:00.000Z",
        },
        "scheduled",
        "UTC"
      )
    ).toBe("Sat, Jul 11, 11:00 PM – Sun, Jul 12, 1:00 AM");
  });

  it("labels a scheduled start with no end", () => {
    expect(
      announcementWindowLabel(
        { startsAt: "2026-07-11T13:00:00.000Z", endsAt: "" },
        "scheduled",
        "America/Chicago"
      )
    ).toBe("Starts Sat, Jul 11, 8:00 AM");
  });

  it("labels an active entry's end as 'Until'", () => {
    expect(
      announcementWindowLabel(
        { startsAt: "", endsAt: "2026-07-11T15:00:00.000Z" },
        "active",
        "America/Chicago"
      )
    ).toBe("Until Sat, Jul 11, 10:00 AM");
  });

  it("returns empty for an active windowless entry", () => {
    expect(
      announcementWindowLabel({ startsAt: "", endsAt: "" }, "active", "UTC")
    ).toBe("");
  });

  // #976: an incident on Status had no time.
  it("says since when, for one that's on with no end", () => {
    expect(announcementWindowLabel({ startsAt: "2026-07-11T13:00:00.000Z", endsAt: "" }, "active", "America/Chicago")).toBe("Since Sat, Jul 11, 8:00 AM");
  });

  it("falls back to UTC when the time zone is invalid", () => {
    expect(
      announcementWindowLabel(
        {
          startsAt: "2026-07-11T13:00:00.000Z",
          endsAt: "2026-07-11T15:00:00.000Z",
        },
        "scheduled",
        "Not/AZone"
      )
    ).toBe("Sat, Jul 11, 1:00 – 3:00 PM");
  });

  it("labels a backwards window as a bare start, not a reversed range", () => {
    // The misconfigured end is ignored (see announcementState), so the label
    // degrades to the start-only form instead of "Jul 20 – Jul 10".
    expect(
      announcementWindowLabel(
        {
          startsAt: "2026-07-20T13:00:00.000Z",
          endsAt: "2026-07-10T13:00:00.000Z",
        },
        "scheduled",
        "UTC"
      )
    ).toBe("Starts Mon, Jul 20, 1:00 PM");
  });
});

// #767: the status page said "All systems operational" above an incident.
describe("activeIncidents", () => {
  it("names the incidents in force, and no other kind or time", () => {
    const list = [
      entry({ id: "1", kind: "incident", title: "Old NAS is offline" }),
      entry({ id: "2", kind: "incident", title: "Was over", endsAt: "2026-07-11T11:00:00Z" }),
      entry({ id: "3", kind: "incident", title: "Not yet", startsAt: "2026-07-11T13:00:00Z" }),
      entry({ id: "4", kind: "maintenance", title: "Patching" }),
      entry({ id: "5", kind: "info", title: "New app" }),
    ];
    expect(activeIncidents(list, NOW)).toEqual(["Old NAS is offline"]);
  });
});

describe("maintenanceApps (#293)", () => {
  const hour = 3_600_000;
  it("collects the apps of active maintenance windows only", () => {
    const list = [
      entry({ id: "1", kind: "maintenance", apps: ["a", "b"] }),
      entry({ id: "2", kind: "incident", apps: ["c"] }),
      entry({
        id: "3",
        kind: "maintenance",
        apps: ["d"],
        startsAt: new Date(NOW + hour).toISOString(),
      }),
      entry({
        id: "4",
        kind: "maintenance",
        apps: ["e"],
        endsAt: new Date(NOW - hour).toISOString(),
      }),
      entry({ id: "5", kind: "maintenance", apps: ["b", "f"] }),
    ];
    expect([...maintenanceApps(list, NOW)].sort()).toEqual(["a", "b", "f"]);
    // And those of one still to come (#1527), but not of one that's over.
    expect([...maintenanceAhead(list, NOW)].sort()).toEqual(["a", "b", "d", "f"]);
  });
});

// A maintenance window that holds apps mutes their alerts, so a broken end
// makes it over rather than endless (#391). A plain notice keeps degrading
// toward "shown".
describe("broken windows (#391)", () => {
  const hour = 3_600_000;
  const at = (ms: number) => new Date(ms).toISOString();
  // Entered as 23:00 → 01:00 on the same date: the end is before the start.
  const overnight = { startsAt: at(NOW - hour), endsAt: at(NOW - 23 * hour) };

  it("names what's wrong with a window", () => {
    expect(windowProblem(entry(overnight))).toBe("end-before-start");
    expect(windowProblem(entry({ startsAt: at(NOW), endsAt: at(NOW) }))).toBe("end-before-start");
    expect(windowProblem(entry({ endsAt: "next tuesday" }))).toBe("unparseable-end");
    expect(windowProblem(entry({ startsAt: at(NOW), endsAt: at(NOW + hour) }))).toBeNull();
    expect(windowProblem(entry({ endsAt: "  " }))).toBeNull();
    expect(windowProblem(entry())).toBeNull();
  });

  it("ends a maintenance window holding apps when its end is broken", () => {
    const backwards = entry({ kind: "maintenance", apps: ["a"], ...overnight });
    const unreadable = entry({ kind: "maintenance", apps: ["b"], endsAt: "soon" });
    expect(announcementState(backwards, NOW)).toBe("expired");
    expect(announcementState(unreadable, NOW)).toBe("expired");
    expect(maintenanceApps([backwards, unreadable], NOW).size).toBe(0);
    expect(visibleAnnouncements([backwards, unreadable], NOW)).toEqual([]);
  });

  it("keeps a notice, or a maintenance window without apps, showing", () => {
    expect(announcementState(entry({ kind: "incident", ...overnight }), NOW)).toBe("active");
    expect(announcementState(entry({ kind: "maintenance", ...overnight }), NOW)).toBe("active");
    expect(announcementState(entry({ kind: "info", endsAt: "soon" }), NOW)).toBe("active");
  });

  it("still holds apps through a window with no end at all", () => {
    expect(maintenanceApps([entry({ kind: "maintenance", apps: ["a"] })], NOW)).toEqual(new Set(["a"]));
  });
});
