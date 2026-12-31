import type { ReactNode } from "react";
import type { ListPatch } from "@/lib/list-patch";
import type { MonitorEntry, MonitorSnapshot } from "@/lib/monitor";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { SECRET_PLACEHOLDER, configSchema, integrationSchema, newInstance, type AppItem, type Integration, type MarkedIntegration } from "@/lib/schema";
import { INTEGRATIONS_FULL, MAX_INTEGRATIONS } from "@/lib/schema/integrations";

vi.mock("@/components/PrefsProvider", async (original) => ({
  ...(await original<typeof import("@/components/PrefsProvider")>()),
  useLookPrefs: () => ({ surfaceIsLight: false }),
}));
const push = vi.fn();
// The logo decodes its image after mount, which jsdom can't.
vi.mock("@/components/Icon", () => ({ default: () => null }));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  useRouter: () => ({ push, refresh: () => {}, replace: () => {} }),
  usePathname: () => "/admin/integrations",
}));

const { default: AdminShell } = await import("../AdminShell");
const { default: IntegrationsPage } = await import("../pages/IntegrationsPage");

// The Integrations page (#586): live cards, each opening its settings in the
// shared in-place editor, under its own row.
const config = configSchema.parse({});
const nas = integrationSchema.parse({ id: "nas", type: "truenas", name: "NAS", url: "https://nas.lan", apiKey: SECRET_PLACEHOLDER });
const sonarr = integrationSchema.parse({ id: "sonarr-4k", type: "sonarr", name: "Sonarr 4K", url: "http://sonarr.lan:8989", apiKey: SECRET_PLACEHOLDER });
const base = { configured: true, enabled: true, urlSet: true, actionsAllowed: false, error: null, at: 0 };
const SNAPSHOT = [
  { ...base, id: "sonarr-4k", type: "sonarr", label: "Sonarr 4K", data: null, error: "Couldn't connect" },
  {
    ...base,
    id: "nas",
    type: "truenas",
    label: "NAS",
    data: { pools: [{ name: "tank", healthy: true, usedRatio: 0.4, free: 2 * 1024 ** 4 }], apps: [], alerts: [] },
  },
] as MonitorEntry[] as MonitorSnapshot;

function mount(integrations: Integration[] = [sonarr, nas], page: ReactNode = <IntegrationsPage snapshot={SNAPSHOT} />, apps: AppItem[] = []) {
  return render(
    <AdminShell
      initial={{
        apps,
        bookmarks: [],
        settings: config.settings,
        widgets: config.widgets,
        boards: config.boards,
        groups: [],
        integrations,
        themes: [],
        twoFactorEnabled: false,
      }}
      account={{ id: "admin", name: "Admin" }}
    >
      {page}
    </AdminShell>
  );
}

// The list patches PUT to /api/integrations, and the settings PUT to
// /api/settings, oldest first.
let saves: ListPatch<Integration>[];
let settingsSaves: unknown[];
const cards = () => [...document.querySelectorAll<HTMLElement>("[data-card]")].map((c) => c.getAttribute("aria-label"));
const editorOf = (name: string) => screen.getByRole("region", { name });
// Which service a new one's form is for, by typing its name (#1505).
const serviceBox = (editor: HTMLElement) => within(editor).getByRole<HTMLInputElement>("combobox", { name: "Service" });
async function choose(user: ReturnType<typeof userEvent.setup>, editor: HTMLElement, name: string) {
  await user.clear(serviceBox(editor));
  await user.type(serviceBox(editor), `${name}{Enter}`);
}
async function connectOne(user: ReturnType<typeof userEvent.setup>, name: string) {
  await user.click(screen.getByRole("button", { name: "Connect a service" }));
  await choose(user, editorOf("Connect a service"), name);
}

beforeEach(() => {
  push.mockClear();
  saves = [];
  settingsSaves = [];
  window.history.replaceState(null, "", "/admin/integrations");
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  );
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/integrations" && init?.method === "PUT") saves.push(JSON.parse(String(init.body)));
      if (url === "/api/settings" && init?.method === "PUT") settingsSaves.push(JSON.parse(String(init.body)));
      if (url === "/api/monitor") return Response.json(SNAPSHOT);
      if (String(url).includes("/history")) return Response.json({});
      return Response.json({ ok: true });
    })
  );
});
afterEach(() => vi.unstubAllGlobals());

describe("Integrations: the cards (#586)", () => {
  it("shows every integration as a card, by cluster, each with Open and Configure", () => {
    mount();
    // Storage leads media, whatever order they were added in.
    expect(cards()).toEqual(["NAS", "Sonarr 4K"]);
    expect(screen.getByRole("link", { name: "Open NAS" }).getAttribute("href")).toBe("/admin/integrations/nas");
    expect(screen.getByRole("link", { name: "Open Sonarr 4K" }).getAttribute("href")).toBe("/admin/integrations/sonarr-4k");
    expect(screen.getByRole("button", { name: "Configure NAS" }).getAttribute("aria-expanded")).toBe("false");
  });

  it("says what goes here with none connected, and has the button that connects one", async () => {
    const user = userEvent.setup();
    mount([], <IntegrationsPage snapshot={[]} />);
    const empty = screen.getByRole("heading", { level: 2, name: "Services" }).closest("section")!;
    expect(empty.textContent).toContain("No services yet");
    await user.click(within(empty).getByRole("button", { name: "Connect a service" }));
    editorOf("Connect a service");
    expect(screen.queryByText("No services yet")).toBeNull();
  });

  // #875: opened from the admin's search (its address names it), the
  // keyboard landed on the Turned on switch, then in its Name box, which the
  // next key typed changed (#1364).
  it("opens one the address names with the keyboard on the editor, not in a field", async () => {
    window.history.replaceState(null, "", "/admin/integrations?edit=nas");
    mount(undefined, <IntegrationsPage snapshot={SNAPSHOT} edit="nas" />);
    const editor = await screen.findByRole("region", { name: "Configure NAS" });
    await waitFor(() => expect(document.activeElement).toBe(editor));
  });

  it("opens a card's settings straight after it, and the button closes them again", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "Configure NAS" }));
    const editor = editorOf("Configure NAS");
    // After its own card and before the next one, spanning the grid.
    const [nasCard, sonarrCard] = [...document.querySelectorAll("[data-card]")];
    expect(nasCard.compareDocumentPosition(editor) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(editor.compareDocumentPosition(sonarrCard) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(editor.parentElement!.className).toContain("col-span-full");
    expect(within(editor).getAllByRole("tab").map((t) => t.textContent)).toEqual([
      "Connectionnas.lan",
      "AlertsNone on",
      "Page and tileOn no board",
    ]);
    expect(window.location.search).toBe("?edit=nas");
    const button = screen.getByRole("button", { name: "Close NAS" });
    expect(button.getAttribute("aria-expanded")).toBe("true");
    await user.click(button);
    expect(screen.queryByRole("region", { name: "Configure NAS" })).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Configure NAS" }));
  });

  it("keeps the open card in view under Problems, which lists only what needs attention", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "Configure NAS" }));
    await user.click(screen.getByRole("button", { name: "Problems 1" }));
    expect(cards()).toEqual(["NAS", "Sonarr 4K"]);
    await user.click(screen.getByRole("button", { name: "Close NAS" }));
    // Asked again, the view is just the problems.
    await user.click(screen.getByRole("button", { name: "All 2" }));
    await user.click(screen.getByRole("button", { name: "Problems 1" }));
    expect(cards()).toEqual(["Sonarr 4K"]);
  });

  // #1100: nothing on screen said the cards were filtered, and a reload
  // went back to All.
  it("says on screen what Problems shows, keeps it in the address, and has Show all", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "Problems 1" }));
    const heading = screen.getByRole("heading", { name: "Problems" });
    expect(heading.className).not.toContain("sr-only");
    expect(screen.getByText("1 of 2")).toBeTruthy();
    expect(window.location.search).toBe("?show=problems");
    await user.click(screen.getByRole("button", { name: "Show all" }));
    expect(cards()).toHaveLength(2);
    expect(window.location.search).toBe("");
    expect(screen.getByRole("heading", { name: "Services" }).className).toContain("sr-only");
    expect(screen.queryByRole("button", { name: "Show all" })).toBeNull();
  });

  // #804: an *arr that can't fetch was grey with a green dot, and left out
  // of Problems.
  it("shows an integration whose trouble is all amber as worth a look, under Problems", async () => {
    const user = userEvent.setup();
    const hd = integrationSchema.parse({ id: "sonarr", type: "sonarr", name: "Sonarr", url: "http://sonarr.lan:8989", apiKey: SECRET_PLACEHOLDER });
    const warning = {
      ...base,
      id: "sonarr",
      type: "sonarr",
      label: "Sonarr",
      data: { upcoming: [], recent: [], health: [{ type: "warning", message: "Indexer Nyaa is unavailable due to failures for more than 6 hours" }] },
    } as unknown as MonitorEntry;
    mount([hd, nas, sonarr], <IntegrationsPage snapshot={[...SNAPSHOT, warning]} />);
    const card = document.querySelector<HTMLElement>('[data-card][aria-label="Sonarr"]')!;
    expect(card.textContent).toContain("· Worth a look");
    expect(card.textContent).toContain("1 warning");
    expect(document.querySelector<HTMLElement>('[data-card][aria-label="NAS"]')!.textContent).not.toContain("Worth a look");
    // The red one first there (#1539), though it comes after in the cards' order.
    expect(cards().indexOf("Sonarr")).toBeLessThan(cards().indexOf("Sonarr 4K"));
    await user.click(screen.getByRole("button", { name: "Problems 2" }));
    expect(cards()).toEqual(["Sonarr 4K", "Sonarr"]);
    expect(screen.getByRole("heading", { name: "Problems" }).parentElement!.textContent).toContain("2 of 3 · 1 only worth a look");
  });

  // #797: Library added up both Sonarrs and opened the first one's page.
  it("shows the cards a total of several adds up, under its name, until All", async () => {
    const user = userEvent.setup();
    // jsdom draws nothing, so it has nothing to scroll.
    Element.prototype.scrollIntoView = () => {};
    const hd = integrationSchema.parse({ id: "sonarr", type: "sonarr", name: "Sonarr", url: "http://sonarr.lan:8989", apiKey: SECRET_PLACEHOLDER });
    // A third, turned off, which the total doesn't add up.
    const old = integrationSchema.parse({ id: "sonarr-old", type: "sonarr", name: "Old Sonarr", url: "http://old.lan:8989", enabled: false });
    const arr = (id: string, label: string) =>
      ({ ...base, id, type: "sonarr", label, data: { upcoming: [], recent: [], health: [] } }) as unknown as MonitorEntry;
    const off = { ...base, id: "sonarr-old", type: "sonarr", label: "Old Sonarr", enabled: false, data: null } as unknown as MonitorEntry;
    mount([sonarr, nas, hd, old], <IntegrationsPage snapshot={[arr("sonarr-4k", "Sonarr 4K"), SNAPSHOT[1], arr("sonarr", "Sonarr"), off]} />);
    expect(cards()).toHaveLength(4);
    await user.click(screen.getByRole("button", { name: /^Library/ }));
    expect([...cards()].sort()).toEqual(["Sonarr", "Sonarr 4K"]);
    expect(screen.getByRole("button", { name: "Library 2" }).getAttribute("aria-pressed")).toBe("true");
    // Drawn as the one chosen, and All not.
    expect(screen.getByRole("button", { name: "Library 2" }).className).toContain("bg-fg/10");
    expect(screen.getByRole("button", { name: "All 4" }).className).not.toContain("bg-fg/10");
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Library" })));
    // Its chip holds the row's one Tab stop, and the arrows reach it (#1087).
    const row = screen.getByRole("group", { name: "Show" });
    expect(within(row).getAllByRole("button").filter((b) => b.tabIndex === 0).map((b) => b.textContent)).toEqual(["Library 2"]);
    within(row).getByRole("button", { name: "All 4" }).focus();
    await user.keyboard("{ArrowLeft}");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Library 2" }));
    await user.click(screen.getByRole("button", { name: "All 4" }));
    expect(cards()).toHaveLength(4);
    expect(screen.queryByRole("button", { name: "Library 2" })).toBeNull();
    delete (Element.prototype as Partial<Element>).scrollIntoView;
  });

  // #1087: All and Problems were a Tab stop each, with no arrow keys.
  it("makes All and Problems one Tab stop, on the one shown, with the arrows between them", async () => {
    const user = userEvent.setup();
    mount();
    const row = screen.getByRole("group", { name: "Show" });
    const stops = () => within(row).getAllByRole("button").filter((b) => b.tabIndex === 0).map((b) => b.textContent);
    expect(stops()).toEqual(["All 2"]);
    within(row).getByRole("button", { name: "All 2" }).focus();
    await user.keyboard("{ArrowRight}");
    expect(document.activeElement).toBe(within(row).getByRole("button", { name: "Problems 1" }));
    expect(cards()).toHaveLength(2);
    await user.keyboard("{Home}");
    expect(document.activeElement).toBe(within(row).getByRole("button", { name: "All 2" }));
    await user.keyboard("{End}{Enter}");
    expect(cards()).toEqual(["Sonarr 4K"]);
    expect(stops()).toEqual(["Problems 1"]);
  });

  it("opens the integration an old card link named", async () => {
    window.history.replaceState(null, "", "/admin/integrations#settings-card-sonarr-4k");
    mount();
    await screen.findByRole("region", { name: "Configure Sonarr 4K" });
  });
});

