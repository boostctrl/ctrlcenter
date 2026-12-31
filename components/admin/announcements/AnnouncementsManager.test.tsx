import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { configSchema } from "@/lib/schema";

// The admin's zone; one test moves them to Berlin, away from the site.
const UTC = { timezone: "UTC", browserTimezone: "UTC", siteTimezone: "UTC", zoneTag: "", timeFormat: "12h" };
const locale = vi.hoisted(() => ({ value: {} as Record<string, string> }));
vi.mock("@/components/PrefsProvider", async (original) => ({
  ...(await original<typeof import("@/components/PrefsProvider")>()),
  useLookPrefs: () => ({ surfaceIsLight: false }),
  useLocalePrefs: () => locale.value,
}));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  useRouter: () => ({ push: () => {}, refresh: () => {}, replace: () => {} }),
  usePathname: () => "/admin/announcements",
}));

const { default: AdminShell } = await import("../AdminShell");
const { default: AnnouncementsPage } = await import("../pages/AnnouncementsPage");

// The Announcements page (#589): the banner and the status page's
// announcements as one list, each edited in place and stored by itself.
const HOUR = 3_600_000;
const iso = (ms: number) => new Date(ms).toISOString();

function renderAnnouncements(entries: object[] = [], settings: object = {}, edit?: string, add?: string) {
  if (edit) window.history.replaceState(null, "", `/admin/announcements?edit=${edit}`);
  const config = configSchema.parse({
    apps: [{ id: "nas", name: "NAS", url: "http://nas" }, { id: "wiki", name: "Wiki", url: "http://wiki", monitor: false }],
    settings: { statusAnnouncements: entries, ...settings },
  });
  return render(
    <AdminShell
      initial={{
        apps: config.apps,
        bookmarks: [],
        settings: config.settings,
        widgets: config.widgets,
        boards: config.boards,
        groups: [],
        integrations: [],
        themes: [],
        twoFactorEnabled: false,
      }}
      account={{ id: "admin", name: "Admin" }}
    >
      <AnnouncementsPage edit={edit} add={add} />
    </AdminShell>
  );
}

// The settings patches PUT to /api/settings, oldest first.
let saves: Record<string, unknown>[];
const rows = () => [...document.querySelectorAll<HTMLElement>("[data-row]")].map((r) => r.getAttribute("data-row"));
const editorOf = (name: string) => screen.getByRole("region", { name });

beforeEach(() => {
  locale.value = UTC;
  saves = [];
  window.history.replaceState(null, "", "/admin/announcements");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/settings" && init?.method === "PUT") saves.push(JSON.parse(String(init.body)));
      return Response.json({ ok: true });
    })
  );
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  );
});
afterEach(() => vi.unstubAllGlobals());

