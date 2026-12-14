import type { ReactNode } from "react";
import type { ListPatch } from "@/lib/list-patch";
import type { MonitorEntry, MonitorSnapshot } from "@/lib/monitor";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { SECRET_PLACEHOLDER, configSchema, integrationSchema, type Integration } from "@/lib/schema";

vi.mock("@/components/PrefsProvider", async (original) => ({
  ...(await original<typeof import("@/components/PrefsProvider")>()),
  useLookPrefs: () => ({ surfaceIsLight: false }),
}));
// The logo decodes its image after mount, which jsdom can't.
vi.mock("@/components/Icon", () => ({ default: () => null }));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  useRouter: () => ({ push: () => {}, refresh: () => {}, replace: () => {} }),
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

function mount(integrations: Integration[] = [sonarr, nas], page: ReactNode = <IntegrationsPage snapshot={SNAPSHOT} />) {
  return render(
    <AdminShell
      initial={{
        apps: [],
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

beforeEach(() => {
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
    // The types nobody has connected wait in one row.
    const rest = screen.getByRole("region", { name: "Not connected yet" });
    expect(within(rest).getAllByRole("button").map((b) => b.textContent)).toContain("+ Portainer");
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
      "AlertsNone",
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
    mount([sonarr, nas, hd], <IntegrationsPage snapshot={[...SNAPSHOT, warning]} />);
    const card = document.querySelector<HTMLElement>('[data-card][aria-label="Sonarr"]')!;
    expect(card.textContent).toContain("· Worth a look");
    expect(card.textContent).toContain("1 warning");
    expect(document.querySelector<HTMLElement>('[data-card][aria-label="NAS"]')!.textContent).not.toContain("Worth a look");
    await user.click(screen.getByRole("button", { name: "Problems 2" }));
    expect([...cards()].sort()).toEqual(["Sonarr", "Sonarr 4K"]);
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
    await waitFor(() => expect(saves).toHaveLength(1), { timeout: 2000 });
    // Only this integration goes out, with the key that was typed.
    expect(saves[0]).toEqual({ upsert: [expect.objectContaining({ id: "nas", apiKey: "new-key" })] });
    await user.clear(key);
    await waitFor(() => expect(saves).toHaveLength(2), { timeout: 2000 });
    expect(saves[1].upsert![0].apiKey).toBe(SECRET_PLACEHOLDER);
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
      const alert = await within(editor).findByRole("alert", {}, { timeout: 2000 });
      expect(alert.textContent).toBe("NAS refused the new key: Invalid API key. It isn't saved, so NAS is still read with the key before.Put back the key beforeSave it anyway");
      expect(checks.at(-1)).toMatchObject({ integration: "nas", apiKey: "typo-key" });
      expect(saves).toEqual([]);
      within(editor).getByText("Couldn't save: It refused the new key (Invalid API key).");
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
      const alert = await within(editor).findByRole("alert", {}, { timeout: 2000 });
      await user.click(within(alert).getByRole("button", { name: "Save it anyway" }));
      await waitFor(() => expect(saves).toHaveLength(1));
      expect(saves[0].upsert![0]).toMatchObject({ id: "nas", apiKey: "staged-key" });
      expect(within(editor).queryByRole("alert")).toBeNull();

      await user.clear(key);
      await user.type(key, "good-key");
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
      await within(editor).findByRole("button", { name: "Save it anyway" }, { timeout: 2000 });
      await user.click(within(editor).getAllByRole("button", { name: "Close" }).at(-1)!);
      const question = await within(editor).findByRole("group", { name: "Changes that can't be saved" });
      // The service named once (the try-out of #975).
      expect(within(question).getByRole("alert").textContent).toBe(
        "NAS has changes that can't be saved. It refused the new key (Invalid API key)."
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
      await within(editor).findByRole("button", { name: "Save it anyway" }, { timeout: 2000 });
      expect(checks).toHaveLength(1);
      await user.type(within(editor).getByLabelText("Name"), " 2");
      await within(editor).findByText("Couldn't save: It refused the new key (Invalid API key).", {}, { timeout: 2000 });
      expect(checks).toHaveLength(1);
      expect(saves).toEqual([]);
      // Asked about another service, it's asked again.
      const url = within(editor).getByLabelText("URL");
      await user.clear(url);
      await user.type(url, "https://nas2.lan");
      await waitFor(() => expect(checks).toHaveLength(2), { timeout: 2000 });
      expect(checks[1]).toMatchObject({ url: "https://nas2.lan", apiKey: "typo-key" });
      expect(within(editor).getByRole("button", { name: "Save it anyway" })).toBeTruthy();

      // Back to another page: the rename and address are kept, the key
      // before stays, and the service isn't asked again.
      view.unmount();
      await waitFor(() => expect(saves).toHaveLength(1));
      expect(saves[0].upsert![0]).toMatchObject({ id: "nas", name: "NAS 2", url: "https://nas2.lan", apiKey: SECRET_PLACEHOLDER });
      expect(checks).toHaveLength(2);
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
      await waitFor(() => expect(checks).toHaveLength(1), { timeout: 2000 });
      await user.type(key, "-and-the-rest");
      // Its own pause passes while the first check is still out.
      await new Promise((r) => setTimeout(r, 700));
      answerFirst(Response.json({ ok: false, error: "Invalid API key" }));
      await waitFor(() => expect(saves.at(-1)?.upsert?.[0]).toMatchObject({ id: "nas", apiKey: "half-and-the-rest" }), { timeout: 2000 });
      expect(checks.map((c) => c.apiKey)).toEqual(["half", "half-and-the-rest"]);
      expect(within(editor).queryByText(/Couldn't save/)).toBeNull();
      expect(within(editor).queryByRole("alert")).toBeNull();
    });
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
    expect(cards()).toEqual(["Books", "Audiobookshelf 2"]);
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
    expect(within(editor).queryByText(/hear of each one twice/)).toBeNull();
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
    within(warned).getByText(/hear of each one twice/);
    expect(within(warned).getByRole("link", { name: "inbound webhook" }).getAttribute("href")).toBe("/admin/webhooks");
    // The switch is still the admin's to turn on, and starts off.
    expect((within(warned).getByRole("switch", { name: "A health check fails" }) as HTMLInputElement).checked).toBe(false);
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

  it("asks a TrueNAS for the user its key belongs to, saved with it (#230)", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "Configure NAS" }));
    const editor = editorOf("Configure NAS");
    // The field's hint is part of its label.
    const field = within(editor).getByRole("textbox", { name: /^Key's user/ });
    await user.type(field, "truenas_admin");
    await waitFor(() => expect(saves.at(-1)?.upsert?.[0].username).toBe("truenas_admin"), { timeout: 2000 });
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
});

describe("Integrations: connecting (#586)", () => {
  it("opens a new service's editor at the end of the grid, with the suggested service chosen", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "+ Portainer" }));
    const editor = editorOf("Connect a service");
    const lastCard = [...document.querySelectorAll("[data-card]")].at(-1)!;
    expect(lastCard.compareDocumentPosition(editor) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(editor).getByLabelText<HTMLSelectElement>(/^Service/).value).toBe("portainer");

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
    expect(saves).toEqual([{ upsert: [expect.objectContaining({ id: "portainer", type: "portainer", url: "https://portainer.lan:9443", apiKey: "ptr_123" })] }]);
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
    await user.selectOptions(within(editor).getByLabelText<HTMLSelectElement>(/^Service/), "sonarr");
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("region", { name: "Connect a service" })).toBeNull();
    expect(document.activeElement).toBe(button);

    await user.click(button);
    const again = editorOf("Connect a service");
    await user.type(within(again).getByLabelText("URL"), "https://sonarr.lan{Enter}");
    // Enter tried to connect: the form says what it still needs, or it's added.
    await waitFor(() => expect(saves.length > 0 || within(again).queryByText(/It needs/) !== null).toBe(true));
    expect(screen.queryByRole("region", { name: "Connect a service" })).toBeNull();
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
          return Response.json({ id: "integration-ab12cd34", type: "integration", integration: "", view: "glance", visibility: "admin" }, { status: 201 });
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
    // A tile is made for it, pointed at this integration, and stored on its own.
    await waitFor(() => expect(sent.filter((s) => s.url === "/api/widgets/integration-ab12cd34")).toHaveLength(1));
    expect(sent.find((s) => s.url === "/api/widgets")?.body).toEqual({ type: "integration" });
    expect(sent.find((s) => s.url === "/api/widgets/integration-ab12cd34")?.body).toMatchObject({ type: "integration", integration: "nas" });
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

  // #916: a lighter one has no page, and Immich nothing to alert on, which
  // nothing said.
  it("names a lighter one's tab Tile, and says when it has no alerts to set", async () => {
    const user = userEvent.setup();
    mount([integrationSchema.parse({ id: "immich", type: "immich", url: "http://photos.lan" })], <IntegrationsPage snapshot={[]} />);
    await user.click(screen.getByRole("button", { name: "Configure Immich" }));
    const editor = editorOf("Configure Immich");
    expect(within(editor).getAllByRole("tab").map((t) => t.textContent)).toEqual(["Connectionphotos.lan", "AlertsNone to set", "TileOn no board"]);
    await user.click(within(editor).getByRole("tab", { name: /^Alerts/ }));
    expect(within(editor).getByText(/Immich reports nothing here to alert on/)).toBeTruthy();
    // As tall as its hint or the tabs beside it, not a set height over an
    // empty stretch.
    expect(within(editor).getByRole("tabpanel").className).not.toMatch(/min-h-/);
  });

  it("lists services by kind, downloads last, and opens on the first not connected (#876)", async () => {
    const user = userEvent.setup();
    mount([integrationSchema.parse({ id: "adguard", type: "adguard", url: "http://adguard.lan" })], <IntegrationsPage snapshot={[]} />);
    const rest = within(screen.getByRole("region", { name: "Not connected yet" })).getAllByRole("button");
    expect(rest[0].textContent).toBe("+ Nginx Proxy Manager");
    await user.click(screen.getByRole("button", { name: "Connect a service" }));
    const select = within(editorOf("Connect a service")).getByLabelText<HTMLSelectElement>(/^Service/);
    expect(select.value).toBe("npm");
    const groups = [...select.querySelectorAll("optgroup")];
    expect(groups.map((g) => g.label)).toEqual(["Network", "Storage & Containers", "Media", "Downloads"]);
    expect([...groups[3].querySelectorAll("option")].map((o) => o.value)).toEqual(
      expect.arrayContaining(["sonarr", "radarr", "qbittorrent", "gluetun", "prowlarr", "transmission", "deluge"])
    );
    // The row of the rest is in the same order.
    const listed = [...select.querySelectorAll("option")].map((o) => `+ ${o.textContent}`);
    expect(rest.map((b) => b.textContent)).toEqual(listed.filter((l) => !l.includes("connected)")));
    // One connected says how many are (#916).
    expect([...select.querySelectorAll("option")].find((o) => o.value === "adguard")?.textContent).toBe("AdGuard Home (1 connected)");
  });

  it("gives a second one of a type an id of its own", async () => {
    const user = userEvent.setup();
    mount([integrationSchema.parse({ id: "sonarr", type: "sonarr", url: "http://sonarr.lan" })], <IntegrationsPage snapshot={[]} />);
    await user.click(screen.getByRole("button", { name: "Connect a service" }));
    const editor = editorOf("Connect a service");
    await user.selectOptions(within(editor).getByLabelText(/^Service/), "sonarr");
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
    expect(within(editor).getByLabelText<HTMLSelectElement>(/^Service/).value).toBe("radarr");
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
    expect(saves).toEqual([{ upsert: [expect.objectContaining({ id: "radarr", type: "radarr", url: "http://docker.lan:7878" })] }]);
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
    answer = new Response(JSON.stringify({ error: { formErrors: [], fieldErrors: { url: ["Invalid input"] } } }), { status: 400 });
    await user.click(within(editor).getByRole("button", { name: "Connect" }));
    await within(editor).findByText(/the connection couldn't be checked: Invalid input/);
    expect(within(editor).queryByText(/object Object/)).toBeNull();
    expect(saves).toHaveLength(0);
  });

  it("checks nothing first for one started by hand with no key", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "+ Portainer" }));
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
    await user.click(screen.getByRole("button", { name: "+ Portainer" }));
    const editor = editorOf("Connect a service");
    await user.type(within(editor).getByLabelText("URL"), "https://portainer.lan:9443");
    await user.type(within(editor).getByLabelText(/^API key/), key);
    await user.click(within(editor).getByRole("button", { name: "Connect" }));
    return editor;
  };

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
    within(editor).getByText("Couldn't add: It refused the key (Invalid API key).");
    expect(checks).toEqual([expect.objectContaining({ service: "portainer", url: "https://portainer.lan:9443", apiKey: "typo" })]);
    expect(saves).toEqual([]);

    await user.click(within(alert).getByRole("button", { name: "Add it anyway" }));
    // Added, and not said to be connected: it turned the key down.
    await screen.findByText("Portainer added, but it refused the key");
    expect(screen.queryByText("Portainer connected")).toBeNull();
    // Not asked again: the admin has answered for it.
    expect(checks).toHaveLength(1);
    expect(saves).toEqual([{ upsert: [expect.objectContaining({ id: "portainer", apiKey: "typo" })] }]);
    expect(screen.queryByRole("region", { name: "Connect a service" })).toBeNull();
  });

  it("doesn't ask again about a key turned down for the same service", async () => {
    const user = userEvent.setup();
    answering(() => ({ ok: false, error: "Invalid API key" }));
    mount();
    const editor = await fillIn(user, "typo");
    await within(editor).findByRole("button", { name: "Add it anyway" });
    await user.click(within(editor).getByRole("button", { name: "Connect" }));
    await within(editor).findByText("Couldn't add: It refused the key (Invalid API key).");
    expect(checks).toHaveLength(1);
    // Another address is another question.
    await user.type(within(editor).getByLabelText("URL"), "/");
    await user.click(within(editor).getByRole("button", { name: "Connect" }));
    await within(editor).findByRole("button", { name: "Add it anyway" });
    expect(checks).toHaveLength(2);
    expect(saves).toEqual([]);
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
    expect(saves).toEqual([{ upsert: [expect.objectContaining({ id: "portainer", apiKey: "ptr_123" })] }]);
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

  // The try-out of #1083: "connected" was said of a service that hadn't
  // answered, or had turned the key down.
  it("says connected only of a service that answered, by the name it's given", async () => {
    const user = userEvent.setup();
    answering((b) => (b.apiKey === "odd" ? { ok: false, error: "HTTP 500" } : { ok: true }));
    mount();
    await user.click(screen.getByRole("button", { name: "+ Portainer" }));
    let editor = editorOf("Connect a service");
    await user.type(within(editor).getByLabelText("Name"), "Portainer Lab");
    await user.type(within(editor).getByLabelText("URL"), "https://lab.lan:9443");
    await user.type(within(editor).getByLabelText(/^API key/), "ptr_123");
    await user.click(within(editor).getByRole("button", { name: "Connect" }));
    await screen.findByText("Portainer Lab connected");

    // An answer that says neither way isn't called connected.
    await user.click(screen.getByRole("button", { name: "Connect a service" }));
    editor = editorOf("Connect a service");
    await user.selectOptions(within(editor).getByLabelText(/^Service/), "portainer");
    await user.type(within(editor).getByLabelText("URL"), "https://odd.lan:9443");
    await user.type(within(editor).getByLabelText(/^API key/), "odd");
    await user.click(within(editor).getByRole("button", { name: "Connect" }));
    await screen.findByText("Portainer added");
    expect(saves).toHaveLength(2);
  });

  it("asks a password's service too, and says it's the password", async () => {
    const user = userEvent.setup();
    answering(() => ({ ok: false, error: "Login failed" }));
    mount();
    await user.click(screen.getByRole("button", { name: "+ qBittorrent" }));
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