describe("Integrations: the cards' order (#671)", () => {
  // Two Sonarrs with no names of their own, numbered by the list's order.
  const first = integrationSchema.parse({ id: "sonarr", type: "sonarr", url: "http://a.lan:8989", apiKey: SECRET_PLACEHOLDER });
  const second = integrationSchema.parse({ id: "sonarr-b", type: "sonarr", url: "http://b.lan:8989", apiKey: SECRET_PLACEHOLDER });

  it("moves a card anywhere from its editor, storing every card's place, and renames nothing", async () => {
    const user = userEvent.setup();
    mount([first, second, nas]);
    expect(cards()).toEqual(["NAS", "Sonarr", "Sonarr 2"]);
    await user.click(screen.getByRole("button", { name: "Configure Sonarr 2" }));
    const editor = editorOf("Configure Sonarr 2");
    await user.click(within(editor).getByRole("tab", { name: /^Page and tile/ }));
    within(editor).getByText("3 of 3");
    await user.click(within(editor).getByRole("button", { name: "Move earlier" }));
    await waitFor(() => expect(cards()).toEqual(["NAS", "Sonarr 2", "Sonarr"]));
    expect(settingsSaves).toEqual([{ integrationOrder: ["nas", "sonarr-b", "sonarr"] }]);
    // Out of its type's group too.
    await user.click(within(editor).getByRole("button", { name: "Move earlier" }));
    await waitFor(() => expect(cards()).toEqual(["Sonarr 2", "NAS", "Sonarr"]));
    within(editor).getByText("1 of 3");
    expect((within(editor).getByRole("button", { name: "Move earlier" }) as HTMLButtonElement).disabled).toBe(true);
    // The integrations themselves weren't saved: their list keeps its order,
    // and so each its name.
    expect(saves).toEqual([]);
  });

  it("offers a grip to drag a card by, only with every card on show and no editor open", async () => {
    const user = userEvent.setup();
    mount();
    const grips = () => document.querySelectorAll("[data-grip]").length;
    expect(grips()).toBe(2);
    await user.click(screen.getByRole("button", { name: "Problems 1" }));
    expect(grips()).toBe(0);
    await user.click(screen.getByRole("button", { name: "All 2" }));
    await user.click(screen.getByRole("button", { name: "Configure NAS" }));
    expect(grips()).toBe(0);
  });

  it("shows a card connected since the admin's order at the end", () => {
    render(
      <AdminShell
        initial={{
          apps: [],
          bookmarks: [],
          settings: { ...config.settings, integrationOrder: ["sonarr-4k"] },
          widgets: config.widgets,
          boards: config.boards,
          groups: [],
          integrations: [nas, sonarr],
          themes: [],
          twoFactorEnabled: false,
        }}
        account={{ id: "admin", name: "Admin" }}
      >
        <IntegrationsPage snapshot={SNAPSHOT} />
      </AdminShell>
    );
    expect(cards()).toEqual(["Sonarr 4K", "NAS"]);
  });
});