// A window whose end is before its start (an overnight window entered on one
// date) or can't be read counts as over when it holds apps, so the editor
// says so rather than leaving the admin to find out from an alert (#391).
describe("Announcements: broken windows (#391)", () => {
  const now = Date.now();
  const overnight = { startsAt: iso(now - HOUR), endsAt: iso(now - 23 * HOUR) };

  it("warns that a maintenance window ending before it starts counts as over", async () => {
    const user = userEvent.setup();
    renderAnnouncements([{ id: "m", title: "NAS", kind: "maintenance", apps: ["nas"], ...overnight }]);
    // Its row already says so.
    const row = document.querySelector<HTMLElement>('[data-row="m"]')!;
    expect(row.textContent).toContain("Check its times");
    expect(row.textContent).toContain("Expired");
    await user.click(screen.getByRole("button", { name: "Edit NAS" }));
    const editor = editorOf("Edit NAS");
    expect(within(editor).getByRole("tab", { name: /^Schedule/ }).textContent).toContain("Check its times");
    await user.click(within(editor).getByRole("tab", { name: /^Schedule/ }));
    within(editor).getByText(/This ends before it starts\..*counts as over, so its apps alert/);
  });

  it("warns that a notice's unreadable end is ignored", async () => {
    const user = userEvent.setup();
    renderAnnouncements([{ id: "n", title: "Heads up", kind: "info", endsAt: "next tuesday" }]);
    await user.click(screen.getByRole("button", { name: "Edit Heads up" }));
    await user.click(screen.getByRole("tab", { name: /^Schedule/ }));
    screen.getByText(/This end time can't be read\..*the end is ignored/);
  });

  it("says nothing about a sound window", async () => {
    const user = userEvent.setup();
    renderAnnouncements([{ id: "ok", title: "Tonight", kind: "maintenance", apps: ["nas"], startsAt: iso(now), endsAt: iso(now + HOUR) }]);
    expect(document.querySelector('[data-row="ok"]')!.textContent).not.toContain("Check its times");
    await user.click(screen.getByRole("button", { name: "Edit Tonight" }));
    await user.click(screen.getByRole("tab", { name: /^Schedule/ }));
    expect(screen.queryByText(/ends before it starts|can't be read/)).toBeNull();
  });
});

// The examples said "10–11pm" to an admin whose clock is 24-hour (#1260).
describe("Announcements: the examples' hours", () => {
  it.each([
    ["12h", "10–11pm"],
    ["24h", "22:00–23:00"],
  ])("are on the admin's own clock: %s", (timeFormat, hours) => {
    locale.value = { ...UTC, timeFormat };
    renderAnnouncements([], {}, "banner");
    expect(screen.getByLabelText("Message").getAttribute("placeholder")).toContain(`** ${hours} —`);
  });
});

// Times in the admin's own zone, chosen in Preferences or this browser's,
// and named where it isn't the site's (#747).
describe("Announcements: the admin's own zone (#747)", () => {
  it("shows and takes its times in the admin's zone, and names it", async () => {
    locale.value = { timezone: "Europe/Berlin", browserTimezone: "America/New_York", siteTimezone: "America/Chicago", zoneTag: "Berlin" };
    const user = userEvent.setup();
    // 8:00–10:00 PM UTC on January 15, 2030: 9:00–11:00 PM in Berlin.
    renderAnnouncements([
      { id: "m", title: "NAS", kind: "maintenance", apps: ["nas"], startsAt: "2030-01-15T20:00:00.000Z", endsAt: "2030-01-15T22:00:00.000Z" },
    ]);
    expect(document.querySelector('[data-row="m"]')!.textContent).toContain("Maintenance · Tue, Jan 15, 9:00 – 11:00 PM Berlin ·");
    await user.click(screen.getByRole("button", { name: "Edit NAS" }));
    const editor = editorOf("Edit NAS");
    await user.click(within(editor).getByRole("tab", { name: /^Schedule/ }));
    const starts = within(editor).getByLabelText("Starts (optional)") as HTMLInputElement;
    expect(starts.value).toBe("2030-01-15T21:00");
    within(editor).getByText(/Times are in Berlin time; visitors see them in their own\./);
    // 10:30 PM in Berlin is 9:30 PM UTC, whatever this browser's zone.
    await user.clear(starts);
    await user.type(starts, "2030-01-15T22:30");
    await waitFor(() =>
      expect(saves.at(-1)).toMatchObject({ statusAnnouncements: [expect.objectContaining({ startsAt: "2030-01-15T21:30:00.000Z" })] })
    );
  });

  it("leaves the zone unnamed in the rows where it's the site's", () => {
    locale.value = { timezone: "America/Chicago", browserTimezone: "America/Chicago", siteTimezone: "America/Chicago", zoneTag: "" };
    renderAnnouncements([{ id: "m", title: "NAS", kind: "info", startsAt: "2030-01-15T20:00:00.000Z" }]);
    expect(document.querySelector('[data-row="m"]')!.textContent).toContain("Notice · Starts Tue, Jan 15, 2:00 PMScheduled");
  });
});

describe("Announcements: one list (#589)", () => {
  it("lists the banner first, then each announcement with its state", () => {
    renderAnnouncements(
      [
        { id: "a", title: "NAS upgrade", body: "10–11pm", kind: "maintenance", apps: ["nas"] },
        { id: "b", body: "Back soon", endsAt: iso(Date.now() - HOUR) },
      ],
      { announcement: { enabled: false, message: "**Hello**", tone: "info", dismissible: true } }
    );
    expect(rows()).toEqual(["banner", "a", "b"]);
    expect(document.querySelector('[data-row="banner"]')!.textContent).toContain("Off · Hello");
    expect(document.querySelector('[data-row="a"]')!.textContent).toContain("Maintenance · 1 app under maintenance · 10–11pm");
    expect(document.querySelector('[data-row="a"]')!.textContent).toContain("Active");
    // One without a title is called by its message.
    expect(screen.getByRole("button", { name: "Edit Back soon" })).toBeTruthy();
    expect(document.querySelector('[data-row="b"]')!.textContent).toContain("Expired");
  });

  it("turns the banner on from its row, storing just the banner", async () => {
    const user = userEvent.setup();
    renderAnnouncements([], { announcement: { enabled: false, message: "Hello", tone: "info", dismissible: true } });
    await user.click(screen.getByRole("switch", { name: "Show the site banner" }));
    await waitFor(() => expect(saves).toHaveLength(1));
    expect(saves[0]).toEqual({ announcement: { enabled: true, message: "Hello", tone: "info", dismissible: true } });
    expect((screen.getByRole("switch", { name: "Show the site banner" }) as HTMLInputElement).checked).toBe(true);
  });

  it("edits the banner in place, saving as it is changed", async () => {
    const user = userEvent.setup();
    renderAnnouncements([], {}, "banner");
    const editor = editorOf("Edit the site banner");
    expect(within(editor).getAllByRole("tab").map((t) => t.textContent)).toEqual(["MessageNothing written yet", "DisplayOff"]);
    // What's typed in it is kept once it's saved, so a load of the page to
    // show another device's change loses nothing (whenFree.ts); not
    // while it's still to save.
    expect(editor.getAttribute("data-text-kept")).toBe("true");
    await user.type(within(editor).getByRole("textbox", { name: /^Message/ }), "Back at nine");
    expect(editor.getAttribute("data-text-kept")).toBe("false");
    await waitFor(() => expect(saves.at(-1)).toMatchObject({ announcement: { message: "Back at nine" } }), { timeout: 2000 });
    await waitFor(() => expect(editor.getAttribute("data-text-kept")).toBe("true"));
    // Only the banner goes out: nothing else was touched.
    expect(Object.keys(saves.at(-1)!)).toEqual(["announcement"]);
    // There is one banner, so nothing to remove.
    expect(within(editor).queryByRole("button", { name: /Remove|Delete/ })).toBeNull();
  });

  it("adds an announcement at the end, once it has something to say", async () => {
    const user = userEvent.setup();
    renderAnnouncements([{ id: "a", title: "First" }]);
    await user.click(screen.getByRole("button", { name: "New announcement" }));
    const editor = editorOf("New announcement");
    // A new one's fields are a draft till it's added: a load would lose them.
    expect(editor.getAttribute("data-text-kept")).toBe("false");
    await user.click(within(editor).getByRole("button", { name: "Add announcement" }));
    within(editor).getByText("It needs a title or a message.");
    expect(saves).toHaveLength(0);
    await user.type(within(editor).getByRole("textbox", { name: "Title" }), "Router swap");
    await user.click(within(editor).getByRole("button", { name: "Maintenance" }));
    await user.click(within(editor).getByRole("button", { name: "NAS" }));
    await user.click(within(editor).getByRole("button", { name: "Add announcement" }));
    await waitFor(() => expect(saves).toHaveLength(1));
    const list = saves[0].statusAnnouncements as { id: string; title: string; kind: string; apps: string[] }[];
    expect(list.map((a) => a.title)).toEqual(["First", "Router swap"]);
    expect(list[1]).toMatchObject({ kind: "maintenance", apps: ["nas"] });
    await waitFor(() => expect(screen.queryByRole("region", { name: "New announcement" })).toBeNull());
    expect(rows()).toEqual(["banner", "a", list[1].id]);
  });

  // #1527: its card says so too.
  it("offers an app that isn't monitored for a maintenance window", () => {
    renderAnnouncements([{ id: "m", title: "Works", kind: "maintenance", apps: ["wiki"] }], {}, "m");
    const chips = within(screen.getByRole("group", { name: "Works: apps under maintenance" }));
    expect(chips.getAllByRole("button").map((b) => [b.textContent, b.getAttribute("aria-pressed")])).toEqual([["NAS", "false"], ["Wiki", "true"]]);
  });

  // Jump to a setting's "Add a maintenance window" (#735).
  it("opens a new maintenance window when the address asks for one", () => {
    window.history.replaceState(null, "", "/admin/announcements?add=maintenance");
    renderAnnouncements([], {}, undefined, "maintenance");
    const editor = editorOf("New announcement");
    expect(within(editor).getByRole("button", { name: "Maintenance" }).getAttribute("aria-pressed")).toBe("true");
    expect(window.location.search).toBe("");
  });

  // Jump to a setting's "Post an incident" (#968).
  it("opens a new incident when the address asks for one", () => {
    window.history.replaceState(null, "", "/admin/announcements?add=incident");
    renderAnnouncements([], {}, undefined, "incident");
    const editor = editorOf("New announcement");
    expect(within(editor).getByRole("button", { name: "Incident" }).getAttribute("aria-pressed")).toBe("true");
  });

  // A window over before it began was added, and held nothing.
  it("won't add one that ends before it starts", async () => {
    const user = userEvent.setup();
    window.history.replaceState(null, "", "/admin/announcements?add=maintenance");
    renderAnnouncements([], {}, undefined, "maintenance");
    const editor = editorOf("New announcement");
    await user.type(within(editor).getByLabelText(/^Title/), "Upgrade");
    await user.click(within(editor).getByRole("tab", { name: /^Schedule/ }));
    fireEvent.change(within(editor).getByLabelText("Starts (optional)"), { target: { value: "2027-01-02T20:00" } });
    fireEvent.change(within(editor).getByLabelText("Ends (optional)"), { target: { value: "2027-01-02T06:00" } });
    await user.click(within(editor).getByRole("button", { name: "Add announcement" }));
    expect(saves).toHaveLength(0);
    expect(editor.textContent).toContain("It ends before it starts.");
  });

  it("removes an announcement from its menu, after asking", async () => {
    const user = userEvent.setup();
    renderAnnouncements([
      { id: "a", title: "First" },
      { id: "b", title: "Second" },
    ]);
    await user.click(screen.getByRole("button", { name: "More for First" }));
    await user.click(screen.getByRole("menuitem", { name: "Remove" }));
    await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(saves).toHaveLength(1));
    expect((saves[0].statusAnnouncements as { id: string }[]).map((a) => a.id)).toEqual(["b"]);
    await waitFor(() => expect(rows()).toEqual(["banner", "b"]));
  });
});
