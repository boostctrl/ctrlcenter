import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { configSchema, type AlertChannel } from "@/lib/schema";

vi.mock("@/components/PrefsProvider", async (original) => ({
  ...(await original<typeof import("@/components/PrefsProvider")>()),
  useLookPrefs: () => ({ surfaceIsLight: false }),
  useLocalePrefs: () => ({ timezone: "UTC", zoneTag: "" }),
}));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  useRouter: () => ({ push: () => {}, refresh: () => {}, replace: () => {} }),
  usePathname: () => "/admin/alerts",
}));

const { default: AdminShell } = await import("../AdminShell");
const { default: AlertsPage } = await import("../pages/AlertsPage");

// The Alerts page (#589): the channels as a list, each edited in place and
// stored with a save of its own.
function mount(channels: object[], edit?: string) {
  if (edit) window.history.replaceState(null, "", `/admin/alerts?edit=${edit}`);
  const config = configSchema.parse({
    apps: [{ id: "plex", name: "Plex", url: "http://plex" }],
    settings: { alerts: { enabled: true, channels } },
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
      <AlertsPage edit={edit} />
    </AdminShell>
  );
}

const CHANNELS = [
  { id: "chat", type: "webhook", name: "Chat", url: "https://hook.test" },
  { id: "hook-a", type: "webhook", url: "https://a.test", onSecurity: false, onWebhooks: false, onWarning: false },
  { id: "hook-b", type: "webhook", url: "" },
];

// The settings patches PUT to /api/settings, oldest first.
let saves: { alerts?: { channels: AlertChannel[]; confirmations?: number } }[];
let respond: () => Response;
// What /api/alerts/deliveries answers (#567).
let deliveries: unknown;
const rows = () => [...document.querySelectorAll<HTMLElement>("[data-row]")].map((r) => r.getAttribute("data-row"));
const lastChannels = () => saves.at(-1)!.alerts!.channels;
const editorOf = (name: string) => screen.getByRole("region", { name });

beforeEach(() => {
  saves = [];
  respond = () => Response.json({ ok: true });
  deliveries = { channels: {} };
  window.history.replaceState(null, "", "/admin/alerts");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/settings" && init?.method === "PUT") {
        saves.push(JSON.parse(String(init.body)));
        return respond();
      }
      if (url === "/api/alerts/deliveries") return Response.json(deliveries);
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

describe("Alerts: the channel list (#589)", () => {
  it("lists each channel by name, told from its namesakes, with what it hears or needs", () => {
    mount(CHANNELS);
    expect(rows()).toEqual(["chat", "hook-a", "hook-b"]);
    expect(screen.getByRole("button", { name: "Edit Chat" })).toBeTruthy();
    // Two unnamed webhooks are told apart by their place (#434, #442).
    expect(screen.getByRole("button", { name: "Edit Webhook" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Edit Webhook 2" })).toBeTruthy();
    expect(screen.getByRole("switch", { name: "Webhook 2 enabled" })).toBeTruthy();
    expect(document.querySelector('[data-row="chat"]')!.textContent).toContain("Webhook · Every kind of event, about everything");
    expect(document.querySelector('[data-row="hook-a"]')!.textContent).toContain("Down and recovered, about everything");
    expect(document.querySelector('[data-row="hook-b"]')!.textContent).toContain("Needs a webhook URL");
  });

  it("says what to add when there are none", () => {
    mount([]);
    screen.getByText("No channels yet");
    screen.getByText(/^Add one to start sending/);
    // With its button (#1427), which is the page's only one then.
    expect(screen.getAllByRole("button", { name: "New channel" })).toHaveLength(1);
  });

  it("switches a channel off from its row, storing the channels at once", async () => {
    const user = userEvent.setup();
    mount(CHANNELS);
    await user.click(screen.getByRole("switch", { name: "Chat enabled" }));
    await waitFor(() => expect(saves).toHaveLength(1));
    expect(lastChannels().map((c) => [c.id, c.enabled])).toEqual([
      ["chat", false],
      ["hook-a", true],
      ["hook-b", true],
    ]);
    expect(document.querySelector('[data-row="chat"]')!.textContent).toContain("Off · every kind of event");
  });

  it("moves a channel from its menu, to the top and to the end", async () => {
    const user = userEvent.setup();
    mount(CHANNELS);
    await user.click(screen.getByRole("button", { name: "More for Webhook 2" }));
    await user.click(screen.getByRole("menuitem", { name: "Move to top" }));
    await waitFor(() => expect(rows()).toEqual(["hook-b", "chat", "hook-a"]));
    expect(lastChannels().map((c) => c.id)).toEqual(["hook-b", "chat", "hook-a"]);
    // Named by its place, it is the first unnamed webhook now.
    await user.click(screen.getByRole("button", { name: "More for Webhook" }));
    await user.click(screen.getByRole("menuitem", { name: "Move to end" }));
    await waitFor(() => expect(rows()).toEqual(["chat", "hook-a", "hook-b"]));
  });

  it("removes a channel after asking, and says so", async () => {
    const user = userEvent.setup();
    mount(CHANNELS);
    await user.click(screen.getByRole("button", { name: "More for Chat" }));
    await user.click(screen.getByRole("menuitem", { name: "Remove channel" }));
    const dialog = screen.getByRole("alertdialog");
    expect(dialog.textContent).toContain("Remove the Chat channel?");
    await user.click(within(dialog).getByRole("button", { name: "Remove channel" }));
    await waitFor(() => expect(rows()).toEqual(["hook-a", "hook-b"]));
    expect(lastChannels().map((c) => c.id)).toEqual(["hook-a", "hook-b"]);
  });
});

describe("Alerts: a channel's editor (#589)", () => {
  it("opens where its row was, with its sections", async () => {
    const user = userEvent.setup();
    mount(CHANNELS);
    await user.click(screen.getByRole("button", { name: "Edit Webhook" }));
    const editor = editorOf("Edit Webhook");
    expect(rows()).toEqual(["chat", "hook-b"]);
    await waitFor(() =>
      expect(within(editor).getAllByRole("tab").map((t) => t.textContent)).toEqual([
        "Where it goesWebhook",
        "What it hearsDown and recovered, about everything",
        // When it stays quiet (#541).
        "Quiet hoursOff",
        // What it was sent, once the server has said (#567).
        "Recent deliveriesNothing sent yet",
      ])
    );
    expect(window.location.search).toBe("?edit=hook-a");
    expect(within(editor).getByRole("button", { name: "Send test from Webhook" })).toBeTruthy();
  });

  it("stores the channel as it is changed, and nothing else of the settings", async () => {
    const user = userEvent.setup();
    mount(CHANNELS, "chat");
    const editor = editorOf("Edit Chat");
    const name = within(editor).getByRole("textbox", { name: "Name" });
    await user.clear(name);
    await user.type(name, "Family chat");
    await waitFor(() => expect(lastChannels()[0]).toMatchObject({ id: "chat", name: "Family chat" }), { timeout: 2000 });
    expect(Object.keys(saves.at(-1)!)).toEqual(["alerts"]);
    expect(lastChannels().map((c) => c.id)).toEqual(["chat", "hook-a", "hook-b"]);
    // The test goes through what is stored, so it waited the save out.
    await waitFor(() => expect((within(editorOf("Edit Family chat")).getByRole("button", { name: "Send test from Family chat" }) as HTMLButtonElement).disabled).toBe(false));
  });

  it("narrows what a channel hears from its second section", async () => {
    const user = userEvent.setup();
    mount(CHANNELS, "chat");
    const editor = editorOf("Edit Chat");
    await user.click(within(editor).getByRole("tab", { name: /^What it hears/ }));
    await user.click(within(within(editor).getByRole("group", { name: "Chat: events" })).getByRole("button", { name: "Security" }));
    await user.click(within(editor).getByRole("button", { name: "Only some" }));
    await waitFor(() => expect(lastChannels()[0]).toMatchObject({ onSecurity: false, apps: ["plex"] }), { timeout: 2000 });
    expect(within(editor).getByRole("tab", { name: /^What it hears/ }).textContent).toContain("about 1 chosen");
  });

  it("keeps the editor open, and says why, when the save fails", async () => {
    const user = userEvent.setup();
    respond = () => Response.json({ error: "Nope" }, { status: 400 });
    mount(CHANNELS, "chat");
    const editor = editorOf("Edit Chat");
    await user.type(within(editor).getByRole("textbox", { name: "Name" }), "!");
    await within(editor).findByText("Couldn't save: Nope", undefined, { timeout: 2000 });
    // The list still shows what is stored.
    await user.keyboard("{Escape}");
    await user.click(await screen.findByRole("button", { name: "Discard changes" }));
    expect(screen.getByRole("button", { name: "Edit Chat" })).toBeTruthy();
  });

  it("adds a new channel at the end, once it has its address", async () => {
    const user = userEvent.setup();
    mount(CHANNELS);
    await user.click(screen.getByRole("button", { name: "New channel" }));
    const editor = editorOf("New channel");
    // Nothing to test before it exists.
    expect(within(editor).queryByRole("button", { name: /^Send test/ })).toBeNull();
    await user.click(within(editor).getByRole("button", { name: "Add channel" }));
    within(editor).getByText("It needs a webhook URL.");
    expect(saves).toHaveLength(0);
    await user.type(within(editor).getByRole("textbox", { name: "Webhook URL" }), "https://new.test");
    await user.click(within(editor).getByRole("button", { name: "Add channel" }));
    await waitFor(() => expect(saves).toHaveLength(1));
    expect(lastChannels().map((c) => c.url)).toEqual(["https://hook.test", "https://a.test", "", "https://new.test"]);
    await waitFor(() => expect(screen.queryByRole("region", { name: "New channel" })).toBeNull());
    expect(rows().slice(0, 3)).toEqual(["chat", "hook-a", "hook-b"]);
    expect(rows()).toHaveLength(4);
    // Said by the name the list gives it, the third with none of its own.
    expect(screen.getByText("Webhook 3 added")).toBeTruthy();
  });
});

describe("Alerts: the page's own settings (#589)", () => {
  it("says confirmations count whole checks, with retries inside them (#966)", () => {
    mount(CHANNELS);
    expect(screen.getByText(/whole checks in a row.*its Retries are extra tries within each check\./)).toBeTruthy();
  });

  it("saves the card's settings with the page's autosave, which Save now sends at once", async () => {
    const user = userEvent.setup();
    mount(CHANNELS);
    const saveNow = within(screen.getByRole("main")).getByRole("button", { name: "Save now" });
    expect((saveNow as HTMLButtonElement).disabled).toBe(true);
    const field = screen.getByRole("spinbutton", { name: /^Confirmations before down/ });
    await user.clear(field);
    await user.type(field, "4");
    expect((saveNow as HTMLButtonElement).disabled).toBe(false);
    await user.click(saveNow);
    // At once: well inside the pause the autosave would have waited out.
    await waitFor(() => expect(saves.at(-1)?.alerts?.confirmations).toBe(4), { timeout: 300 });
    await waitFor(() => expect((saveNow as HTMLButtonElement).disabled).toBe(true));
  });
});

// #875: after Send test, Recent deliveries kept "Trying again since…" until
// a reload, and the focus fell to the page.
describe("Alerts: a channel's Send test", () => {
  it("reads the channel's deliveries again once it's sent, and keeps the focus on the button", async () => {
    const at = Date.parse("2026-12-02T16:07:00Z");
    const retrying = { at, what: "🔴 Plex is down", outcome: "retrying", detail: "HTTP 403; trying again for up to an hour" };
    deliveries = { channels: { chat: { recent: [retrying], skipped: [] } } };
    const fetchMock = vi.mocked(fetch);
    const base = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation(async (url, init) => {
      if (url === "/api/alerts/test") {
        deliveries = { channels: { chat: { recent: [{ at: at + 60_000, what: "Test alert", outcome: "sent", detail: "HTTP 204" }, retrying], skipped: [] } } };
        return Response.json({ results: [{ id: "chat", label: "Chat", ok: true, detail: "HTTP 204" }] });
      }
      return base(url, init);
    });
    const user = userEvent.setup();
    mount(CHANNELS, "chat");
    const editor = editorOf("Edit Chat");
    const tab = await within(editor).findByRole("tab", { name: /^Recent deliveries/ });
    await waitFor(() => expect(tab.textContent).toMatch(/Trying again since/));
    const button = within(editor).getByRole("button", { name: "Send test from Chat" });
    await user.click(button);
    await within(editor).findByText(/✓ Sent/);
    await waitFor(() => expect(tab.textContent).toMatch(/Last sent/));
    expect(document.activeElement).toBe(button);
  });
});

// #567: what each channel was sent, and what became of it.
describe("Alerts: each channel's recent deliveries (#567)", () => {
  const at = Date.parse("2026-12-02T16:07:00Z");
  const log = {
    recent: [
      { at, what: "🔴 Plex is down", outcome: "retrying", detail: "HTTP 503; trying again for up to an hour" },
      { at: at - 3_600_000, what: "🟢 NAS recovered", outcome: "sent", detail: "HTTP 204" },
    ],
    skipped: [{ at, what: "🔴 Jellyfin is down", outcome: "skipped", detail: "narrowed to others" }],
  };

  it("says on a channel's row how its last delivery went, warning when it went wrong", async () => {
    deliveries = { channels: { "hook-a": log, chat: { recent: [{ ...log.recent[1] }], skipped: [] } } };
    mount(CHANNELS);
    const row = (id: string) => document.querySelector(`[data-row="${id}"]`)!;
    await waitFor(() => expect(row("hook-a").textContent).toMatch(/Trying again since .+ · HTTP 503/));
    expect(row("chat").textContent).toMatch(/Last sent /);
    // A channel that has been sent nothing says nothing more.
    expect(row("hook-b").textContent).not.toMatch(/Last|Trying/);
  });

  // #1144: a phone's row ended "Last failed Dec 17, 1:11 AM: 127.0…", before
  // the reason and what to do about it.
  it("tells what went wrong whole on the row, and cuts only what went right", async () => {
    const detail = "Port not allowed for web requests (127.0.0.1:9). Enter its URL again, with another port.";
    deliveries = { channels: { "hook-a": { recent: [{ at, what: "Test alert", outcome: "failed", detail }], skipped: [] }, chat: { recent: [log.recent[1]], skipped: [] } } };
    mount(CHANNELS);
    const failed = await screen.findByText((text) => text.startsWith("Last failed") && text.endsWith(` · ${detail}`));
    expect(failed.className).not.toContain("truncate");
    expect(screen.getByText(/^Needs a/).className).not.toContain("truncate");
    expect(screen.getByText(/^Last sent/).className).toContain("truncate");
  });

  // #1144: on a phone it was cut mid-word ("about every"), with no ellipsis.
  it("wraps the open editor's line on a phone, a problem's too", async () => {
    const user = userEvent.setup();
    mount(CHANNELS, "chat");
    const line = within(editorOf("Edit Chat")).getByText("Webhook · Every kind of event, about everything");
    expect(line.className).toContain("max-sm:line-clamp-3");
    await user.click(within(editorOf("Edit Chat")).getAllByRole("button", { name: /^Close/ })[0]);
    await user.click(screen.getByRole("button", { name: "Edit Webhook 2" }));
    const problem = within(editorOf("Edit Webhook 2")).getAllByText(/^Needs a/)[0];
    expect(problem.className).toContain("max-sm:line-clamp-3");
    expect(problem.className).toContain("text-status-warning");
  });

  it("lists its deliveries and its skips, each with what became of it", async () => {
    deliveries = { channels: { "hook-a": log } };
    const user = userEvent.setup();
    mount(CHANNELS);
    await user.click(screen.getByRole("button", { name: "Edit Webhook" }));
    const editor = editorOf("Edit Webhook");
    const tab = await within(editor).findByRole("tab", { name: /^Recent deliveries/ });
    await waitFor(() => expect(tab.textContent).toMatch(/Trying again since/));
    await user.click(tab);
    const sent = within(editor).getByRole("region", { name: "Deliveries" });
    const lines = within(sent).getAllByRole("listitem").map((li) => li.textContent);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatch(/^🔴 Plex is down.*Trying again.*HTTP 503; trying again for up to an hour$/);
    expect(lines[1]).toMatch(/^🟢 NAS recovered.*Sent.*HTTP 204$/);
    const skipped = within(editor).getByRole("region", { name: "Skipped" });
    expect(within(skipped).getByRole("listitem").textContent).toMatch(/^🔴 Jellyfin is down.*Skipped.*narrowed to others$/);
  });
});