describe("Integrations: configuring (#586)", () => {
  it("never shows a stored key: the field is blank, typing replaces it, and emptying it keeps the stored one", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "Configure NAS" }));
    const key = within(editorOf("Configure NAS")).getByLabelText<HTMLInputElement>(/^API key/);
    expect(key.value).toBe("");
    expect(key.placeholder).toBe("Stored. Type to replace it");
    await user.type(key, "new-key");
    // Saved once it's done (#1167).
    await user.click(within(editorOf("Configure NAS")).getByRole("button", { name: "Save now" }));
    await waitFor(() => expect(saves).toHaveLength(1), { timeout: 2000 });
    // Only this integration goes out, with the key that was typed.
    expect(saves[0]).toEqual({ upsert: [expect.objectContaining({ id: "nas", apiKey: "new-key" })], was: [expect.objectContaining({ id: "nas", apiKey: SECRET_PLACEHOLDER })] });
    await user.clear(key);
    await waitFor(() => expect(saves).toHaveLength(2), { timeout: 2000 });
    expect(saves[1].upsert![0].apiKey).toBe(SECRET_PLACEHOLDER);
  });

  // #1099: a breath mid-typing tried half a key, and its refusal flashed
  // and was read out; #1167: its save's "Confirm it's you" could take the
  // keyboard mid-key. A typed key waits for Save now, Ctrl/⌘+S or Close.
  it("tries and saves a typed key when it's done, not on a pause", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "Configure NAS" }));
    const editor = editorOf("Configure NAS");
    const key = within(editor).getByLabelText<HTMLInputElement>(/^API key/);
    await user.type(key, "new-key");
    await new Promise((r) => setTimeout(r, 1000));
    expect(saves).toEqual([]);
    expect(document.activeElement).toBe(key);
    expect(within(editor).getByText("With a new key, this saves when you press Save now or Close.").getAttribute("role")).toBe("status");
    await user.keyboard("{Control>}s{/Control}");
    await waitFor(() => expect(saves).toHaveLength(1), { timeout: 2000 });
    expect(saves[0].upsert![0]).toMatchObject({ id: "nas", apiKey: "new-key" });
    // Once it's saved, a rename saves on the usual pause.
    await user.type(within(editor).getByLabelText<HTMLInputElement>(/^Name/), "!");
    await waitFor(() => expect(saves).toHaveLength(2), { timeout: 1200 });
  });

  // #1167's review: an environment variable's name in a key's field saved
  // on a pause, and its save asks to confirm it's you all the same.
  it("holds a key written as an environment variable's name too", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "Configure NAS" }));
    const editor = editorOf("Configure NAS");
    await user.type(within(editor).getByLabelText<HTMLInputElement>(/^API key/), "${{NAS_KEY}");
    await new Promise((r) => setTimeout(r, 1000));
    expect(saves).toEqual([]);
    expect(within(editor).getByText("With a new key, this saves when you press Save now or Close.")).toBeTruthy();
  });

  // #975: a new key saved at once beside "✗ Invalid API key", so a typo took
  // the integration down, with no way back to the key before.
  describe("a new key the service turns down", () => {
    let checks: { apiKey?: string; integration?: string }[];
    const turnDown = (bad: string) => {
      checks = [];
      const fetchMock = vi.mocked(fetch);
      const old = fetchMock.getMockImplementation()!;
      fetchMock.mockImplementation(async (url, init) => {
        if (url === "/api/monitor/test") {
          const body = JSON.parse(String(init?.body));
          checks.push(body);
          return Response.json(body.apiKey === bad ? { ok: false, error: "Invalid API key" } : { ok: true, detail: "TrueNAS 25.04" });
        }
        return old(url, init);
      });
    };

    it("isn't saved, says so loudly, and puts back the key before", async () => {
      const user = userEvent.setup();
      turnDown("typo-key");
      mount();
      await user.click(screen.getByRole("button", { name: "Configure NAS" }));
      const editor = editorOf("Configure NAS");
      const key = within(editor).getByLabelText<HTMLInputElement>(/^API key/);
      await user.type(key, "typo-key");
      await user.click(within(editor).getByRole("button", { name: "Save now" }));
      const alert = await within(editor).findByRole("alert", {}, { timeout: 2000 });
      expect(alert.textContent).toBe("NAS refused the new key: Invalid API key. It isn't saved, so NAS is still read with the key before.Put back the key beforeSave it anyway");
      expect(checks.at(-1)).toMatchObject({ integration: "nas", apiKey: "typo-key" });
      expect(saves).toEqual([]);
      within(editor).getByText("Couldn't save: It refused the new key.");
      await user.click(within(alert).getByRole("button", { name: "Put back the key before" }));
      expect(key.value).toBe("");
      expect(key.placeholder).toBe("Stored. Type to replace it");
      expect(document.activeElement).toBe(key);
      expect(within(editor).queryByRole("alert")).toBeNull();
      await new Promise((r) => setTimeout(r, 800));
      expect(saves).toEqual([]);
    });

    it("saves it when asked to all the same, and a key it takes at once", async () => {
      const user = userEvent.setup();
      turnDown("staged-key");
      mount();
      await user.click(screen.getByRole("button", { name: "Configure NAS" }));
      const editor = editorOf("Configure NAS");
      const key = within(editor).getByLabelText<HTMLInputElement>(/^API key/);
      await user.type(key, "staged-key");
      await user.click(within(editor).getByRole("button", { name: "Save now" }));
      const alert = await within(editor).findByRole("alert", {}, { timeout: 2000 });
      await user.click(within(alert).getByRole("button", { name: "Save it anyway" }));
      await waitFor(() => expect(saves).toHaveLength(1));
      expect(saves[0].upsert![0]).toMatchObject({ id: "nas", apiKey: "staged-key" });
      expect(within(editor).queryByRole("alert")).toBeNull();

      await user.clear(key);
      await user.type(key, "good-key");
      await user.click(within(editor).getByRole("button", { name: "Save now" }));
      await waitFor(() => expect(saves.at(-1)!.upsert![0]).toMatchObject({ apiKey: "good-key" }), { timeout: 2000 });
      // A rename after it doesn't ask the service again.
      const [asked, saved] = [checks.length, saves.length];
      await user.type(within(editor).getByLabelText("Name"), " 2");
      await waitFor(() => expect(saves).toHaveLength(saved + 1), { timeout: 2000 });
      expect(checks).toHaveLength(asked);
    });

    // Save it anyway, pressed while Close's question was up, saved the key
    // but left the question, whose Discard then seemed to undo it.
    it("takes Close's question down once the key is saved all the same", async () => {
      const user = userEvent.setup();
      turnDown("typo-key");
      mount();
      await user.click(screen.getByRole("button", { name: "Configure NAS" }));
      const editor = editorOf("Configure NAS");
      await user.type(within(editor).getByLabelText<HTMLInputElement>(/^API key/), "typo-key");
      await user.click(within(editor).getByRole("button", { name: "Save now" }));
      await within(editor).findByRole("button", { name: "Save it anyway" }, { timeout: 2000 });
      await user.click(within(editor).getAllByRole("button", { name: "Close" }).at(-1)!);
      const question = await within(editor).findByRole("group", { name: "Changes that can't be saved" });
      // The service named once (the try-out of #975).
      expect(within(question).getByRole("alert").textContent).toBe(
        "NAS has changes that can't be saved. It refused the new key."
      );
      await user.click(within(editor).getByRole("button", { name: "Save it anyway" }));
      await waitFor(() => expect(saves).toHaveLength(1));
      expect(saves[0].upsert![0]).toMatchObject({ id: "nas", apiKey: "typo-key" });
      await waitFor(() => expect(within(editor).queryByRole("group", { name: "Changes that can't be saved" })).toBeNull());
      expect(screen.getByRole("region", { name: "Configure NAS" })).toBe(editor);
      within(editor).getByText("Saved");
    });

    // The try-out of #975: Close, with a refused key in the field, left the
    // keyboard on the page once the question took the footer's place.
    it("gives Close's question the keyboard, by mouse or Enter", async () => {
      const user = userEvent.setup();
      turnDown("typo-key");
      mount();
      await user.click(screen.getByRole("button", { name: "Configure NAS" }));
      const editor = editorOf("Configure NAS");
      await user.type(within(editor).getByLabelText<HTMLInputElement>(/^API key/), "typo-key");
      await user.click(within(editor).getByRole("button", { name: "Save now" }));
      await within(editor).findByRole("button", { name: "Save it anyway" }, { timeout: 2000 });
      for (const press of ["mouse", "Enter"]) {
        const close = within(editor).getAllByRole("button", { name: "Close" }).at(-1)!;
        if (press === "mouse") await user.click(close);
        else {
          close.focus();
          await user.keyboard("{Enter}");
        }
        const question = await within(editor).findByRole("group", { name: "Changes that can't be saved" });
        await waitFor(() => expect(document.activeElement).toBe(within(question).getByRole("button", { name: "Keep editing" })));
        await user.keyboard("{Enter}");
        expect(document.activeElement).toBe(within(editor).getAllByRole("button", { name: "Close" }).at(-1));
      }
      expect(saves).toEqual([]);
    });

    // Each autosave and Close asked the service again about a key it had
    // turned down, another failed sign-in each time, and leaving for another
    // page dropped the rename typed beside it.
    it("doesn't ask again about a key turned down, and saves the rest when the page is left", async () => {
      const user = userEvent.setup();
      turnDown("typo-key");
      const view = mount();
      await user.click(screen.getByRole("button", { name: "Configure NAS" }));
      const editor = editorOf("Configure NAS");
      await user.type(within(editor).getByLabelText<HTMLInputElement>(/^API key/), "typo-key");
      await user.click(within(editor).getByRole("button", { name: "Save now" }));
      await within(editor).findByRole("button", { name: "Save it anyway" }, { timeout: 2000 });
      expect(checks).toHaveLength(1);
      await user.type(within(editor).getByLabelText("Name"), " 2");
      await within(editor).findByText("Couldn't save: It refused the new key.", {}, { timeout: 2000 });
      expect(checks).toHaveLength(1);
      // The rename isn't held back by the key: it's saved with the key
      // before (#1099).
      await waitFor(() => expect(saves.at(-1)?.upsert![0]).toMatchObject({ id: "nas", name: "NAS 2", apiKey: SECRET_PLACEHOLDER }));
      // Asked about another service, it's asked again, once the new address
      // is saved (#1164).
      const url = within(editor).getByLabelText("URL");
      await user.clear(url);
      await user.type(url, "https://nas2.lan");
      // The key it turned down is new again to another address.
      expect(within(editor).getByText("With a new address and key, this saves when you press Save now or Close.")).toBeTruthy();
      await user.click(within(editor).getByRole("button", { name: "Save now" }));
      await waitFor(() => expect(checks).toHaveLength(2), { timeout: 2000 });
      expect(checks[1]).toMatchObject({ url: "https://nas2.lan", apiKey: "typo-key" });
      expect(within(editor).getByRole("button", { name: "Save it anyway" })).toBeTruthy();

      // Back to another page: the rename is kept, the key before stays with
      // the address it's read at, and the service isn't asked again.
      await user.type(within(editor).getByLabelText("Name"), " b");
      view.unmount();
      await waitFor(() => expect(saves.at(-1)?.upsert![0]).toMatchObject({ id: "nas", name: "NAS 2 b", url: nas.url, apiKey: SECRET_PLACEHOLDER }));
      expect(saves.every((s) => s.upsert![0].apiKey === SECRET_PLACEHOLDER && s.upsert![0].url === nas.url)).toBe(true);
      expect(checks).toHaveLength(2);
    });

    // #1167's review: the address typed with a key turned down was still
    // held as new, and a rename after it waited for Save now. It isn't saved
    // with the key before (#1159's review): nobody tried the two together.
    it("measures what's held from what the refusal saved", async () => {
      const user = userEvent.setup();
      turnDown("typo-key");
      mount();
      await user.click(screen.getByRole("button", { name: "Configure NAS" }));
      const editor = editorOf("Configure NAS");
      const url = within(editor).getByLabelText("URL");
      await user.clear(url);
      await user.type(url, "https://nas2.lan");
      await user.type(within(editor).getByLabelText<HTMLInputElement>(/^API key/), "typo-key");
      expect(within(editor).getByText("With a new address and key, this saves when you press Save now or Close.")).toBeTruthy();
      await user.click(within(editor).getByRole("button", { name: "Save now" }));
      await within(editor).findByRole("button", { name: "Save it anyway" }, { timeout: 2000 });
      expect(saves).toEqual([]);
      await user.type(within(editor).getByLabelText("Name"), " 2");
      expect(within(editor).queryByText(/this saves when you press Save now/)).toBeNull();
      await waitFor(() => expect(saves.at(-1)?.upsert![0]).toMatchObject({ name: "NAS 2", url: nas.url, apiKey: SECRET_PLACEHOLDER }), {
        timeout: 2000,
      });
    });

    // A slow refusal of a part-typed key landed beside the whole one: the
    // footer said "Couldn't save", and nothing saved the key now typed.
    it("saves the key typed on while a part of it was being checked", async () => {
      const user = userEvent.setup();
      checks = [];
      let answerFirst: (r: Response) => void = () => {};
      const fetchMock = vi.mocked(fetch);
      const old = fetchMock.getMockImplementation()!;
      fetchMock.mockImplementation(async (url, init) => {
        if (url === "/api/monitor/test") {
          const body = JSON.parse(String(init?.body));
          checks.push(body);
          if (checks.length === 1) return new Promise<Response>((r) => (answerFirst = r));
          return Response.json({ ok: true });
        }
        return old(url, init);
      });
      mount();
      await user.click(screen.getByRole("button", { name: "Configure NAS" }));
      const editor = editorOf("Configure NAS");
      const key = within(editor).getByLabelText<HTMLInputElement>(/^API key/);
      await user.type(key, "half");
      await user.click(within(editor).getByRole("button", { name: "Save now" }));
      await waitFor(() => expect(checks).toHaveLength(1), { timeout: 2000 });
      await user.type(key, "-and-the-rest");
      answerFirst(Response.json({ ok: false, error: "Invalid API key" }));
      // The refusal of the half isn't said of the whole, which waits for
      // its own Save now (#1167).
      await waitFor(() => expect(within(editor).getByText("With a new key, this saves when you press Save now or Close.")).toBeTruthy());
      expect(within(editor).queryByRole("alert")).toBeNull();
      await user.click(within(editor).getByRole("button", { name: "Save now" }));
      await waitFor(() => expect(saves.at(-1)?.upsert?.[0]).toMatchObject({ id: "nas", apiKey: "half-and-the-rest" }), { timeout: 2000 });
      expect(checks.map((c) => c.apiKey)).toEqual(["half", "half-and-the-rest"]);
      expect(within(editor).queryByText(/Couldn't save/)).toBeNull();
      expect(within(editor).queryByRole("alert")).toBeNull();
    });
  });

  // #1099: AdGuard's user "fake-usr" saved, "Saved" beside a red "Login
  // failed"; #1159: another service's address did too.
  describe("a new user or address around the stored key", () => {
    type Asked = { url: string; username: string; apiKey: string };
    let checks: Asked[];
    const answer = (says: (b: Asked) => Response) => {
      checks = [];
      const fetchMock = vi.mocked(fetch);
      const old = fetchMock.getMockImplementation()!;
      fetchMock.mockImplementation(async (url, init) => {
        if (url !== "/api/monitor/test") return old(url, init);
        checks.push(JSON.parse(String(init?.body)));
        return says(checks.at(-1)!);
      });
    };
    const refusing = (b: Asked) => Response.json(b.username === "fake-usr" ? { ok: false, error: "Login failed — check the username and API key" } : { ok: true });
    const open = async (user: ReturnType<typeof userEvent.setup>, integrations?: Integration[]) => {
      const view = mount(integrations);
      await user.click(screen.getByRole("button", { name: "Configure NAS" }));
      return { view, editor: editorOf("Configure NAS") };
    };
    const retype = async (user: ReturnType<typeof userEvent.setup>, field: HTMLElement, text: string) => {
      await user.clear(field);
      await user.type(field, text);
    };
    const saveNow = (user: ReturnType<typeof userEvent.setup>, editor: HTMLElement) => user.click(within(editor).getByRole("button", { name: "Save now" }));

    it("doesn't save a user it turns down, saves a rename beside it, and puts back the one before", async () => {
      const user = userEvent.setup();
      answer(refusing);
      const { editor } = await open(user, [sonarr, { ...nas, username: "truenas_admin" }]);
      const who = within(editor).getByLabelText<HTMLInputElement>(/^(Key's user|User)/);
      await retype(user, who, "fake-usr");
      await saveNow(user, editor);
      const alert = await within(editor).findByRole("alert", {}, { timeout: 2000 });
      expect(alert.textContent).toMatch(/^NAS refused the new .*: Login failed — check the username and API key\. It isn't saved, so NAS is still read as the .* before\./);
      expect(checks).toEqual([expect.objectContaining({ username: "fake-usr", apiKey: SECRET_PLACEHOLDER })]);
      expect(saves).toEqual([]);
      // Not sent again, and not in a rename's way.
      await user.type(within(editor).getByLabelText("Name"), " 2");
      await waitFor(() => expect(saves.at(-1)?.upsert![0]).toMatchObject({ name: "NAS 2", username: "truenas_admin" }), { timeout: 2000 });
      expect(checks).toHaveLength(1);
      await user.click(within(alert).getByRole("button", { name: /^Put back the .* before$/ }));
      expect(who.value).toBe("truenas_admin");
      expect(document.activeElement).toBe(who);
      expect(within(editor).queryByRole("alert")).toBeNull();
    });

    it("doesn't save an address something else answers at, unless told to", async () => {
      const user = userEvent.setup();
      answer((b) => Response.json(b.url.includes(":3000") ? { ok: false, error: "HTTP 404" } : { ok: true }));
      const { editor } = await open(user);
      await retype(user, within(editor).getByLabelText("URL"), "http://nas.lan:3000");
      await saveNow(user, editor);
      const alert = await within(editor).findByRole("alert", {}, { timeout: 2000 });
      expect(alert.textContent).toMatch(/^The new address doesn't answer as TrueNAS does: HTTP 404 — nothing is at this address, .* It isn't saved, so NAS is still read at the address before\./);
      expect(saves).toEqual([]);
      await user.click(within(alert).getByRole("button", { name: "Save it anyway" }));
      await waitFor(() => expect(saves.at(-1)?.upsert![0]).toMatchObject({ url: "http://nas.lan:3000", apiKey: SECRET_PLACEHOLDER }));
      expect(checks).toHaveLength(1);
      expect(within(editor).queryByRole("alert")).toBeNull();
    });

    it("saves nothing of a key typed with another service's address", async () => {
      const user = userEvent.setup();
      answer(() => Response.json({ ok: false, error: "Not a JSON response" }));
      const { editor } = await open(user);
      await retype(user, within(editor).getByLabelText("URL"), "http://nas.lan:3000");
      await user.type(within(editor).getByLabelText(/^API key/), "other-key");
      await saveNow(user, editor);
      await within(editor).findByRole("alert", {}, { timeout: 2000 });
      await user.type(within(editor).getByLabelText("Name"), " 2");
      await waitFor(() => expect(saves.at(-1)?.upsert![0]).toMatchObject({ name: "NAS 2", url: nas.url, apiKey: SECRET_PLACEHOLDER }), { timeout: 2000 });
      expect(checks).toHaveLength(1);
    });

    // A mistyped port saved with a green "Saved", and took it down.
    it("doesn't save one nothing answers at, takes the keyboard to it, and can be told to", async () => {
      const user = userEvent.setup();
      answer((b) => Response.json(b.url === nas.url ? { ok: true } : { ok: false, error: b.url.includes("starting") ? "HTTP 502" : b.url.includes("slow") ? "Timed out" : "Connection refused" }));
      const { editor } = await open(user);
      const url = within(editor).getByLabelText("URL");
      for (const [next, says] of [
        ["http://nas.lan:81", /^The new address can't be reached: Connection refused\. It isn't saved, so NAS is still read at the address before\./],
        ["http://slow.lan", /^The new address took too long to answer\. It isn't saved/],
        ["http://starting.lan", /^The new address doesn't answer as TrueNAS does: HTTP 502/],
      ] as const) {
        await retype(user, url, next);
        await saveNow(user, editor);
        await waitFor(() => expect(within(editor).getByRole("alert").textContent).toMatch(says), { timeout: 2000 });
        // Put back the one before, and Save it anyway, are the next Tabs.
        await waitFor(() => expect(document.activeElement).toBe(url));
      }
      expect(saves).toEqual([]);
      await user.click(within(editor).getByRole("button", { name: "Save it anyway" }));
      await waitFor(() => expect(saves.at(-1)?.upsert![0]).toMatchObject({ url: "http://starting.lan" }));
    });

    it("saves one whose key or user only the saved address gets, or that couldn't be tried", async () => {
      const user = userEvent.setup();
      answer((b) => (b.url.includes("limited") ? new Response("", { status: 503 }) : Response.json({ ok: false, error: b.url.includes("unasked") ? "Probe failed" : "Invalid API key" })));
      const { editor } = await open(user, [sonarr, { ...nas, username: "${NAS_USER}" }]);
      const url = within(editor).getByLabelText("URL");
      for (const next of ["http://limited.lan", "http://unasked.lan", "http://moved.lan"]) {
        await retype(user, url, next);
        await saveNow(user, editor);
        await waitFor(() => expect(saves.at(-1)?.upsert![0]).toMatchObject({ url: next }), { timeout: 2000 });
      }
    });

    it("keeps the address before with the key before, and tries it once the key's put back", async () => {
      const user = userEvent.setup();
      answer((b) => Response.json(b.apiKey === "typo" ? { ok: false, error: "Invalid API key" } : { ok: true }));
      const { editor } = await open(user);
      await retype(user, within(editor).getByLabelText("URL"), "http://nas2.lan");
      await user.type(within(editor).getByLabelText(/^API key/), "typo");
      await user.type(within(editor).getByLabelText("Name"), " 2");
      await saveNow(user, editor);
      const alert = await within(editor).findByRole("alert", {}, { timeout: 2000 });
      expect(alert.textContent).toContain("still read with the key before, at the address before.");
      expect(saves.at(-1)?.upsert![0]).toMatchObject({ name: "NAS 2", url: nas.url, apiKey: SECRET_PLACEHOLDER });
      await user.click(within(alert).getByRole("button", { name: "Put back the key before" }));
      expect(within(editor).getByText(/^With a new address, this saves when/)).toBeTruthy();
      await saveNow(user, editor);
      await waitFor(() => expect(saves.at(-1)?.upsert![0]).toMatchObject({ url: "http://nas2.lan", apiKey: SECRET_PLACEHOLDER }), { timeout: 2000 });
      expect(checks).toHaveLength(2);
    });

    it("doesn't take a key saved a moment ago for a new one once the address is put back", async () => {
      const user = userEvent.setup();
      answer((b) => Response.json(b.url.includes(":3000") ? { ok: false, error: "HTTP 404" } : { ok: true }));
      const { editor } = await open(user);
      await user.type(within(editor).getByLabelText(/^API key/), "fresh-key");
      await saveNow(user, editor);
      await waitFor(() => expect(saves.at(-1)?.upsert![0]).toMatchObject({ apiKey: "fresh-key" }), { timeout: 2000 });
      await retype(user, within(editor).getByLabelText("URL"), "http://nas.lan:3000");
      await saveNow(user, editor);
      const alert = await within(editor).findByRole("alert", {}, { timeout: 2000 });
      await user.click(within(alert).getByRole("button", { name: "Put back the address before" }));
      expect(within(editor).queryByText(/^With a new/)).toBeNull();
    });

    it("saves nothing of it with a rename when Save it anyway fails", async () => {
      const user = userEvent.setup();
      answer((b) => Response.json(b.url.includes(":3000") ? { ok: false, error: "HTTP 404" } : { ok: true }));
      const { editor } = await open(user);
      await retype(user, within(editor).getByLabelText("URL"), "http://nas.lan:3000");
      await saveNow(user, editor);
      const alert = await within(editor).findByRole("alert", {}, { timeout: 2000 });
      const fetchMock = vi.mocked(fetch);
      const old = fetchMock.getMockImplementation()!;
      fetchMock.mockImplementation(async (url, init) => (url === "/api/integrations" ? Response.json({ error: "disk full" }, { status: 500 }) : old(url, init)));
      await user.click(within(alert).getByRole("button", { name: "Save it anyway" }));
      await within(editor).findByText(/^Couldn't save/, {}, { timeout: 2000 });
      fetchMock.mockImplementation(old);
      await user.type(within(editor).getByLabelText("Name"), " 2");
      await waitFor(() => expect(saves.at(-1)?.upsert![0]).toMatchObject({ name: "NAS 2", url: nas.url }), { timeout: 2000 });
      expect(within(editor).getByRole("alert").textContent).toContain("isn't saved");
    });

    it("doesn't bring one back that's disconnected while its new address is tried", async () => {
      const user = userEvent.setup();
      let say: (r: Response) => void = () => {};
      const { editor } = await open(user);
      const fetchMock = vi.mocked(fetch);
      const old = fetchMock.getMockImplementation()!;
      fetchMock.mockImplementation(async (url, init) => (url === "/api/monitor/test" ? new Promise<Response>((r) => (say = r)) : old(url, init)));
      await retype(user, within(editor).getByLabelText("URL"), "http://nas2.lan");
      await saveNow(user, editor);
      await user.click(within(editor).getByRole("button", { name: /^Disconnect/ }));
      await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Disconnect" }));
      await waitFor(() => expect(saves.at(-1)?.remove).toEqual([nas.id]));
      await act(async () => say(Response.json({ ok: true })));
      expect(saves.at(-1)?.remove).toEqual([nas.id]);
      expect(cards()).not.toContain("NAS");
    });

    it("doesn't ask to confirm it's you a second time once that's closed", async () => {
      const user = userEvent.setup();
      answer(() => Response.json({ error: "Confirm it's you to continue", reauthRequired: true }, { status: 403 }));
      const { editor } = await open(user);
      await retype(user, within(editor).getByLabelText("URL"), "http://nas2.lan");
      await saveNow(user, editor);
      const dialog = await screen.findByRole("dialog", { name: /Confirm it.s you/ }, { timeout: 2000 });
      await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
      await within(editor).findByText(/^Couldn't save: You didn't confirm it's you, so nothing was done/, {}, { timeout: 2000 });
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(saves).toEqual([]);
    });

    it("saves it as typed when the page is left before it's asked", async () => {
      const user = userEvent.setup();
      answer(refusing);
      const { view, editor } = await open(user);
      await retype(user, within(editor).getByLabelText("URL"), "http://nas2.lan");
      view.unmount();
      await waitFor(() => expect(saves.at(-1)?.upsert![0]).toMatchObject({ url: "http://nas2.lan" }));
      expect(checks).toEqual([]);
    });
  });

  // A new user typed with a mistyped key was saved beside the key before,
  // which had it turned down from then on.
  it("keeps the user before with the key before", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.mocked(fetch);
    const old = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation(async (url, init) => (url === "/api/monitor/test" ? Response.json({ ok: false, error: "Invalid API key" }) : old(url, init)));
    mount([sonarr, { ...nas, username: "truenas_admin" }]);
    await user.click(screen.getByRole("button", { name: "Configure NAS" }));
    const editor = editorOf("Configure NAS");
    const who = within(editor).getByLabelText<HTMLInputElement>(/^(Key's user|User)/);
    await user.clear(who);
    await user.type(who, "backup");
    await user.type(within(editor).getByLabelText(/^API key/), "typo-key");
    await user.type(within(editor).getByLabelText("Name"), " 2");
    await user.click(within(editor).getByRole("button", { name: "Save now" }));
    await within(editor).findByRole("alert", {}, { timeout: 2000 });
    expect(saves.at(-1)?.upsert![0]).toMatchObject({ name: "NAS 2", username: "truenas_admin", apiKey: SECRET_PLACEHOLDER });
  });

  // #916: renaming the first of two Audiobookshelfs made the second
  // "Audiobookshelf", and a second rename meant for it hit the first.
  it("keeps another's numbered name when a rename would shift it", async () => {
    const user = userEvent.setup();
    const abs = (id: string) => integrationSchema.parse({ id, type: "audiobookshelf", url: `http://${id}.lan`, apiKey: SECRET_PLACEHOLDER });
    mount([abs("abs-a"), abs("abs-b")], <IntegrationsPage snapshot={[]} />);
    expect(cards()).toEqual(["Audiobookshelf", "Audiobookshelf 2"]);
    await user.click(screen.getByRole("button", { name: "Configure Audiobookshelf" }));
    await user.type(within(editorOf("Configure Audiobookshelf")).getByLabelText("Name"), "Books");
    await waitFor(() => expect(saves.length).toBeGreaterThan(0), { timeout: 2000 });
    // Only the one renamed is sent: the server keeps the other's name from
    // what it holds, not from this page's copy, which may be old.
    expect(saves[0].upsert).toEqual([expect.objectContaining({ id: "abs-a", name: "Books" })]);
    // Its limit is said before a long name is cut at it (#1173).
    const name = within(editorOf("Configure Books")).getByLabelText("Name");
    const hint = () => document.getElementById(name.getAttribute("aria-describedby")!.split(" ")[0])!.textContent;
    expect(hint()).toMatch(/^Up to 60 characters\./);
    expect(cards()).toEqual(["Books", "Audiobookshelf 2"]);
    // And that a pasted one was cut at it (#1159).
    await user.clear(name);
    await user.click(name);
    await user.paste("The audiobooks on the Raspberry Pi, the one in the hall cupboard");
    expect((name as HTMLInputElement).value).toBe("The audiobooks on the Raspberry Pi, the one in the hall cupb");
    expect(hint()).toBe("60 characters, the most a name takes: anything past them was left off.");
    // Only of one that was: sixty typed are all there (the review).
    await user.clear(name);
    await user.type(name, "x".repeat(60));
    expect(hint()).toMatch(/^Up to 60 characters\./);
  });

  // #1159: a second Mealie's Name field was blank under "Mealie", and
  // typing "Mealie" saved with the card still reading "Mealie 2".
  it("says what a second one is called, and why a name it shares is numbered", async () => {
    const user = userEvent.setup();
    const abs = (id: string) => integrationSchema.parse({ id, type: "audiobookshelf", url: `http://${id}.lan`, apiKey: SECRET_PLACEHOLDER });
    mount([abs("abs-a"), abs("abs-b")], <IntegrationsPage snapshot={[]} />);
    await user.click(screen.getByRole("button", { name: "Configure Audiobookshelf 2" }));
    const name = within(editorOf("Configure Audiobookshelf 2")).getByLabelText("Name") as HTMLInputElement;
    expect(name.placeholder).toBe("Audiobookshelf 2");
    const hint = () => document.getElementById(name.getAttribute("aria-describedby")!.split(" ")[0])!.textContent;
    await user.type(name, "Audiobookshelf");
    expect(hint()).toBe("Another integration is called Audiobookshelf, so this one shows as Audiobookshelf 2.");
    await user.clear(name);
    await user.type(name, "Books");
    expect(hint()).toMatch(/^Up to 60 characters\./);
  });

  it("saves a change by itself, and doesn't send an address that isn't one", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "Configure NAS" }));
    const editor = editorOf("Configure NAS");
    await user.type(within(editor).getByLabelText("Name"), " 2");
    await waitFor(() => expect(saves).toHaveLength(1), { timeout: 2000 });
    expect(saves[0].upsert![0]).toMatchObject({ id: "nas", name: "NAS 2" });
    await within(editor).findByText("Saved");

    const url = within(editor).getByLabelText("URL");
    await user.clear(url);
    await user.type(url, "nas.lan");
    within(editor).getByText("Not saved: The address has to start with http:// or https://.");
    await new Promise((r) => setTimeout(r, 800));
    expect(saves).toHaveLength(1);
  });

  it("turns a service's own alerts on from its Alerts section", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "Configure NAS" }));
    const editor = editorOf("Configure NAS");
    await user.click(within(editor).getByRole("tab", { name: /^Alerts/ }));
    await user.click(within(editor).getAllByRole("switch")[0]);
    await waitFor(() => expect(saves).toHaveLength(1), { timeout: 2000 });
    expect(saves[0].upsert![0].alertOn).toHaveLength(1);
    expect(within(editor).getByRole("tab", { name: /^Alerts/ }).textContent).toMatch(/1 of \d on/);
  });

  it("asks how long a download has to be stalled once that alert is on (#540)", async () => {
    const user = userEvent.setup();
    const qb = integrationSchema.parse({ id: "qb", type: "qbittorrent", name: "Downloads", url: "http://qb.lan", username: "u", password: SECRET_PLACEHOLDER });
    mount([qb, nas]);
    await user.click(screen.getByRole("button", { name: "Configure Downloads" }));
    const editor = editorOf("Configure Downloads");
    await user.click(within(editor).getByRole("tab", { name: /^Alerts/ }));
    // The time is only asked for a condition that is on.
    expect(within(editor).queryByRole("spinbutton")).toBeNull();
    await user.click(within(editor).getByRole("switch", { name: "A download stalls" }));
    const minutes = within(editor).getByRole("spinbutton", { name: "Stalled for (minutes)" }) as HTMLInputElement;
    expect(minutes.value).toBe("30");
    await waitFor(() => expect(saves).toHaveLength(1), { timeout: 2000 });
    // The type's own half hour isn't written into the config.
    expect(saves[0].upsert![0]).toMatchObject({ alertOn: ["stalled"] });
    expect("alertAfter" in saves[0].upsert![0]).toBe(false);

    await user.clear(minutes);
    await user.type(minutes, "45");
    await waitFor(() => expect(saves).toHaveLength(2), { timeout: 2000 });
    expect(saves[1].upsert![0].alertAfter).toEqual({ stalled: 45 });
  });

  it("asks how many requests may wait once that alert is on (#1443)", async () => {
    const user = userEvent.setup();
    const seerr = integrationSchema.parse({ id: "seerr", type: "seerr", url: "http://seerr.lan", apiKey: SECRET_PLACEHOLDER });
    mount([seerr]);
    await user.click(screen.getByRole("button", { name: "Configure Seerr" }));
    const editor = editorOf("Configure Seerr");
    await user.click(within(editor).getByRole("tab", { name: /^Alerts/ }));
    await user.click(within(editor).getByRole("switch", { name: "Requests pile up" }));
    const count = within(editor).getByRole("spinbutton", { name: "More than (requests)" }) as HTMLInputElement;
    expect(count.value).toBe("5");
    await user.clear(count);
    await user.type(count, "0");
    await waitFor(() => expect(saves.at(-1)?.upsert![0].alertOver).toEqual({ waiting: 0 }), { timeout: 2000 });
  });

  it("asks how long a lighter one's problem has to last, where one can pass by itself (#1162)", async () => {
    const user = userEvent.setup();
    const irc = integrationSchema.parse({ id: "irc", type: "autobrr", url: "http://autobrr.lan", apiKey: SECRET_PLACEHOLDER });
    const smart = integrationSchema.parse({ id: "smart", type: "scrutiny", url: "http://scrutiny.lan" });
    const first = mount([irc]);
    await user.click(screen.getByRole("button", { name: "Configure autobrr" }));
    const editor = editorOf("Configure autobrr");
    await user.click(within(editor).getByRole("tab", { name: /^Alerts/ }));
    await user.click(within(editor).getByRole("switch", { name: "autobrr reports a problem" }));
    const minutes = within(editor).getByRole("spinbutton", { name: "Alert after (minutes)" }) as HTMLInputElement;
    expect(minutes.value).toBe("2");
    await user.clear(minutes);
    await user.type(minutes, "10");
    await waitFor(() => expect(saves.at(-1)?.upsert![0].alertAfter).toEqual({ health: 10 }), { timeout: 2000 });
    first.unmount();
    mount([smart]);
    await user.click(screen.getByRole("button", { name: "Configure Scrutiny" }));
    const other = editorOf("Configure Scrutiny");
    await user.click(within(other).getByRole("tab", { name: /^Alerts/ }));
    await user.click(within(other).getByRole("switch", { name: "Scrutiny reports a problem" }));
    expect(within(other).queryByRole("spinbutton")).toBeNull();
  });

  it("says when Sonarr's inbound webhook already passes on its health issues (#540)", async () => {
    const user = userEvent.setup();
    const open = async () => {
      await user.click(screen.getByRole("button", { name: "Configure Sonarr 4K" }));
      const editor = editorOf("Configure Sonarr 4K");
      await user.click(within(editor).getByRole("tab", { name: /^Alerts/ }));
      return editor;
    };
    const plain = mount();
    const editor = await open();
    within(editor).getByRole("switch", { name: "A health check fails" });
    expect(within(editor).queryByText(/hear of the same thing twice/)).toBeNull();
    plain.unmount();

    const relayed = configSchema.parse({ settings: { webhooks: { enabled: true, sonarr: { enabled: true, token: "t" } } } });
    render(
      <AdminShell
        initial={{
          apps: [],
          bookmarks: [],
          settings: relayed.settings,
          widgets: relayed.widgets,
          boards: relayed.boards,
          groups: [],
          integrations: [sonarr, nas],
          themes: [],
          twoFactorEnabled: false,
        }}
        account={{ id: "admin", name: "Admin" }}
      >
        <IntegrationsPage snapshot={SNAPSHOT} />
      </AdminShell>
    );
    const warned = await open();
    within(warned).getByText(/hear of the same thing twice/);
    expect(within(warned).getByRole("link", { name: "inbound webhook" }).getAttribute("href")).toBe("/admin/webhooks");
    // The switch is still the admin's to turn on, and starts off.
    expect((within(warned).getByRole("switch", { name: "A health check fails" }) as HTMLInputElement).checked).toBe(false);
  });

  // Each integration has had a webhook of its own since #801, and the note
  // went by the one its type had before, so it never showed.
  it("goes by the integration's own inbound webhook", async () => {
    const user = userEvent.setup();
    const own = { ...sonarr, webhook: { enabled: true, token: SECRET_PLACEHOLDER, url: "" } };
    const on = configSchema.parse({ settings: { webhooks: { enabled: true } } });
    render(
      <AdminShell
        initial={{ apps: [], bookmarks: [], settings: on.settings, widgets: on.widgets, boards: on.boards, groups: [], integrations: [own, nas], themes: [], twoFactorEnabled: false }}
        account={{ id: "admin", name: "Admin" }}
      >
        <IntegrationsPage snapshot={SNAPSHOT} />
      </AdminShell>
    );
    await user.click(screen.getByRole("button", { name: "Configure Sonarr 4K" }));
    const editor = editorOf("Configure Sonarr 4K");
    await user.click(within(editor).getByRole("tab", { name: /^Alerts/ }));
    within(editor).getByText(/hear of the same thing twice/);
  });

  it("lets a Gluetun say which qBittorrent runs behind it (#205)", async () => {
    const user = userEvent.setup();
    const vpn = integrationSchema.parse({ id: "vpn", type: "gluetun", name: "VPN", url: "http://gluetun.lan:8000" });
    const qb = (id: string, name: string) =>
      integrationSchema.parse({ id, type: "qbittorrent", name, url: `http://${id}.lan`, username: "u", password: SECRET_PLACEHOLDER });
    mount([vpn, qb("qb", "Downloads"), qb("qb-2", "Seedbox")]);
    await user.click(screen.getByRole("button", { name: "Configure VPN" }));
    const editor = editorOf("Configure VPN");
    // The field's hint is part of its label.
    const behind = within(editor).getByRole("combobox", { name: /^qBittorrent behind it/ }) as HTMLSelectElement;
    // Nothing chosen yet: the first qBittorrent is the one in effect.
    expect(behind.value).toBe("qb");
    expect([...behind.options].map((o) => o.textContent)).toEqual(["Downloads", "Seedbox", "None"]);
    // A key is optional for a Gluetun that answers without one.
    within(editor).getByText(/Leave blank for a Gluetun that answers without one/);

    await user.selectOptions(behind, "qb-2");
    await waitFor(() => expect(saves).toHaveLength(1), { timeout: 2000 });
    expect(saves[0].upsert![0].guards).toBe("qb-2");
    await user.selectOptions(behind, "");
    await waitFor(() => expect(saves).toHaveLength(2), { timeout: 2000 });
    expect(saves[1].upsert![0].guards).toBe(false);
    expect(behind.value).toBe("");
  });

  // #1164: saved on a pause, a new address asked "Confirm it's you" before
  // it was finished, and the keyboard went to the password.
  it("saves a new address when it's done, not on a pause, and a rename as ever", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "Configure Sonarr 4K" }));
    const editor = editorOf("Configure Sonarr 4K");
    const url = within(editor).getByLabelText("URL");
    await user.clear(url);
    await user.type(url, "http://sonarr.home:8989");
    await new Promise((r) => setTimeout(r, 1000));
    expect(saves).toHaveLength(0);
    expect(document.activeElement).toBe(url);
    expect(within(editor).getByText("With a new address, this saves when you press Save now or Close.").getAttribute("role")).toBe("status");
    // Ctrl+S saves it, the key left as it was.
    await user.keyboard("{Control>}s{/Control}");
    await waitFor(() => expect(saves.at(-1)?.upsert?.[0]).toMatchObject({ id: "sonarr-4k", url: "http://sonarr.home:8989", apiKey: SECRET_PLACEHOLDER }));
    // Once it's saved, a rename saves on a pause again.
    await user.type(within(editor).getByLabelText("Name"), " B");
    await waitFor(() => expect(saves.at(-1)?.upsert?.[0].name).toBe("Sonarr 4K B"), { timeout: 2000 });
    expect(saves).toHaveLength(2);
  });

  // #1164's review: the server asks to confirm the certificate switch too,
  // so on a pause it took the keyboard from a rename typed after it.
  it("holds a changed certificate switch until it's saved, and a rename typed after it", async () => {
    const user = userEvent.setup();
    const pve = integrationSchema.parse({ id: "pve", type: "proxmox", name: "Lab", url: "https://pve.lan:8006", apiKey: SECRET_PLACEHOLDER });
    mount([pve]);
    await user.click(screen.getByRole("button", { name: "Configure Lab" }));
    const lab = editorOf("Configure Lab");
    await user.click(within(lab).getByRole("switch", { name: /^Allow self-signed certificate/ }));
    await user.type(within(lab).getByLabelText("Name"), " B");
    await new Promise((r) => setTimeout(r, 1000));
    expect(saves).toHaveLength(0);
    expect(within(lab).getByText("With a new certificate setting, this saves when you press Save now or Close.")).toBeTruthy();
    await user.click(within(lab).getByRole("button", { name: "Save now" }));
    await waitFor(() => expect(saves.at(-1)?.upsert?.[0]).toMatchObject({ allowInsecureTls: true, name: "Lab B" }), { timeout: 2000 });
  });

  it("asks a TrueNAS for the user its key belongs to, saved with it (#230)", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "Configure NAS" }));
    const editor = editorOf("Configure NAS");
    // The field's hint is part of its label.
    const field = within(editor).getByRole("textbox", { name: /^Key's user/ });
    await user.type(field, "truenas_admin");
    // Saved when it's done (#1164).
    // Not "a new key's user", a possessive (#1164's review).
    expect(within(editor).getByText("With a new user, this saves when you press Save now or Close.")).toBeTruthy();
    await user.click(within(editor).getByRole("button", { name: "Save now" }));
    await waitFor(() => expect(saves.at(-1)?.upsert?.[0].username).toBe("truenas_admin"), { timeout: 2000 });
  });

  // #651: Proxmox VE shows a token's ID before its secret, and so does its
  // form; TrueNAS's keeps its key first.
  it("asks Proxmox VE for its token's ID, then its secret, and leaves TrueNAS's order", async () => {
    const user = userEvent.setup();
    const pve = integrationSchema.parse({ id: "pve", type: "proxmox", name: "Lab", url: "https://pve.lan:8006", apiKey: SECRET_PLACEHOLDER });
    mount([sonarr, nas, pve]);
    const before = (a: HTMLElement, b: HTMLElement) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    await user.click(screen.getByRole("button", { name: "Configure Lab" }));
    const lab = editorOf("Configure Lab");
    const id = within(lab).getByRole("textbox", { name: /^Token ID/ });
    expect(before(id, within(lab).getByLabelText(/^Token secret/))).toBe(true);
    await user.type(id, "root@pam!ctrlcenter");
    expect(within(lab).getByText("With a new token ID, this saves when you press Save now or Close.")).toBeTruthy();
    await user.click(within(lab).getByRole("button", { name: "Save now" }));
    await waitFor(() => expect(saves.at(-1)?.upsert?.[0].username).toBe("root@pam!ctrlcenter"), { timeout: 2000 });
    // Its own certificate's hint, as the Help says it (#651's try-out).
    expect(within(lab).getByText(/Proxmox VE makes its own certificate when it's installed: turn this on unless/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Configure NAS" }));
    const truenas = editorOf("Configure NAS");
    expect(before(within(truenas).getByLabelText(/^API key/), within(truenas).getByRole("textbox", { name: /^Key's user/ }))).toBe(true);
  });

  it("asks a Docker host for no credentials, only where its ports are reached (#650)", async () => {
    const user = userEvent.setup();
    const docker = integrationSchema.parse({ id: "box", type: "docker", name: "Compose box", url: "http://socket-proxy:2375" });
    mount([sonarr, nas, docker]);
    await user.click(screen.getByRole("button", { name: "Configure Compose box" }));
    const editor = editorOf("Configure Compose box");
    expect(within(editor).queryByLabelText(/API key|Password/)).toBeNull();
    expect(within(editor).queryByText(/stored encrypted/)).toBeNull();
    // What the proxy needs, and never POST=1.
    expect(within(editor).getByText(/CONTAINERS=1/).textContent).toMatch(/Never POST=1/);
    await user.type(within(editor).getByRole("textbox", { name: /^Address of its published ports/ }), "192.168.1.10");
    await waitFor(() => expect(saves.at(-1)?.upsert?.[0].portsHost).toBe("192.168.1.10"), { timeout: 2000 });
  });

  // The save asks to confirm it, so it waits rather than asking mid-typing.
  it("holds an address that names a variable until Save now, and saves a plain one on a pause (#1483)", async () => {
    const user = userEvent.setup();
    const docker = integrationSchema.parse({ id: "box", type: "docker", name: "Compose box", url: "http://socket-proxy:2375" });
    mount([sonarr, nas, docker]);
    await user.click(screen.getByRole("button", { name: "Configure Compose box" }));
    const box = editorOf("Configure Compose box");
    const ports = within(box).getByRole("textbox", { name: /^Address of its published ports/ });
    await user.click(ports);
    await user.paste("${DOCKER_HOST_IP}");
    expect(within(box).getByText("With a new address for its ports, this saves when you press Save now or Close.")).toBeTruthy();
    await user.click(within(box).getByRole("button", { name: "Save now" }));
    await waitFor(() => expect(saves.at(-1)?.upsert?.[0].portsHost).toBe("${DOCKER_HOST_IP}"), { timeout: 2000 });
    await user.click(screen.getByRole("button", { name: "Configure NAS" }));
    const truenas = editorOf("Configure NAS");
    await user.click(within(truenas).getByRole("textbox", { name: /^Address to open/ }));
    await user.paste("${NAS_URL}");
    expect(within(truenas).getByText("With a new address to open, this saves when you press Save now or Close.")).toBeTruthy();
    await user.clear(within(truenas).getByRole("textbox", { name: /^Address to open/ }));
    await user.paste("https://nas.example.com");
    await waitFor(() => expect(saves.at(-1)?.upsert?.[0].openUrl).toBe("https://nas.example.com"), { timeout: 2000 });
  });

  it("asks no user of a type whose key is all it signs in with", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "Configure Sonarr 4K" }));
    expect(within(editorOf("Configure Sonarr 4K")).queryByRole("textbox", { name: /^Key's user/ })).toBeNull();
  });

  it("offers no such choice to a type that guards nothing", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "Configure NAS" }));
    expect(within(editorOf("Configure NAS")).queryByRole("combobox", { name: /behind it/ })).toBeNull();
  });

  it("disconnects after asking, and takes the card away", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "Configure Sonarr 4K" }));
    await user.click(within(editorOf("Configure Sonarr 4K")).getByRole("button", { name: "Disconnect" }));
    await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Disconnect" }));
    await screen.findByText("Sonarr 4K disconnected");
    expect(saves).toEqual([{ remove: ["sonarr-4k"] }]);
    expect(cards()).toEqual(["NAS"]);
    expect(screen.queryByRole("region", { name: "Configure Sonarr 4K" })).toBeNull();
  });

  // #1231
  it("says an app's card loses its figures with it", async () => {
    const user = userEvent.setup();
    const { apps } = configSchema.parse({ apps: [{ id: "series", name: "Series", url: "http://sonarr.lan", integration: "sonarr-4k" }] });
    mount(undefined, undefined, apps);
    const asked = async (name: string) => {
      await user.click(screen.getByRole("button", { name: `Configure ${name}` }));
      await user.click(within(editorOf(`Configure ${name}`)).getByRole("button", { name: "Disconnect" }));
      const text = screen.getByRole("alertdialog").textContent;
      await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Cancel" }));
      return text;
    };
    expect(await asked("Sonarr 4K")).toContain("Its figures go from your apps' cards.");
    expect(await asked("NAS")).not.toContain("figures");
  });
});

// #1529. The service is asked about a key as ever; these are the save's answers.
describe("Integrations: one changed elsewhere while its editor is open", () => {
  const marked = (over: Partial<MarkedIntegration>, mark = "a"): MarkedIntegration => ({ ...nas, ...over, marks: { apiKey: mark } });
  let respond: (body: { upsert: MarkedIntegration[]; was: MarkedIntegration[] }) => Response;
  // Kept as the server would, a key by its placeholder.
  const keep = (over: Partial<MarkedIntegration> = {}, mark = "a") => (body: { upsert: MarkedIntegration[] }) => Response.json({ ok: true, now: [marked({ ...body.upsert[0], apiKey: body.upsert[0].apiKey && SECRET_PLACEHOLDER, ...over }, mark)] });
  const open = async () => {
    const user = userEvent.setup();
    mount([sonarr, marked({})]);
    const fetched = globalThis.fetch;
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      const res = await fetched(url, init);
      return url === "/api/integrations" ? respond(JSON.parse(String(init?.body))) : url === "/api/monitor/test" ? Response.json({ ok: true }) : res;
    });
    await user.click(screen.getByRole("button", { name: "Configure NAS" }));
    return { user, editor: editorOf("Configure NAS") };
  };
  const field = (editor: HTMLElement, label: string | RegExp) => within(editor).getByLabelText<HTMLInputElement>(label);
  const save = (user: ReturnType<typeof userEvent.setup>, editor: HTMLElement) => user.click(within(editor).getByRole("button", { name: "Save now" }));
  const sent = () => saves as { upsert: MarkedIntegration[]; was: MarkedIntegration[] }[];

  it("takes in what was changed there with a save, and sends a key typed here once", async () => {
    respond = keep({ url: "https://nas.example" }, "b");
    const { user, editor } = await open();
    await user.type(field(editor, /^API key/), "new-key");
    await save(user, editor);
    await within(editor).findByText("Saved. This was changed elsewhere too, and that change is here now");
    expect(editor.querySelector<HTMLInputElement>('[data-field="address"]')!.value).toBe("https://nas.example");
    respond = keep({}, "b");
    await user.type(field(editor, "Name"), " box");
    await waitFor(() => expect(saves).toHaveLength(2), { timeout: 2000 });
    expect(sent()[1]).toMatchObject({ upsert: [{ name: "NAS box", url: "https://nas.example", apiKey: SECRET_PLACEHOLDER }], was: [{ name: "NAS", url: "https://nas.example", marks: { apiKey: "b" } }] });
    expect(JSON.stringify(sent()[1])).not.toContain("new-key");
  });

  it("says a key was changed there and here, and no more of either", async () => {
    const theirs = marked({ name: "Storage" }, "b");
    respond = () => Response.json({ error: "Changed elsewhere", changed: ["signIn"], now: theirs }, { status: 409 });
    const { user, editor } = await open();
    await user.type(field(editor, /^API key/), "new-key");
    await save(user, editor);
    const alert = await within(editor).findByRole("alert");
    expect(alert.textContent).toBe("Storage was changed elsewhere meanwhile, and both changes can't be kept. Yours isn't saved yet.Sign-inNewer:No user · a new key, saved thereYours:No user · the key typed here");
    respond = keep({ name: "Storage" }, "c");
    await user.click(within(editor).getByRole("button", { name: "Keep mine" }));
    await waitFor(() => expect(saves).toHaveLength(2));
    expect(sent()[1]).toMatchObject({ upsert: [{ name: "Storage", apiKey: "new-key" }], was: [{ name: "Storage", apiKey: SECRET_PLACEHOLDER, marks: { apiKey: "b" } }] });
    await within(editor).findByText("Saved");
    expect(cards()).toContain("Storage");
  });

  it("asks once about a key the service refused, saved anyway", async () => {
    respond = () => Response.json({ error: "Changed elsewhere", changed: ["signIn"], now: marked({}, "b") }, { status: 409 });
    const { user, editor } = await open();
    const fetched = globalThis.fetch;
    const checks: string[] = [];
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      if (url !== "/api/monitor/test") return fetched(url, init);
      checks.push(url);
      return Response.json({ ok: false, error: "Sign-in refused" });
    });
    await user.type(field(editor, /^API key/), "new-key");
    await save(user, editor);
    await user.click(await within(editor).findByRole("button", { name: "Save it anyway" }));
    respond = keep({}, "c");
    await user.click(await within(editor).findByRole("button", { name: "Keep mine" }));
    await within(editor).findByText("Saved");
    expect([checks.length, sent().at(-1)?.upsert[0].apiKey]).toEqual([1, "new-key"]);
    expect(within(editor).queryByRole("alert")).toBeNull();
  });

  it("goes back to the key there when that's shown", async () => {
    respond = () => Response.json({ error: "Changed elsewhere", changed: ["signIn"], now: marked({}, "b") }, { status: 409 });
    const { user, editor } = await open();
    await user.type(field(editor, /^API key/), "new-key");
    await save(user, editor);
    await user.click(await within(editor).findByRole("button", { name: "Show the newer one" }));
    expect([field(editor, /^API key/).value, field(editor, /^API key/).placeholder]).toEqual(["", "Stored. Type to replace it"]);
    await user.click(editor.querySelector("[data-editor-leave]")!);
    expect(saves).toHaveLength(1);
  });

  it("offers to add one that was deleted again, and says its key is gone", async () => {
    respond = () => Response.json({ error: "Not found" }, { status: 404 });
    const { user, editor } = await open();
    await user.type(field(editor, "Name"), " box");
    const alert = await within(editor).findByRole("alert", {}, { timeout: 2000 });
    expect(alert.textContent).toBe("NAS was deleted elsewhere meanwhile, so your change isn't saved. Its key went with it: once it's added again, type that in.");
    respond = (body) => Response.json({ ok: true, now: [{ ...body.upsert[0], marks: {} }] });
    await user.click(within(editor).getByRole("button", { name: "Add it again" }));
    await within(editor).findByText("Saved");
    expect(sent()[1]).toMatchObject({ upsert: [{ id: "nas", name: "NAS box", url: "https://nas.lan", apiKey: "" }], was: [] });
    // Nothing's stored any more, and the field says so.
    expect(field(editor, /^API key/).placeholder).toBe("");
    expect(cards()).toContain("NAS box");
  });

  it("takes its card away when it's left deleted", async () => {
    respond = () => Response.json({ error: "Not found" }, { status: 404 });
    const { user, editor } = await open();
    await user.type(field(editor, "Name"), " box");
    await user.click(await within(editor).findByRole("button", { name: "Leave it deleted" }, { timeout: 2000 }));
    expect(cards()).toEqual(["Sonarr 4K"]);
    expect(saves).toHaveLength(1);
  });
});

describe("Integrations: connecting (#586)", () => {
  // #1505: it opened as "New AdGuard Home", the first not connected.
  it("chooses no service until someone does, and asks for nothing else till then", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "Connect a service" }));
    const editor = editorOf("Connect a service");
    expect(within(editor).getByRole("heading").textContent).toBe("New service");
    expect(document.activeElement).toBe(serviceBox(editor));
    expect(serviceBox(editor).value).toBe("");
    expect(within(editor).queryAllByRole("textbox", { hidden: true })).toHaveLength(0);
    expect(within(editor).getAllByRole("tab").map((t) => t.textContent)).toEqual(["ConnectionNo service chosen"]);
    expect(within(editor).queryByRole("button", { name: "Test connection" })).toBeNull();
    await user.click(within(editor).getByRole("button", { name: "Connect" }));
    within(editor).getByText("Choose a service first.");
    // Enter chooses nothing by itself either.
    await user.type(serviceBox(editor), "{Enter}");
    expect(within(editor).queryByLabelText("Name")).toBeNull();
    expect(saves).toEqual([]);

    // Chosen, the keyboard stays where it is, and the form is there.
    await choose(user, editor, "portainer");
    expect(document.activeElement).toBe(serviceBox(editor));
    expect(serviceBox(editor).value).toBe("Portainer");
    expect(within(editor).getByRole("heading").textContent).toBe("New Portainer");
    // Another one chosen keeps what goes for any of them.
    await user.type(within(editor).getByLabelText("Name"), "Tower");
    await user.type(within(editor).getByLabelText("URL"), "http://tower.lan");
    await choose(user, editor, "sonarr");
    expect(within(editor).getByLabelText<HTMLInputElement>("Name").value).toBe("Tower");
    expect(within(editor).getByLabelText<HTMLInputElement>("URL").value).toBe("http://tower.lan");
  });

  it("closes an unchosen one on Escape, once what was typed is gone", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "Connect a service" }));
    await user.type(serviceBox(editorOf("Connect a service")), "grocy{Escape}");
    expect(serviceBox(editorOf("Connect a service")).value).toBe("");
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("region", { name: "Connect a service" })).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Connect a service" }));
  });

  // The search's Connect a service, by the name of one (#1505).
  it("opens with the service the address names, or with none", async () => {
    window.history.replaceState(null, "", "/admin/integrations?add=jellyfin");
    const { unmount } = mount(undefined, <IntegrationsPage snapshot={SNAPSHOT} add="jellyfin" />);
    expect(serviceBox(await screen.findByRole("region", { name: "Connect a service" })).value).toBe("Jellyfin");
    unmount();
    window.history.replaceState(null, "", "/admin/integrations?add=1");
    mount(undefined, <IntegrationsPage snapshot={SNAPSHOT} add="1" />);
    expect(serviceBox(await screen.findByRole("region", { name: "Connect a service" })).value).toBe("");
  });

  it("makes an API card for a service that isn't listed, and goes to its settings", async () => {
    const user = userEvent.setup();
    const sent: { url: string; body: unknown }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/monitor") return Response.json(SNAPSHOT);
        if ((init?.method ?? "GET") === "GET") return Response.json({});
        sent.push({ url, body: JSON.parse(String(init?.body ?? "{}")) });
        return url === "/api/widgets" ? Response.json(newInstance("api", "api-ab12cd34"), { status: 201 }) : Response.json({ ok: true });
      })
    );
    mount();
    await user.click(screen.getByRole("button", { name: "Connect a service" }));
    const editor = editorOf("Connect a service");
    await user.type(serviceBox(editor), "grocy");
    expect(sent).toEqual([]);
    await user.click(within(editor).getByRole("button", { name: "Show a figure from its API" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/admin/boards?edit=api-ab12cd34"));
    expect(sent[0]).toEqual({ url: "/api/widgets", body: { type: "api" } });
    await waitFor(() => expect(sent.filter((s) => s.url === "/api/boards")).toHaveLength(1), { timeout: 2000 });
    const board = (sent.find((s) => s.url === "/api/boards")!.body as { upsert: { layout: { sections: { widget: string; hidden?: boolean }[] } }[] }).upsert[0];
    expect(board.layout.sections.at(-1)).toMatchObject({ widget: "api-ab12cd34", hidden: false });
  });

  it("asks before it leaves something typed for another service, and makes no card then", async () => {
    const user = userEvent.setup();
    mount();
    await connectOne(user, "Portainer");
    const editor = editorOf("Connect a service");
    await user.type(within(editor).getByLabelText("URL"), "https://portainer.lan");
    await user.clear(serviceBox(editor));
    await user.type(serviceBox(editor), "grocy");
    await user.click(within(editor).getByRole("button", { name: "Show a figure from its API" }));
    within(editor).getByRole("button", { name: "Keep editing" });
    expect(vi.mocked(fetch).mock.calls.some(([url]) => url === "/api/widgets")).toBe(false);
    expect(push).not.toHaveBeenCalled();
  });

  it("adds the service chosen once it has an address", async () => {
    const user = userEvent.setup();
    mount();
    await connectOne(user, "Portainer");
    const editor = editorOf("Connect a service");

    // It needs an address before it can be connected, and nothing is sent
    // until Connect.
    await user.click(within(editor).getByRole("button", { name: "Connect" }));
    within(editor).getByText("It needs the service's address.");
    await user.type(within(editor).getByLabelText("URL"), "https://portainer.lan:9443");
    await user.type(within(editor).getByLabelText(/^API key/), "ptr_123");
    expect(saves).toHaveLength(0);
    await user.click(within(editor).getByRole("button", { name: "Connect" }));
    await screen.findByText("Portainer connected");
    // Its id is its type's while that is free.
    expect(saves).toEqual([{ upsert: [expect.objectContaining({ id: "portainer", type: "portainer", url: "https://portainer.lan:9443", apiKey: "ptr_123" })], was: [] }]);
    expect(cards()).toEqual(["NAS", "Portainer", "Sonarr 4K"]);
  });

  // #881: Connect a service opened its form under every card, and closing it
  // left the keyboard nowhere; Enter in its address didn't connect.
  it("opens Connect a service's form under its button, adds on Enter, and gives the button back the keyboard", async () => {
    const user = userEvent.setup();
    mount();
    const button = screen.getByRole("button", { name: "Connect a service" });
    await user.click(button);
    const editor = editorOf("Connect a service");
    const firstCard = document.querySelector("[data-card]")!;
    expect(editor.compareDocumentPosition(firstCard) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // Another service chosen, with nothing typed: Escape asks nothing.
    await choose(user, editor, "sonarr");
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("region", { name: "Connect a service" })).toBeNull();
    expect(document.activeElement).toBe(button);

    await connectOne(user, "sonarr");
    const again = editorOf("Connect a service");
    await user.type(within(again).getByLabelText("URL"), "https://sonarr.lan{Enter}");
    // Enter tried to connect: the form says what it still needs, or it's added.
    await waitFor(() => expect(saves.length > 0 || within(again).queryByText(/It needs/) !== null).toBe(true));
    expect(screen.queryByRole("region", { name: "Connect a service" })).toBeNull();
  });

  // #1474: it was only in the settings of one already here, so the first
  // Open on a new one's page led to an address a browser can't reach.
  it("asks where a new one opens, when its address is a container's and no app is there for it", async () => {
    const user = userEvent.setup();
    mount([nas], undefined, configSchema.parse({ apps: [{ id: "radarr", name: "Radarr", url: "https://radarr.example.com" }] }).apps);
    await user.click(screen.getByRole("button", { name: "Connect a service" }));
    const editor = editorOf("Connect a service");
    const opens = () => within(editor).queryByRole("textbox", { name: /^Address to open/ });
    await choose(user, editor, "sonarr");
    expect(opens()).toBeNull();
    await user.type(within(editor).getByLabelText("URL"), "http://sonarr:8989");
    await user.type(opens()!, "https://tv.example.com");
    // One that's filled in stays, wherever the service is.
    await user.clear(within(editor).getByLabelText("URL"));
    await user.type(within(editor).getByLabelText("URL"), "http://192.168.1.9:8989");
    expect((opens() as HTMLInputElement).value).toBe("https://tv.example.com");
    await user.clear(opens()!);
    expect(opens()).toBeNull();
    // Radarr's app is where its Open leads.
    await choose(user, editor, "radarr");
    await user.clear(within(editor).getByLabelText("URL"));
    await user.type(within(editor).getByLabelText("URL"), "http://radarr:7878");
    expect(opens()).toBeNull();
  });

  // Its try-out: with no port typed, as Gotify's container listens on 80, it
  // wasn't asked, and Open led to a name the browser may not reach.
  it("asks it of a container's name with no port, once that's typed, and not of a host the browser reaches", async () => {
    const user = userEvent.setup();
    mount([nas], undefined, configSchema.parse({ apps: [{ id: "portainer", name: "Portainer", url: "http://tower:9000" }] }).apps);
    await user.click(screen.getByRole("button", { name: "Connect a service" }));
    const editor = editorOf("Connect a service");
    const opens = () => within(editor).queryByRole("textbox", { name: /^Address to open/ });
    await choose(user, editor, "gotify");
    const url = within(editor).getByLabelText("URL");
    await user.type(url, "http://gotify");
    expect(opens()).toBeNull();
    await waitFor(() => expect(opens()).not.toBeNull(), { timeout: 2000 });
    expect(within(editor).getByText(/Empty opens http:\/\/gotify, which your browser may not reach/)).toBeTruthy();
    // Typed on into a name of the network's own, it isn't.
    await user.type(url, ".lan");
    expect(opens()).toBeNull();
    // An app opens on this one.
    await user.clear(url);
    await user.type(url, "http://tower:8070");
    expect(opens()).toBeNull();
  });

  // #1159: Escape closed the panel only from inside it, not from the
  // button that opened it, where the keyboard stays.
  it("closes Connect a service on Escape from the button that opened it", async () => {
    const user = userEvent.setup();
    mount();
    const button = screen.getByRole("button", { name: "Connect a service" });
    await user.click(button);
    editorOf("Connect a service");
    button.focus();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("region", { name: "Connect a service" })).toBeNull();
  });

  it("links to the service's documentation page once a service is picked (#860)", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "Connect a service" }));
    const editor = editorOf("Connect a service");
    await choose(user, editor, "adguard");
    const first = within(editor).getByRole("link", { name: /^How to connect / });
    expect(first.getAttribute("href")).toBe("https://boostctrl.github.io/ctrlcenter/integrations/adguard/");

    // It follows the picker: another service, another page.
    await choose(user, editor, "sonarr");
    expect(within(editor).getByRole("link", { name: /^How to connect Sonarr\s*\(opens in a new tab\)$/ }).getAttribute("href")).toBe(
      "https://boostctrl.github.io/ctrlcenter/integrations/sonarr/"
    );
  });

  it("puts its tile on a board from the Dashboard section, making the tile the first time (#588)", async () => {
    const user = userEvent.setup();
    const sent: { url: string; method: string; body: Record<string, unknown> }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        const method = init?.method ?? "GET";
        if (url === "/api/monitor") return Response.json(SNAPSHOT);
        if (method === "GET") return Response.json({});
        sent.push({ url, method, body: JSON.parse(String(init?.body ?? "{}")) });
        if (url === "/api/widgets" && method === "POST") {
          return Response.json({ id: "integration-ab12cd34", type: "integration", integration: "nas", view: "glance", visibility: "admin" }, { status: 201 });
        }
        return Response.json({ ok: true });
      })
    );
    mount();
    await user.click(screen.getByRole("button", { name: "Configure NAS" }));
    const editor = editorOf("Configure NAS");
    await user.click(within(editor).getByRole("tab", { name: /^Page and tile/ }));
    const onHome = within(editor).getByRole("switch", { name: "Show on the Home board" }) as HTMLInputElement;
    expect(onHome.checked).toBe(false);
    await user.click(onHome);
    // The switch reads on at once, and a second press of another board waits
    // for the same tile. It's made for this integration in one request, so
    // leaving the page never leaves one that's for none (#1186).
    expect(onHome.checked).toBe(true);
    await waitFor(() => expect(sent.find((s) => s.url === "/api/widgets")?.body).toEqual({ type: "integration", integration: "nas" }));
    expect(sent.filter((s) => s.url.startsWith("/api/widgets/"))).toEqual([]);
    // Then it joins the end of the board, saved with the boards.
    await waitFor(() => expect(sent.filter((s) => s.url === "/api/boards")).toHaveLength(1), { timeout: 2000 });
    const board = (sent.find((s) => s.url === "/api/boards")!.body as { upsert: { id: string; layout: { sections: { widget: string; hidden?: boolean }[] } }[] }).upsert[0];
    expect(board.layout.sections.at(-1)).toMatchObject({ widget: "integration-ab12cd34", hidden: false });
    expect((within(editor).getByRole("switch", { name: "Show on the Home board" }) as HTMLInputElement).checked).toBe(true);
    expect(within(editor).getByRole("tab", { name: /^Page and tile/ }).textContent).toContain("On Home");
    // Off again hides the tile there; the tile itself stays.
    await user.click(within(editor).getByRole("switch", { name: "Show on the Home board" }));
    await waitFor(() => expect(sent.filter((s) => s.url === "/api/boards")).toHaveLength(2), { timeout: 2000 });
    expect(sent.filter((s) => s.method === "DELETE")).toHaveLength(0);
    expect(sent.filter((s) => s.url === "/api/widgets" && s.method === "POST")).toHaveLength(1);
  });

  // #916: Immich has nothing to alert on, which nothing said.
  it("says when a lighter one has no alerts to set", async () => {
    const user = userEvent.setup();
    mount([integrationSchema.parse({ id: "immich", type: "immich", url: "http://photos.lan" })], <IntegrationsPage snapshot={[]} />);
    await user.click(screen.getByRole("button", { name: "Configure Immich" }));
    const editor = editorOf("Configure Immich");
    expect(within(editor).getAllByRole("tab").map((t) => t.textContent)).toEqual(["Connectionphotos.lan", "AlertsNone to set", "Page and tileOn no board"]);
    await user.click(within(editor).getByRole("tab", { name: /^Alerts/ }));
    expect(within(editor).getByText(/Immich reports nothing here to alert on/)).toBeTruthy();
    // As tall as its hint or the tabs beside it, not a set height over an
    // empty stretch.
    expect(within(editor).getByRole("tabpanel").className).not.toMatch(/min-h-/);
  });

  it("says how many of each are connected (#916)", async () => {
    const user = userEvent.setup();
    mount([integrationSchema.parse({ id: "adguard", type: "adguard", url: "http://adguard.lan" })], <IntegrationsPage snapshot={[]} />);
    await user.click(screen.getByRole("button", { name: "Connect a service" }));
    const editor = within(editorOf("Connect a service"));
    expect(editor.getByRole("option", { name: "AdGuard Home DNS filtering · 1 connected" })).toBeTruthy();
    expect(editor.getByRole("option", { name: "Pi-hole Network ad blocking" })).toBeTruthy();
  });

  it("gives a second one of a type an id of its own", async () => {
    const user = userEvent.setup();
    mount([integrationSchema.parse({ id: "sonarr", type: "sonarr", url: "http://sonarr.lan" })], <IntegrationsPage snapshot={[]} />);
    await user.click(screen.getByRole("button", { name: "Connect a service" }));
    const editor = editorOf("Connect a service");
    await choose(user, editor, "sonarr");
    await user.type(within(editor).getByLabelText("URL"), "http://sonarr-4k.lan");
    await user.click(within(editor).getByRole("button", { name: "Connect" }));
    await waitFor(() => expect(saves).toHaveLength(1));
    expect(saves[0].upsert![0].id).toMatch(/^sonarr-[a-z0-9]{6}$/);
  });
});

describe("Integrations: connecting a service found on a server (#543)", () => {
  const radarr = { type: "radarr" as const, url: "http://docker.lan:7878", name: "" };

  it("opens a new one filled in, and adds it only once the connection check passes", async () => {
    const user = userEvent.setup();
    let answer: { ok: boolean; error?: string } = { ok: false, error: "Invalid API key" };
    const probes: Record<string, unknown>[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/integrations" && init?.method === "PUT") saves.push(JSON.parse(String(init.body)));
        if (url === "/api/monitor") return Response.json(SNAPSHOT);
        if (url === "/api/monitor/test") {
          probes.push(JSON.parse(String(init?.body)));
          return Response.json(answer);
        }
        return Response.json({ ok: true });
      })
    );
    mount(undefined, <IntegrationsPage snapshot={SNAPSHOT} connect={radarr} />);
    const editor = await screen.findByRole("region", { name: "Connect a service" });
    expect(serviceBox(editor).value).toBe("Radarr");
    expect(within(editor).getByLabelText<HTMLInputElement>("URL").value).toBe("http://docker.lan:7878");

    // Without the key, the check says why, and nothing is saved.
    await user.click(within(editor).getByRole("button", { name: "Connect" }));
    await within(editor).findByText(/the connection check didn't pass: Invalid API key/);
    expect(saves).toHaveLength(0);

    await user.type(within(editor).getByLabelText(/^API key/), "rad_123");
    answer = { ok: true };
    await user.click(within(editor).getByRole("button", { name: "Connect" }));
    await screen.findByText("Radarr connected");
    expect(probes.at(-1)).toMatchObject({ service: "radarr", url: "http://docker.lan:7878", apiKey: "rad_123" });
    expect(saves).toEqual([{ upsert: [expect.objectContaining({ id: "radarr", type: "radarr", url: "http://docker.lan:7878" })], was: [] }]);
  });

  // #658: the check refusing says nothing of the service.
  it("says when the check itself couldn't run, rather than blaming the service", async () => {
    const user = userEvent.setup();
    let answer: Response = new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/integrations" && init?.method === "PUT") saves.push(JSON.parse(String(init.body)));
        if (url === "/api/monitor") return Response.json(SNAPSHOT);
        if (url === "/api/monitor/test") return answer;
        return Response.json({ ok: true });
      })
    );
    mount(undefined, <IntegrationsPage snapshot={SNAPSHOT} connect={radarr} />);
    const editor = await screen.findByRole("region", { name: "Connect a service" });
    await user.click(within(editor).getByRole("button", { name: "Connect" }));
    await within(editor).findByText(/your sign-in has ended: sign in again/);
    // The keyboard stays on Connect, held rather than disabled while it
    // asked (#1103).
    expect(document.activeElement).toBe(within(editor).getByRole("button", { name: "Connect" }));
    answer = new Response(JSON.stringify({ error: { formErrors: [], fieldErrors: { url: ["Invalid input"] } } }), { status: 400 });
    await user.click(within(editor).getByRole("button", { name: "Connect" }));
    await within(editor).findByText(/the connection couldn't be checked: Invalid input/);
    expect(within(editor).queryByText(/object Object/)).toBeNull();
    expect(saves).toHaveLength(0);
  });

  // #1103: a second unnamed Portainer was said to be "Portainer added".
  it("says a second one of a type, unnamed, by the name its card gets", async () => {
    const user = userEvent.setup();
    const first = integrationSchema.parse({ id: "portainer", type: "portainer", name: "", url: "https://one.lan:9443" });
    mount([sonarr, nas, first]);
    await user.click(screen.getByRole("button", { name: "Connect a service" }));
    const editor = editorOf("Connect a service");
    await choose(user, editor, "portainer");
    await user.type(within(editor).getByLabelText("URL"), "https://two.lan:9443");
    await user.click(within(editor).getByRole("button", { name: "Connect" }));
    await screen.findByText("Portainer 2 added");
  });

  it("checks nothing first for one started by hand with no key", async () => {
    const user = userEvent.setup();
    mount();
    await connectOne(user, "Portainer");
    const editor = editorOf("Connect a service");
    await user.type(within(editor).getByLabelText("URL"), "https://portainer.lan:9443");
    await user.click(within(editor).getByRole("button", { name: "Connect" }));
    // Not asked, so not said to be connected (#1083).
    await screen.findByText("Portainer added");
    expect(vi.mocked(fetch).mock.calls.some(([url]) => url === "/api/monitor/test")).toBe(false);
  });
});

// #1083: Connect a service, filled in by hand, added whatever key was typed,
// and the card then sat red until someone worked out why.
describe("Integrations: a key typed into a new one by hand", () => {
  let checks: Record<string, unknown>[];
  // The service's answer to each key: turned down, not reached, or taken.
  const answering = (answer: (body: { apiKey?: string; password?: string }) => Record<string, unknown>) => {
    checks = [];
    const fetchMock = vi.mocked(fetch);
    const old = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation(async (url, init) => {
      if (url === "/api/monitor/test") {
        const body = JSON.parse(String(init?.body));
        checks.push(body);
        return Response.json(answer(body));
      }
      return old(url, init);
    });
  };
  const fillIn = async (user: ReturnType<typeof userEvent.setup>, key: string) => {
    await connectOne(user, "Portainer");
    const editor = editorOf("Connect a service");
    await user.type(within(editor).getByLabelText("URL"), "https://portainer.lan:9443");
    await user.type(within(editor).getByLabelText(/^API key/), key);
    await user.click(within(editor).getByRole("button", { name: "Connect" }));
    return editor;
  };

  // #1136: one past the limit said "Couldn't add: Too big: expected array to have <=50 items".
  it("says how many CtrlCenter keeps, when it has them", async () => {
    const user = userEvent.setup();
    answering(() => ({ ok: true }));
    const fifty = Array.from({ length: MAX_INTEGRATIONS }, (_, i) =>
      integrationSchema.parse({ id: `sonarr-${i}`, type: "sonarr", name: `Sonarr ${i}`, url: `http://sonarr${i}.lan`, apiKey: SECRET_PLACEHOLDER })
    );
    mount(fifty);
    // Said as the form opens (Mealie's try-out, #1116), not once it's filled in.
    await connectOne(user, "Portainer");
    within(editorOf("Connect a service")).getByText(INTEGRATIONS_FULL);
    await user.click(within(editorOf("Connect a service")).getByRole("button", { name: "Cancel" }));
    const editor = await fillIn(user, "key");
    expect(await within(editor).findAllByText(INTEGRATIONS_FULL)).toHaveLength(2);
    expect(saves).toEqual([]);
  });

  // Mealie's try-out (#1116): "Mealie refused the token: Sign-in refused — check the API token."
  it("doesn't say a lighter integration's refusal twice", async () => {
    const user = userEvent.setup();
    answering(() => ({ ok: false, error: "Sign-in refused — check the API key" }));
    mount();
    const editor = await fillIn(user, "typo");
    const alert = await within(editor).findByRole("alert");
    expect(alert.textContent).toBe("Portainer refused the key. It hasn't been added yet.Add it anyway");
  });

  it("isn't added when the service turns it down, says so under the field, and adds it when asked to anyway", async () => {
    const user = userEvent.setup();
    answering((b) => (b.apiKey === "typo" ? { ok: false, error: "Invalid API key" } : { ok: true }));
    mount();
    const editor = await fillIn(user, "typo");
    const alert = await within(editor).findByRole("alert");
    expect(alert.textContent).toBe("Portainer refused the key: Invalid API key. It hasn't been added yet.Add it anyway");
    // Under the field it was typed in.
    const field = within(editor).getByLabelText(/^API key/);
    expect(field.compareDocumentPosition(alert) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    within(editor).getByText("Couldn't add: It refused the key.");
    expect(checks).toEqual([expect.objectContaining({ service: "portainer", url: "https://portainer.lan:9443", apiKey: "typo" })]);
    expect(saves).toEqual([]);

    await user.click(within(alert).getByRole("button", { name: "Add it anyway" }));
    // Added, and not said to be connected: it turned the key down.
    await screen.findByText("Portainer added, but it refused the key");
    expect(screen.queryByText("Portainer connected")).toBeNull();
    // Not asked again: the admin has answered for it.
    expect(checks).toHaveLength(1);
    expect(saves).toEqual([{ upsert: [expect.objectContaining({ id: "portainer", apiKey: "typo" })], was: [] }]);
    expect(screen.queryByRole("region", { name: "Connect a service" })).toBeNull();
  });

  // Its heading said "New Portainer" while its messages used the name typed.
  it("is headed by the name typed, once there is one (#1099)", async () => {
    const user = userEvent.setup();
    mount();
    await connectOne(user, "Portainer");
    const editor = editorOf("Connect a service");
    expect(within(editor).getByText("New Portainer")).toBeTruthy();
    await user.type(within(editor).getByLabelText("Name"), "Docker host");
    expect(within(editor).getByText("Docker host", { selector: ":not(input)" })).toBeTruthy();
    expect(within(editor).queryByText("New Portainer")).toBeNull();
  });

  it("doesn't ask again about a key turned down for the same service", async () => {
    const user = userEvent.setup();
    answering(() => ({ ok: false, error: "Invalid API key" }));
    mount();
    const editor = await fillIn(user, "typo");
    await within(editor).findByRole("button", { name: "Add it anyway" });
    await user.click(within(editor).getByRole("button", { name: "Connect" }));
    await within(editor).findByText("Couldn't add: It refused the key.");
    expect(checks).toHaveLength(1);
    // Another address is another question.
    await user.type(within(editor).getByLabelText("URL"), "/");
    await user.click(within(editor).getByRole("button", { name: "Connect" }));
    await within(editor).findByRole("button", { name: "Add it anyway" });
    expect(checks).toHaveLength(2);
    expect(saves).toEqual([]);
  });

  // #651's try-out: Test connection's refusal didn't count, so Connect sent
  // the same token again, two failed sign-ins in Home Assistant's log, and
  // the form said it three times.
  it("doesn't send a key Test connection had turned down again on Connect, and says it once", async () => {
    const user = userEvent.setup();
    answering((b) => (b.apiKey === "typo" ? { ok: false, error: "Invalid token: make a long-lived access token" } : { ok: true }));
    mount();
    await connectOne(user, "Home Assistant");
    const editor = editorOf("Connect a service");
    await user.type(within(editor).getByLabelText("URL"), "http://ha.lan:8123");
    await user.type(within(editor).getByLabelText(/^Access token/), "typo");
    await user.click(within(editor).getByRole("button", { name: "Test connection" }));
    const alert = await within(editor).findByRole("alert");
    expect(alert.textContent).toBe("Home Assistant refused the token: Invalid token: make a long-lived access token. It hasn't been added yet.Add it anyway");
    // Said once, by the field: not again beside Test connection.
    expect(within(editor).queryByText(/✗/)).toBeNull();
    expect(checks).toHaveLength(1);
    await user.click(within(editor).getByRole("button", { name: "Connect" }));
    await within(editor).findByText("Couldn't add: It refused the token.");
    expect(checks).toHaveLength(1);
    expect(within(editor).getAllByText(/make a long-lived access token/)).toHaveLength(1);
    expect(saves).toEqual([]);
    // The form calls it what its field does.
    expect(within(editor).getByText(/says where to find its address and token/)).toBeTruthy();
    expect(within(editor).getByText(/A token is stored encrypted/)).toBeTruthy();
  });

  // #651's review: a refusal Test connection heard never cleared, so with
  // the password since set in the service, Test connected and the red
  // alert stayed, and Connect threw without asking.
  it("lets a refusal go once Test connection hears otherwise", async () => {
    const user = userEvent.setup();
    let set = false;
    answering(() => (set ? { ok: true, detail: "Portainer 2.27" } : { ok: false, error: "Invalid API key" }));
    mount();
    await connectOne(user, "Portainer");
    const editor = editorOf("Connect a service");
    await user.type(within(editor).getByLabelText("URL"), "https://portainer.lan:9443");
    await user.type(within(editor).getByLabelText(/^API key/), "newkey");
    await user.click(within(editor).getByRole("button", { name: "Test connection" }));
    await within(editor).findByRole("alert");
    // The key is given its access in Portainer, and tested again.
    set = true;
    await user.click(within(editor).getByRole("button", { name: "Test connection" }));
    await within(editor).findByText("✓ Connected — Portainer 2.27");
    expect(within(editor).queryByRole("alert")).toBeNull();
    await user.click(within(editor).getByRole("button", { name: "Connect" }));
    await screen.findByText("Portainer connected");
    expect(checks).toHaveLength(3);
    expect(saves).toEqual([{ upsert: [expect.objectContaining({ apiKey: "newkey" })], was: [] }]);
  });

  // #651's review and second try-out: typed over during a slow Test
  // connection, its answer was said under the new values, a refusal under
  // the right key, a ✓ under a wrong one. An answer belongs to the values it
  // was given: it isn't shown under others, and is again, by the field,
  // once they're back.
  it("keeps Test connection's answer with the values it tested", async () => {
    const user = userEvent.setup();
    let answer: (v: Record<string, unknown>) => void = () => {};
    checks = [];
    const fetchMock = vi.mocked(fetch);
    const old = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation(async (url, init) => {
      if (url === "/api/monitor/test") {
        checks.push(JSON.parse(String(init?.body)));
        return Response.json(await new Promise<Record<string, unknown>>((r) => (answer = r)));
      }
      return old(url, init);
    });
    mount();
    await connectOne(user, "Portainer");
    const editor = editorOf("Connect a service");
    await user.type(within(editor).getByLabelText("URL"), "https://portainer.lan:9443");
    const field = within(editor).getByLabelText(/^API key/);
    await user.type(field, "typo");
    await user.click(within(editor).getByRole("button", { name: "Test connection" }));
    await waitFor(() => expect(checks).toHaveLength(1));
    // Typed over while it was asked: its refusal isn't said under the new key.
    await user.type(field, "-fixed");
    await act(async () => answer({ ok: false, error: "Invalid API key" }));
    await waitFor(() => expect(within(editor).getByRole("button", { name: "Test connection" }).textContent).toBe("Test connection"));
    expect(within(editor).queryByText(/Invalid API key/)).toBeNull();
    // Back to the key it tested: said once, by the field.
    await user.clear(field);
    await user.type(field, "typo");
    expect((await within(editor).findByRole("alert")).textContent).toContain("Invalid API key");
    expect(within(editor).queryByText("✗ Invalid API key")).toBeNull();
    // The right key, tested, then a wrong one typed: no ✓ under it.
    await user.clear(field);
    await user.type(field, "right");
    await user.click(within(editor).getByRole("button", { name: "Test connection" }));
    await waitFor(() => expect(checks).toHaveLength(2));
    await user.type(field, "x");
    await act(async () => answer({ ok: true, detail: "Portainer 2.27" }));
    await waitFor(() => expect(within(editor).getByRole("button", { name: "Test connection" }).textContent).toBe("Test connection"));
    expect(within(editor).queryByText(/Connected/)).toBeNull();
  });

  it("never shows a ✓ beside a refusal of what's in the form", async () => {
    const user = userEvent.setup();
    let taken = true;
    answering(() => (taken ? { ok: true, detail: "Portainer 2.27" } : { ok: false, error: "Invalid API key" }));
    mount();
    await connectOne(user, "Portainer");
    const editor = editorOf("Connect a service");
    await user.type(within(editor).getByLabelText("URL"), "https://portainer.lan:9443");
    await user.type(within(editor).getByLabelText(/^API key/), "key");
    await user.click(within(editor).getByRole("button", { name: "Test connection" }));
    await within(editor).findByText("✓ Connected — Portainer 2.27");
    // Revoked in Portainer before Connect asks.
    taken = false;
    await user.click(within(editor).getByRole("button", { name: "Connect" }));
    await within(editor).findByRole("alert");
    expect(within(editor).queryByText(/Connected/)).toBeNull();
  });

  it("still says Test connection's answer when the key wasn't typed in", async () => {
    const user = userEvent.setup();
    answering(() => ({ ok: false, error: "Invalid API key" }));
    mount();
    await connectOne(user, "Portainer");
    const editor = editorOf("Connect a service");
    await user.type(within(editor).getByLabelText("URL"), "https://portainer.lan:9443");
    await user.type(within(editor).getByLabelText(/^API key/), "${{PORTAINER_KEY}");
    await user.click(within(editor).getByRole("button", { name: "Test connection" }));
    await within(editor).findByText("✗ Invalid API key");
    expect(within(editor).queryByRole("alert")).toBeNull();
  });

  // The try-out of #1083: after Connect, the focus fell to the page, and
  // the next Tab went past the form and its Add it anyway to the deck.
  it("puts the keyboard on the field turned down, with Add it anyway after it", async () => {
    const user = userEvent.setup();
    answering(() => ({ ok: false, error: "Invalid API key" }));
    mount();
    // Pressed with the mouse.
    const editor = await fillIn(user, "typo");
    await within(editor).findByRole("alert");
    const field = within(editor).getByLabelText(/^API key/);
    expect(document.activeElement).toBe(field);
    // Enter on Connect, asked again or not.
    for (const asked of [1, 2]) {
      within(editor).getByRole("button", { name: "Connect" }).focus();
      await user.keyboard("{Enter}");
      await waitFor(() => expect(document.activeElement).toBe(field));
      expect(checks).toHaveLength(asked);
      if (asked === 1) await user.type(within(editor).getByLabelText("URL"), "/");
    }
    // Tab goes on to the alert's button, not out of the form.
    for (let i = 0; i < 4 && document.activeElement?.textContent !== "Add it anyway"; i++) await user.tab();
    expect(document.activeElement).toBe(within(editor).getByRole("button", { name: "Add it anyway" }));
  });

  it("stops saying so once the key is changed, and adds one the service takes", async () => {
    const user = userEvent.setup();
    answering((b) => (b.apiKey === "typo" ? { ok: false, error: "Invalid API key" } : { ok: true, detail: "Portainer 2.21" }));
    mount();
    const editor = await fillIn(user, "typo");
    await within(editor).findByRole("alert");
    const field = within(editor).getByLabelText(/^API key/);
    await user.clear(field);
    await user.type(field, "ptr_123");
    expect(within(editor).queryByRole("alert")).toBeNull();
    await user.click(within(editor).getByRole("button", { name: "Connect" }));
    await screen.findByText("Portainer connected");
    expect(checks.map((c) => c.apiKey)).toEqual(["typo", "ptr_123"]);
    expect(saves).toEqual([{ upsert: [expect.objectContaining({ id: "portainer", apiKey: "ptr_123" })], was: [] }]);
  });

  it("adds one whose service can't be reached, and says it can't be", async () => {
    const user = userEvent.setup();
    answering(() => ({ ok: false, error: "Couldn't connect" }));
    mount();
    await fillIn(user, "ptr_123");
    await screen.findByText("Portainer added; it can't be reached yet");
    expect(checks).toHaveLength(1);
    expect(saves).toHaveLength(1);
  });

  // #1138: one answering 502 was added with no word of it.
  it("adds one that answers but not as it should, and says so", async () => {
    const user = userEvent.setup();
    answering(() => ({ ok: false, error: "HTTP 502" }));
    mount();
    await fillIn(user, "ptr_123");
    await screen.findByText("Portainer added; it answers, but not as it should yet");
    expect(saves).toHaveLength(1);
  });

  // The review: a check that couldn't be made isn't the service's answer.
  it("says only that it's added when the check itself couldn't run", async () => {
    const user = userEvent.setup();
    answering(() => ({ ok: false, error: "Probe failed" }));
    mount();
    await fillIn(user, "ptr_123");
    await screen.findByText("Portainer added");
  });

  // The try-out of #1083: "connected" was said of a service that hadn't
  // answered, or had turned the key down.
  it("says connected only of a service that answered, by the name it's given", async () => {
    const user = userEvent.setup();
    answering((b) => (b.apiKey === "odd" ? { ok: false, error: "HTTP 500" } : { ok: true }));
    mount();
    await connectOne(user, "Portainer");
    let editor = editorOf("Connect a service");
    await user.type(within(editor).getByLabelText("Name"), "Portainer Lab");
    await user.type(within(editor).getByLabelText("URL"), "https://lab.lan:9443");
    await user.type(within(editor).getByLabelText(/^API key/), "ptr_123");
    await user.click(within(editor).getByRole("button", { name: "Connect" }));
    await screen.findByText("Portainer Lab connected");

    // An answer that says neither way isn't called connected, and is said
    // (#1138).
    await user.click(screen.getByRole("button", { name: "Connect a service" }));
    editor = editorOf("Connect a service");
    await choose(user, editor, "portainer");
    await user.type(within(editor).getByLabelText("URL"), "https://odd.lan:9443");
    await user.type(within(editor).getByLabelText(/^API key/), "odd");
    await user.click(within(editor).getByRole("button", { name: "Connect" }));
    await screen.findByText("Portainer added; it answers, but not as it should yet");
    expect(saves).toHaveLength(2);
  });

  // #1419: its API password isn't the one people sign in to FreshRSS with.
  it("asks for FreshRSS's password by the name it has there", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "Connect a service" }));
    const editor = editorOf("Connect a service");
    await choose(user, editor, "freshrss");
    expect(within(editor).getByLabelText("API password")).toBeTruthy();
    expect(within(editor).queryByLabelText("Password")).toBeNull();
  });

  it("asks a password's service too, and says it's the password", async () => {
    const user = userEvent.setup();
    answering(() => ({ ok: false, error: "Login failed" }));
    mount();
    await connectOne(user, "qBittorrent");
    const editor = editorOf("Connect a service");
    await user.type(within(editor).getByLabelText("WebUI URL"), "http://qb.lan:8080");
    await user.type(within(editor).getByLabelText("Username"), "admin");
    await user.type(within(editor).getByLabelText("Password"), "hunter2");
    await user.click(within(editor).getByRole("button", { name: "Connect" }));
    const alert = await within(editor).findByRole("alert");
    expect(alert.textContent).toBe("qBittorrent refused the password: Login failed. It hasn't been added yet.Add it anyway");
    expect(checks).toEqual([expect.objectContaining({ service: "qbittorrent", username: "admin", password: "hunter2" })]);
    // Signing in as someone else is another question: the alert goes.
    await user.type(within(editor).getByLabelText("Username"), "2");
    expect(within(editor).queryByRole("alert")).toBeNull();
    expect(saves).toEqual([]);
  });
});
