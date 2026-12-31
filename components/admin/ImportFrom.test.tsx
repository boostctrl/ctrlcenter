import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ToastProvider } from "./Toast";
import type { ImportPreview } from "@/lib/import/types";
import { MAX_INTEGRATIONS } from "@/lib/schema/integrations";

vi.mock("@/components/Icon", () => ({ default: () => null }));
const { default: ImportFrom } = await import("./ImportFrom");

// Bringing in another dashboard's setup (#544): read, shown, picked, added.
const PREVIEW: ImportPreview = {
  files: [{ name: "Pasted text", as: "Homepage services" }],
  apps: [
    { ref: "app:0", name: "Plex", subtitle: "", url: "https://plex.lan", icon: "plex", group: "Media", check: { monitor: true, checkType: "http", expectStatus: "200-299, 401", interval: 1, retries: 2, certWarnDays: 14 } },
    { ref: "app:1", name: "Wiki", subtitle: "", url: "https://wiki.lan", icon: "", group: "", check: { monitor: false, checkType: "http" }, exists: true },
  ],
  bookmarks: [],
  integrations: [
    { ref: "integration:0", type: "sonarr", name: "", url: "http://sonarr:8989", username: "", password: "", apiKey: "k", note: "A note." },
  ],
  channels: [],
  skipped: [{ what: "Grafana", why: "Its address is a Homepage variable." }],
  integrationRoom: 10,
  layoutGroups: [],
  icons: {},
};
let previewed: ImportPreview = PREVIEW;

let sent: { url: string; body: unknown }[];
const timers: number[] = [];
beforeEach(() => {
  sent = [];
  previewed = PREVIEW;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      sent.push({ url, body: JSON.parse(String(init?.body ?? "null")) });
      if (url === "/api/config/import/preview") return Response.json(previewed);
      return Response.json({ apps: 1, bookmarks: 0, integrations: 1, channels: 0 });
    })
  );
  vi.stubGlobal("location", { ...window.location, reload: vi.fn() });
  // The reload comes a moment after Add: the last test's was due once its
  // page was gone, and failed the run.
  const later = window.setTimeout.bind(window);
  vi.stubGlobal("setTimeout", (fn: () => void, ms?: number) => {
    const t = later(fn, ms);
    timers.push(t);
    return t;
  });
});
afterEach(() => {
  for (const t of timers.splice(0)) clearTimeout(t);
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

describe("Bring in from another dashboard (#544)", () => {
  // #1396: the note after Add said nothing of the checks left behind.
  it("picks a check for an app that's here and unchecked, leaves one checked another way, and says after what was left", async () => {
    const user = userEvent.setup();
    const wiki = PREVIEW.apps[1];
    const check = { monitor: true, checkType: "http" as const };
    const onto = (n: number, name: string, instead?: boolean) => ({ ...wiki, ref: `app:${n}`, name, check, exists: true, onBoards: false, note: `About ${name}.`, onto: { id: name, name, ...(instead ? { instead } : {}) } });
    previewed = { ...PREVIEW, apps: [onto(0, "Plex"), onto(1, "NAS", true), onto(2, "Router", true)], integrations: [], skipped: [] };
    vi.mocked(fetch).mockImplementation(async (url, init) => {
      sent.push({ url: String(url), body: JSON.parse(String(init?.body ?? "null")) });
      return Response.json(String(url).endsWith("/preview") ? previewed : { apps: 0, bookmarks: 0, integrations: 0, channels: 0, checks: 1, cards: 0 });
    });
    const { unmount } = render(
      <ToastProvider>
        <ImportFrom checksOn={false} />
      </ToastProvider>
    );
    await user.type(screen.getByLabelText("Or paste a file"), "x");
    await user.click(screen.getByRole("button", { name: "Read" }));
    const apps = await screen.findByRole("group", { name: /Apps/ });
    expect(within(apps).getAllByRole<HTMLInputElement>("checkbox").slice(1).map((c) => c.checked)).toEqual([true, false, false]);
    expect(within(apps).getAllByText("its check only")).toHaveLength(3);
    // None comes in as an app, on a board or off.
    expect(within(apps).queryByText(/on no board|not on boards/)).toBeNull();
    await user.click(screen.getByRole("button", { name: "Add 1 item" }));
    expect((sent[1].body as { apps: unknown[] }).apps).toEqual([previewed.apps[0]]);
    await screen.findByText("Added checks for 1 app you had. Reloading…");
    unmount();
    render(
      <ToastProvider>
        <ImportFrom checksOn={false} />
      </ToastProvider>
    );
    const note = await screen.findByRole("status");
    expect(note.textContent).toContain("2 checks weren't brought in: NAS and Router have another check. Read the files again to bring them in.");
    expect(note.textContent).toContain("Status checks are off");
    expect(within(note).getByRole("link", { name: "Open Monitors" })).toBeTruthy();
  });

  // #1474: "checked as before, or not at all" covered both.
  it("says which of the checks left behind have another in their place, and which none", async () => {
    sessionStorage.setItem("ctrlcenter:imported", JSON.stringify({ apps: 1, unchecked: [{ name: "NAS", checked: true }, { name: "Wiki", checked: false }] }));
    render(
      <ToastProvider>
        <ImportFrom />
      </ToastProvider>
    );
    expect((await screen.findByRole("status")).textContent).toContain("2 checks weren't brought in: NAS has another check, and Wiki has none.");
  });

  it("reads what's pasted, shows it with what's new picked, and adds the picks", async () => {
    const user = userEvent.setup();
    render(
      <ToastProvider>
        <ImportFrom />
      </ToastProvider>
    );
    expect(screen.getByRole("button", { name: "Read" })).toHaveProperty("disabled", true);
    // What's pasted is saved only by Read: it holds a load of the page for
    // good (whenFree.ts), nothing marking it kept.
    expect(screen.getByLabelText("Or paste a file").closest("[data-text-kept]")).toBeNull();
    await user.type(screen.getByLabelText("Or paste a file"), "- Media: x");
    await user.click(screen.getByRole("button", { name: "Read" }));
    expect(sent[0]).toEqual({ url: "/api/config/import/preview", body: { files: [{ name: "Pasted text", text: "- Media: x" }] } });

    await screen.findByText("Pasted text");
    const apps = screen.getByRole("group", { name: /Apps/ });
    const plex = within(apps).getByRole("checkbox", { name: /Plex/ }) as HTMLInputElement;
    const wiki = within(apps).getByRole("checkbox", { name: /Wiki/ }) as HTMLInputElement;
    // What's here already starts unpicked, and says so.
    expect([plex.checked, wiki.checked]).toEqual([true, false]);
    expect(within(apps).getByText("already here")).toBeTruthy();
    expect(screen.getByText("A note.")).toBeTruthy();
    expect(screen.getByText(/Not brought in: 1/)).toBeTruthy();
    // #779: what a check brings is said, and what's left out is open.
    expect(within(apps).getByText("plex.lan · Media · HTTP check · up on 200-299, 401 · every 1 min · 2 retries · certificate watched")).toBeTruthy();
    expect(screen.getByText(/Not brought in: 1/).closest("details")?.open).toBe(true);

    // A group's box picks or drops all of it.
    const integrations = screen.getByRole("group", { name: /Integrations/ });
    await user.click(within(integrations).getAllByRole("checkbox")[0]);
    expect(screen.getByRole("button", { name: "Add 1 item" })).toBeTruthy();
    await user.click(within(integrations).getAllByRole("checkbox")[0]);
    await user.click(screen.getByRole("button", { name: "Add 2 items" }));
    expect(sent[1].url).toBe("/api/config/import");
    expect(sent[1].body).toEqual({
      apps: [PREVIEW.apps[0]],
      bookmarks: [],
      integrations: PREVIEW.integrations,
      channels: [],
      layout: false,
      everyone: false,
      icons: {},
    });
    await screen.findByText("Added 1 app and 1 integration. Reloading…");
    // Added, and the page about to reload: no second press (#657).
    expect(screen.getByRole("button", { name: "Added" })).toHaveProperty("disabled", true);
    expect(screen.getByRole("button", { name: "Start over" })).toHaveProperty("disabled", true);
    // Kept for the page the reload brings (#739).
    expect(JSON.parse(sessionStorage.getItem("ctrlcenter:imported")!)).toEqual({
      apps: 1,
      bookmarks: 0,
      integrations: 1,
      channels: 0,
      // What was left behind, said again after it (#914).
      left: PREVIEW.skipped,
      leftMore: 0,
      came: { count: 1, list: [{ what: "Sonarr", why: "A note." }] },
      at: expect.any(Number),
    });
    sessionStorage.clear();
  });

  // #739: the reload took the toast with it, and nothing said that checks
  // and alerts were still off.
  it("says after the reload what came in, where, and what's still off", async () => {
    sessionStorage.setItem("ctrlcenter:imported", JSON.stringify({ apps: 2, bookmarks: 0, integrations: 1, channels: 1 }));
    // Kept in sight as Earlier versions fills in above it, until they press or
    // scroll: it ended up off the bottom of the screen.
    let grown = () => {};
    const watched: Element[] = [];
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(then: () => void) {
          grown = then;
        }
        observe(el: Element) {
          watched.push(el);
        }
        disconnect() {
          grown = () => {};
        }
      }
    );
    const shown = vi.fn();
    const had = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = shown;
    const view = render(
      <ToastProvider>
        <ImportFrom checksOn={false} alertsOn={false} />
      </ToastProvider>
    );
    const note = await screen.findByRole("status");
    expect(note.textContent).toContain("Added 2 apps, 1 integration and 1 alert channel.");
    expect(within(note).getByRole("link", { name: "Open Apps" }).getAttribute("href")).toBe("/admin/apps");
    within(note).getByRole("link", { name: "Open Integrations" });
    expect(note.textContent).toContain("Status checks are off");
    expect(note.textContent).toContain("Alerts are off");
    expect(document.activeElement).toBe(note);
    expect(shown).toHaveBeenCalledTimes(1);
    // The body is as tall as the window: what's in it is what grows.
    expect(watched).toContain(view.container);
    grown();
    expect(shown.mock.contexts).toEqual([note, note]);
    fireEvent.wheel(window);
    grown();
    expect(shown).toHaveBeenCalledTimes(2);
    Element.prototype.scrollIntoView = had;
    vi.unstubAllGlobals();
    // Where an integration's numbers go on a board (#934).
    expect(note.textContent).toContain("add an Integration card for it to a board under Boards & widgets");
    // Said again by a second mount on this page (#934), and gone with the
    // page.
    view.unmount();
    render(
      <ToastProvider>
        <ImportFrom checksOn={false} alertsOn={false} />
      </ToastProvider>
    );
    expect((await screen.findByRole("status")).textContent).toContain("Added 2 apps, 1 integration and 1 alert channel.");
    window.dispatchEvent(new Event("pagehide"));
    expect(sessionStorage.getItem("ctrlcenter:imported")).toBeNull();
  });

  // #1419: "Add its password", and two more like it, went with the preview.
  describe("what's left to add", () => {
    const TODO = "Add its password: Homepage had a token made from it.";
    const show = () =>
      render(
        <ToastProvider>
          <ImportFrom />
        </ToastProvider>
      );

    it("is kept for the page the reload brings, by each one's own settings", async () => {
      const user = userEvent.setup();
      const music = { ...PREVIEW.integrations[0], ref: "integration:1", type: "navidrome" as const, name: "Music", note: `${TODO} And more.`, todo: TODO };
      previewed = { ...PREVIEW, apps: [], skipped: [], integrations: [PREVIEW.integrations[0], music, { ...music, ref: "integration:2", name: "Not picked" }] };
      vi.mocked(fetch).mockImplementation(async (url, init) => {
        sent.push({ url: String(url), body: JSON.parse(String(init?.body ?? "null")) });
        return Response.json(String(url).endsWith("/preview") ? previewed : { apps: 0, bookmarks: 0, integrations: 2, channels: 0, integrationIds: ["sonarr", "navidrome-1a2b3c"] });
      });
      show();
      await user.type(screen.getByLabelText("Or paste a file"), "x");
      await user.click(screen.getByRole("button", { name: "Read" }));
      await user.click(await screen.findByRole("checkbox", { name: /Not picked/ }));
      await user.click(screen.getByRole("button", { name: "Add 2 items" }));
      await screen.findByText("Added 2 integrations. Reloading…");
      expect(JSON.parse(sessionStorage.getItem("ctrlcenter:imported")!).todo).toEqual([{ id: "navidrome-1a2b3c", name: "Music", what: TODO, had: { username: "", password: "" } }]);
    });

    it("stays there to come back to, until it's said to be done", async () => {
      const user = userEvent.setup();
      const kept = [
        { id: "navidrome", name: "Music", what: TODO },
        { id: "paperless", name: "Papers", what: "Add its API token." },
      ];
      sessionStorage.setItem("ctrlcenter:imported", JSON.stringify({ apps: 0, bookmarks: 0, integrations: 3, channels: 0, todo: kept, at: 1 }));
      const first = show();
      expect((await screen.findByRole("status")).textContent).toContain("Added 3 integrations.");
      const list = () => within(screen.getByRole("region", { name: "Still to add to 2 integrations" })).getAllByRole("listitem");
      expect(list().map((li) => li.textContent)).toEqual([`Music: ${TODO}`, "Papers: Add its API token."]);
      expect(within(list()[0]).getByRole("link", { name: "Music" }).getAttribute("href")).toBe("/admin/integrations?edit=navidrome");
      // Off to the first one's settings, and back: the rest of the note is
      // said, this isn't.
      first.unmount();
      window.dispatchEvent(new Event("pagehide"));
      const second = show();
      await screen.findByText(`: ${TODO}`);
      expect(screen.queryByRole("status")).toBeNull();
      expect(screen.queryByText(/Added/)).toBeNull();
      expect(document.activeElement).toBe(document.body);
      await user.click(screen.getByRole("button", { name: "Done with these" }));
      expect(screen.queryByText(`: ${TODO}`)).toBeNull();
      second.unmount();
      expect(sessionStorage.getItem("ctrlcenter:imported")).toBeNull();
    });
  });

  // #1419's second try-out: "Music: Add its password" of a Music that had it
  // and worked.
  it("leaves out what has been added since, and is gone with the last of it", async () => {
    const music = { id: "navidrome", name: "Music", what: "Add its password.", had: { password: "" } };
    const papers = { id: "paperless", name: "Papers", what: "Set PAPERS for CtrlCenter too.", had: { apiKey: "${PAPERS}" } };
    sessionStorage.setItem("ctrlcenter:imported", JSON.stringify({ todo: [music, papers, { ...music, id: "gone", name: "Gone" }, { name: "Older", what: "Add its key." }], kept: true, at: 1 }));
    const page = (password: string, apiKey: string) => (
      <ToastProvider>
        <ImportFrom integrations={[{ id: "navidrome", username: "sam", password, apiKey: "" }, { id: "paperless", username: "", password: "", apiKey }]} />
      </ToastProvider>
    );
    const { rerender } = render(page("", "${PAPERS}"));
    const names = () => screen.queryAllByRole("link").map((a) => a.textContent).filter((t) => ["Music", "Papers", "Gone", "Older"].includes(t!));
    await waitFor(() => expect(names()).toEqual(["Music", "Papers", "Older"]));
    rerender(page("••••••••", "${PAPERS}"));
    expect(names()).toEqual(["Papers", "Older"]);
    expect(screen.getByText("Still to add to 2 integrations")).toBeTruthy();
    sessionStorage.setItem("ctrlcenter:imported", JSON.stringify({ todo: [music, papers], kept: true, at: 2 }));
    cleanup();
    render(page("••••••••", "••••••••"));
    expect(screen.queryByText(/Still to add/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Done with these" })).toBeNull();
  });

  // Admin pages change without a reload: once seen, it's said, and a later
  // visit to the page doesn't say it again (#934).
  it("forgets the note once it's been on show a few seconds", () => {
    vi.useFakeTimers();
    try {
      sessionStorage.setItem("ctrlcenter:imported", JSON.stringify({ apps: 1, bookmarks: 0, integrations: 0, channels: 0, at: 1 }));
      const view = render(
        <ToastProvider>
          <ImportFrom />
        </ToastProvider>
      );
      expect(screen.getByRole("status").textContent).toContain("Added 1 app.");
      act(() => vi.advanceTimersByTime(4000));
      expect(sessionStorage.getItem("ctrlcenter:imported")).not.toBeNull();
      act(() => vi.advanceTimersByTime(1000));
      expect(sessionStorage.getItem("ctrlcenter:imported")).toBeNull();
      view.unmount();
      render(
        <ToastProvider>
          <ImportFrom />
        </ToastProvider>
      );
      expect(screen.queryByRole("status")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("says nothing of checks and alerts that are on", async () => {
    sessionStorage.setItem("ctrlcenter:imported", JSON.stringify({ apps: 1, bookmarks: 0, integrations: 0, channels: 1 }));
    render(
      <ToastProvider>
        <ImportFrom checksOn alertsOn />
      </ToastProvider>
    );
    const note = await screen.findByRole("status");
    expect(note.textContent).not.toContain("off");
  });

  it("says when more integrations are picked than fit, and holds Add (#657)", async () => {
    const user = userEvent.setup();
    previewed = {
      ...PREVIEW,
      integrations: [PREVIEW.integrations[0], { ...PREVIEW.integrations[0], ref: "integration:1", url: "http://sonarr2:8989" }],
      integrationRoom: 1,
    };
    render(
      <ToastProvider>
        <ImportFrom />
      </ToastProvider>
    );
    await user.type(screen.getByLabelText("Or paste a file"), "x");
    await user.click(screen.getByRole("button", { name: "Read" }));
    // No more start picked than fit (#914): all of them were, past the room.
    const integrations = await screen.findByRole("group", { name: /Integrations/ });
    expect(within(integrations).getAllByRole("checkbox").slice(1).map((c) => (c as HTMLInputElement).checked)).toEqual([true, false]);
    expect(screen.getByText(`Only 1 more integration fits, as CtrlCenter keeps ${MAX_INTEGRATIONS}: the first starts picked.`)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add 2 items" })).toHaveProperty("disabled", false);
    await user.click(within(integrations).getByRole("checkbox", { name: /sonarr2/ }));
    expect(screen.getByText(`Only 1 more integration fits: CtrlCenter keeps ${MAX_INTEGRATIONS}. Unpick 1.`)).toBeTruthy();
    // Held, it says what to do rather than offering to add (#914).
    expect(screen.getByRole("button", { name: "Unpick 1 integration" })).toHaveProperty("disabled", true);
    await user.click(within(integrations).getByRole("checkbox", { name: /sonarr2/ }));
    expect(screen.queryByText(/Unpick 1\./)).toBeNull();
  });

  // #914: a Docker host reached with TLS was ticked though its row said it
  // wouldn't work; a socket left behind had no way on; and after Add it
  // wasn't mentioned again.
  it("holds what won't work as it comes, links to where to connect what's left, and says it again after the reload", async () => {
    const user = userEvent.setup();
    const docker = (ref: string, name: string, held = false) => ({
      ref,
      type: "docker" as const,
      name,
      url: `http://${name}:2375`,
      username: "",
      password: "",
      apiKey: "",
      ...(held ? { held: true, note: "Homepage reached it with TLS certificates." } : {}),
    });
    const left = { what: "The Docker host local", why: "It's a socket on Homepage's machine.", page: "integrations" as const };
    previewed = { ...PREVIEW, apps: [], integrations: [docker("integration:0", "nas"), docker("integration:1", "secure", true)], skipped: [left] };
    render(
      <ToastProvider>
        <ImportFrom />
      </ToastProvider>
    );
    await user.type(screen.getByLabelText("Or paste a file"), "x");
    await user.click(screen.getByRole("button", { name: "Read" }));
    const integrations = await screen.findByRole("group", { name: /Integrations/ });
    const [kind, nas, secure] = within(integrations).getAllByRole("checkbox") as HTMLInputElement[];
    expect([kind.checked, nas.checked, secure.checked]).toEqual([true, true, false]);
    const skipped = screen.getByText(/Not brought in: 1/).closest("details")!;
    // In a new tab: here it would leave the files and the picks behind.
    const link = within(skipped).getByRole("link", { name: "Open Integrations in a new tab" });
    expect([link.getAttribute("href"), link.getAttribute("target")]).toEqual(["/admin/integrations", "_blank"]);
    await user.click(screen.getByRole("button", { name: "Add 1 item" }));
    await screen.findByText(/Reloading/);
    expect(JSON.parse(sessionStorage.getItem("ctrlcenter:imported")!)).toMatchObject({ left: [left], leftMore: 0 });
  });

  // What to do by hand went with the preview.
  it("keeps what it said of the items picked, and says it again after the reload", async () => {
    const user = userEvent.setup();
    const app = (ref: string, name: string, note?: string) => ({ ref, name, subtitle: "", url: `http://${name}.lan`, icon: "", group: "", check: { monitor: true, checkType: "http" as const }, ...(note ? { note } : {}) });
    const redirect = "It followed redirects; a redirect counts as up too.";
    previewed = { ...PREVIEW, apps: [app("app:0", "wiki", redirect), app("app:1", "plex", redirect), app("app:2", "nas"), app("app:3", "job", "It waits a week at most."), { ...app("app:4", "films", "films here is at films.org: tick it to add this one as well."), exists: true, elsewhere: true }], integrations: [] };
    const { unmount } = render(
      <ToastProvider>
        <ImportFrom />
      </ToastProvider>
    );
    await user.type(screen.getByLabelText("Or paste a file"), "x");
    await user.click(screen.getByRole("button", { name: "Read" }));
    const apps = await screen.findByRole("group", { name: /Apps/ });
    // One left out has nothing to say of it.
    await user.click(within(apps).getByRole("checkbox", { name: /job/ }));
    // Nor has one ticked anything left of being told it could be.
    await user.click(within(apps).getByRole("checkbox", { name: /films/ }));
    await user.click(screen.getByRole("button", { name: "Add 4 items" }));
    await screen.findByText(/Reloading/);
    unmount();
    render(
      <ToastProvider>
        <ImportFrom />
      </ToastProvider>
    );
    const came = (await screen.findByText("Came in with a note: 2")).closest("details")!;
    expect(came.open).toBe(true);
    expect([...came.querySelectorAll("li")].map((li) => li.textContent)).toEqual([`wiki and plex: ${redirect}`]);
    sessionStorage.clear();
  });

  it("says after the reload what was left behind", async () => {
    sessionStorage.setItem(
      "ctrlcenter:imported",
      JSON.stringify({ apps: 0, bookmarks: 0, integrations: 1, channels: 0, left: [{ what: "The Docker host local", why: "It's a socket.", page: "integrations" }], leftMore: 0 })
    );
    render(
      <ToastProvider>
        <ImportFrom />
      </ToastProvider>
    );
    const note = await screen.findByRole("status");
    // Beside the status, not in it: showing more of it would have a screen
    // reader read the whole note again.
    expect(note.textContent).not.toContain("Not brought in");
    const left = screen.getByText(/Not brought in: 1/).closest("details")!;
    expect(left.open).toBe(true);
    expect(left.textContent).toContain("The Docker host local: It's a socket.");
    // Nothing to lose after the reload: the link is the page's own.
    expect(within(left).getByRole("link", { name: "Open Integrations" }).getAttribute("target")).toBeNull();
    sessionStorage.clear();
  });

  // #934: the held button said "Nothing picked" whatever left nothing to add.
  it("says why there's nothing to add, and calls an app without a check what it is", async () => {
    const user = userEvent.setup();
    const read = async (preview: ImportPreview) => {
      previewed = preview;
      const view = render(
        <ToastProvider>
          <ImportFrom />
        </ToastProvider>
      );
      await user.type(screen.getByLabelText("Or paste a file"), "x");
      await user.click(screen.getByRole("button", { name: "Read" }));
      await screen.findByText("Pasted text");
      return view;
    };
    let view = await read({ ...PREVIEW, apps: PREVIEW.apps.map((a) => ({ ...a, exists: true })), integrations: [] });
    expect(screen.getByRole("button", { name: "All of it is here already" })).toHaveProperty("disabled", true);
    expect(within(screen.getByRole("group", { name: /Apps/ })).getByRole("checkbox", { name: /Wiki.*no status check/ })).toBeTruthy();
    view.unmount();
    view = await read({ ...PREVIEW, apps: [], integrations: [] });
    expect(screen.getByRole("button", { name: "Nothing to add" })).toHaveProperty("disabled", true);
    view.unmount();
  });

  // #934: a source's notes said how things would come in, though none
  // would; and the preview showed an address's host, not its path.
  it("says when everything is here already, without the source's notes, and shows an address's path", async () => {
    const user = userEvent.setup();
    previewed = {
      ...PREVIEW,
      files: [{ name: "db.sqlite", as: "Flame", notes: ["Here they all come in, in the Apps group."] }],
      apps: [{ ...PREVIEW.apps[0], url: "http://192.168.1.2/admin", exists: true }],
      integrations: [],
    };
    render(
      <ToastProvider>
        <ImportFrom />
      </ToastProvider>
    );
    await user.type(screen.getByLabelText("Or paste a file"), "x");
    await user.click(screen.getByRole("button", { name: "Read" }));
    expect(await screen.findByText("Everything in it is here already.")).toBeTruthy();
    expect(screen.queryByText(/Here they all come in/)).toBeNull();
    expect(screen.getByText(/^192\.168\.1\.2\/admin · Media/)).toBeTruthy();
  });

  // #1138: with only an app of the same name, at another address, it said
  // everything was here already.
  it("doesn't take an app of the same name elsewhere for one that's here", async () => {
    const user = userEvent.setup();
    previewed = {
      ...PREVIEW,
      files: [{ name: "config.yml", as: "Homer" }],
      apps: [{ ...PREVIEW.apps[0], exists: true, elsewhere: true, note: "Plex here is at 10.0.0.9:32400: tick it to add this one as well." }],
      integrations: [],
    };
    render(
      <ToastProvider>
        <ImportFrom />
      </ToastProvider>
    );
    await user.type(screen.getByLabelText("Or paste a file"), "x");
    await user.click(screen.getByRole("button", { name: "Read" }));
    const row = await screen.findByRole("checkbox", { name: /Plex same name here/ });
    expect((row as HTMLInputElement).checked).toBe(false);
    expect(screen.queryByText(/is here already/)).toBeNull();
    expect(screen.getByRole("button", { name: "Nothing picked" })).toHaveProperty("disabled", true);
    await user.click(row);
    expect(screen.getByRole("button", { name: "Add 1 item" })).toHaveProperty("disabled", false);
  });

  // #1136: the note spoke only of the integrations' cards.
  it.each([
    [{ apps: 7, groups: ["Media", "Network"] }, "7 of the apps aren't on the home page: no card there shows their groups, Media and Network. Add an Applications card for them under Boards & widgets."],
    [{ apps: 10, groups: ["A", "B", "C", "D", "E"] }, "The apps aren't on the home page: no card there shows their groups, A, B, C and 2 more. Add an Applications card for them under Boards & widgets."],
    [{ apps: 1, groups: ["Media"] }, "One of the apps isn't on the home page: no card there shows the group Media. Add an Applications card for it under Boards & widgets."],
    [{ apps: 2, groups: ["Media", ""] }, "2 of the apps aren't on the home page: no card there shows the group Media, or apps in no group. Add an Applications card for them under Boards & widgets."],
  ])("says after adding which apps the home page doesn't show: %o", async (offHome, line) => {
    sessionStorage.setItem("ctrlcenter:imported", JSON.stringify({ apps: 10, bookmarks: 0, integrations: 0, channels: 0, cards: 0, offHome, at: 1 }));
    render(
      <ToastProvider>
        <ImportFrom />
      </ToastProvider>
    );
    const note = await screen.findByText(/on the home page: no card/);
    expect(note.textContent).toBe(line);
    expect(within(note).getByRole("link", { name: "Boards & widgets" }).getAttribute("href")).toBe("/admin/boards");
  });

  // #775: a push check hears nothing until its job calls its new address.
  it("says how often a push check is expected, and after adding where its address is", async () => {
    const user = userEvent.setup();
    previewed = {
      ...PREVIEW,
      apps: [{ ref: "app:0", name: "Nightly backup", subtitle: "", url: "", icon: "", group: "Jobs", onBoards: false, check: { monitor: true, checkType: "push", interval: 1440 } }],
      integrations: [],
    };
    const { unmount } = render(
      <ToastProvider>
        <ImportFrom />
      </ToastProvider>
    );
    await user.type(screen.getByLabelText("Or paste a file"), "x");
    await user.click(screen.getByRole("button", { name: "Read" }));
    await screen.findByText("Jobs · push check · expected every day · not on boards");
    unmount();
    const pushes = Array.from({ length: 10 }, (_, i) => ({ id: `job ${i}`, name: `Job ${i}` }));
    const note = async (n: number) => {
      sessionStorage.setItem("ctrlcenter:imported", JSON.stringify({ apps: n, bookmarks: 0, integrations: 0, channels: 0, pushes: pushes.slice(0, n), at: n }));
      const shown = render(
        <ToastProvider>
          <ImportFrom />
        </ToastProvider>
      );
      const said = await screen.findByText(/new address/);
      const list = screen.getByRole("region", { name: said.textContent! });
      return { list, said: said.textContent, unmount: shown.unmount };
    };
    // Without them, as when they can't be had, each one's own page has it.
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({}, { status: 500 })));
    const one = await note(1);
    expect(one.said).toBe("A push check waits for its job to call its new address:");
    expect(within(one.list).getByRole("link", { name: "Job 0" }).getAttribute("href")).toBe("/admin/apps?edit=job%200&section=monitoring");
    one.unmount();
    vi.stubGlobal("fetch", vi.fn(async () => Response.json(pushes.map((p, i) => ({ ...p, pushToken: `tok${i}` })))));
    const ten = await note(10);
    expect(ten.said).toBe("10 push checks wait for their jobs to call their new addresses:");
    expect((await within(ten.list).findByLabelText<HTMLTextAreaElement>("Push URL for Job 4")).value).toBe(`${window.location.origin}/api/push/tok4`);
    expect(within(ten.list).queryByLabelText("Push URL for Job 5")).toBeNull();
    await user.click(within(ten.list).getByRole("button", { name: "Show the other 5" }));
    within(ten.list).getByLabelText("Push URL for Job 9");
    // As good as keys, they aren't kept with the note.
    expect(JSON.stringify(sessionStorage)).not.toContain("tok4");
  });

  // #934: ticking the kind's box took the rows already here, and adding
  // made second copies of them.
  it("leaves what's here already to be ticked on purpose", async () => {
    const user = userEvent.setup();
    render(
      <ToastProvider>
        <ImportFrom />
      </ToastProvider>
    );
    await user.type(screen.getByLabelText("Or paste a file"), "x");
    await user.click(screen.getByRole("button", { name: "Read" }));
    const apps = await screen.findByRole("group", { name: /Apps/ });
    const kind = within(apps).getAllByRole("checkbox")[0] as HTMLInputElement;
    const wiki = within(apps).getByRole("checkbox", { name: /Wiki/ }) as HTMLInputElement;
    // Plex, new, is picked; Wiki, here already, isn't: the box counts as all.
    expect(kind.checked).toBe(true);
    await user.click(kind);
    expect(within(apps).getAllByRole("checkbox").slice(1).every((c) => !(c as HTMLInputElement).checked)).toBe(true);
    await user.click(kind);
    expect((within(apps).getByRole("checkbox", { name: /Plex/ }) as HTMLInputElement).checked).toBe(true);
    expect(wiki.checked).toBe(false);
  });

  // #934, #874: a large file's preview listed every row.
  it("shows a long kind's first rows, and the rest when asked, the focus on the first of them", async () => {
    const user = userEvent.setup();
    const app = (i: number) => ({ ...PREVIEW.apps[0], ref: `app:${i}`, name: `App ${i}`, url: `https://app${i}.lan` });
    const skipped = Array.from({ length: 45 }, (_, i) => ({ what: `Thing ${i}`, why: "Why." }));
    previewed = { ...PREVIEW, apps: Array.from({ length: 75 }, (_, i) => app(i)), integrations: [], skipped };
    render(
      <ToastProvider>
        <ImportFrom />
      </ToastProvider>
    );
    await user.type(screen.getByLabelText("Or paste a file"), "x");
    await user.click(screen.getByRole("button", { name: "Read" }));
    const apps = await screen.findByRole("group", { name: /Apps/ });
    expect(within(apps).getAllByRole("checkbox")).toHaveLength(31);
    // The kind's box and the count still take them all.
    expect(within(apps).getByText("75 of 75")).toBeTruthy();
    await user.click(within(apps).getByRole("button", { name: "Show the other 45" }));
    expect(within(apps).getAllByRole("checkbox")).toHaveLength(76);
    await waitFor(() => expect(document.activeElement).toBe(within(apps).getByRole("checkbox", { name: /App 30/ })));
    expect(screen.getAllByText(/^Thing \d+$/)).toHaveLength(30);
    await user.click(screen.getByRole("button", { name: "Show the other 15" }));
    expect(screen.getAllByText(/^Thing \d+$/)).toHaveLength(45);
  });

  // #934, #874: after Read, removing a file and Start over, the focus fell
  // to the page.
  it("keeps the keyboard's place after Read, removing a file and Start over", async () => {
    const user = userEvent.setup();
    render(
      <ToastProvider>
        <ImportFrom />
      </ToastProvider>
    );
    const files = ["a.yaml", "b.yaml", "c.yaml"].map((n) => new File(["a: 1"], n, { type: "application/yaml" }));
    await user.upload(screen.getByLabelText("Files to bring in"), files);
    await screen.findByText("c.yaml");
    await user.click(screen.getByRole("button", { name: "Remove b.yaml" }));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Remove c.yaml" })));
    await user.click(screen.getByRole("button", { name: "Remove c.yaml" }));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Remove a.yaml" })));
    await user.click(screen.getByRole("button", { name: "Remove a.yaml" }));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Choose files" })));
    await user.type(screen.getByLabelText("Or paste a file"), "x");
    await user.click(screen.getByRole("button", { name: "Read" }));
    const list = await screen.findByRole("list", { name: "Files read" });
    await waitFor(() => expect(document.activeElement).toBe(list));
    await user.click(screen.getByRole("button", { name: "Start over" }));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Choose files" })));
  });

  it("counts pasted text as one of the files it reads (#657)", async () => {
    const user = userEvent.setup();
    render(
      <ToastProvider>
        <ImportFrom />
      </ToastProvider>
    );
    const files = Array.from({ length: 10 }, (_, i) => new File(["a: 1"], `f${i}.yaml`, { type: "application/yaml" }));
    await user.upload(screen.getByLabelText("Files to bring in"), files);
    await screen.findByText("f9.yaml");
    await user.type(screen.getByLabelText("Or paste a file"), "x");
    await user.click(screen.getByRole("button", { name: "Read" }));
    expect(await screen.findByText(/10 files at most, pasted text counting as one/)).toBeTruthy();
    expect(sent).toEqual([]);
  });
});

// #662: Uptime Kuma's monitors come in as checks, on no board, and the
// preview says so.
describe("Bring in Uptime Kuma's checks (#662)", () => {
  it("marks the checks that come in off boards, and says how to put one on", async () => {
    const check = (ref: string, name: string) => ({
      ref,
      name,
      subtitle: "",
      url: `http://${name.toLowerCase()}.lan`,
      icon: "",
      group: "Uptime Kuma",
      check: { monitor: true, checkType: "icmp" as const },
      onBoards: false,
    });
    previewed = { ...PREVIEW, files: [{ name: "kuma.json", as: "Uptime Kuma backup" }], apps: [check("app:0", "Router"), check("app:1", "DNS")], integrations: [] };
    const user = userEvent.setup();
    render(
      <ToastProvider>
        <ImportFrom />
      </ToastProvider>
    );
    await user.type(screen.getByLabelText("Or paste a file"), "kuma");
    await user.click(screen.getByRole("button", { name: "Read" }));
    const apps = await screen.findByRole("group", { name: /Apps/ });
    expect(within(apps).getByText(/These come in as checks, on no board/)).toBeTruthy();
    expect(within(apps).getByText("router.lan · Uptime Kuma · ping · not on boards")).toBeTruthy();
  });

  // #1474: a file read again led with "9 of these come in as checks", when
  // all nine were here and none was picked.
  it("counts the checks that would come in, not those here already or paused", async () => {
    const check = (ref: string, name: string, exists: boolean) => ({ ref, name, subtitle: "", url: exists ? "" : `http://${name.toLowerCase()}.lan`, icon: "", group: "Uptime Kuma", check: { monitor: true, checkType: "icmp" as const }, onBoards: false, ...(exists ? { exists } : {}) });
    previewed = { ...PREVIEW, files: [{ name: "kuma.json", as: "Uptime Kuma backup" }], apps: [check("app:0", "Router", true), check("app:1", "DNS", true), check("app:2", "Printer", false), { ...check("app:3", "Paused", false), check: { monitor: false, checkType: "icmp" as const } }], integrations: [] };
    const user = userEvent.setup();
    render(
      <ToastProvider>
        <ImportFrom />
      </ToastProvider>
    );
    await user.type(screen.getByLabelText("Or paste a file"), "kuma");
    await user.click(screen.getByRole("button", { name: "Read" }));
    const apps = await screen.findByRole("group", { name: /Apps/ });
    expect(within(apps).getByText(/on no board/).textContent).toMatch(/^One of these comes in as a check, .* puts it on the boards\.$/);
    // One ticked all the same would come in too.
    await user.click(within(apps).getByRole("checkbox", { name: /Router/ }));
    expect(within(apps).getByText(/on no board/).textContent).toMatch(/^2 of these come in as checks/);
    await user.click(within(apps).getByRole("checkbox", { name: /Router/ }));
    await user.click(within(apps).getByRole("checkbox", { name: /Printer/ }));
    expect(within(apps).getByText(/^One of these/)).toBeTruthy();
  });

  // #874: the codes a check starts with when the source named none, a
  // check's timeout and a JSON query's path weren't shown.
  it("shows the codes a check starts with, its timeout, and a JSON query", async () => {
    const check = (ref: string, name: string, c: ImportPreview["apps"][number]["check"]) => ({
      ref,
      name,
      subtitle: "",
      url: `http://${name.toLowerCase()}.lan`,
      icon: "",
      group: "Uptime Kuma",
      check: c,
      onBoards: false,
    });
    previewed = {
      ...PREVIEW,
      apps: [
        check("app:0", "Site", { monitor: true, checkType: "http", timeout: 48 }),
        check("app:1", "Power", { monitor: true, checkType: "json", jsonQuery: "$.watts" }),
      ],
      integrations: [],
    };
    const user = userEvent.setup();
    render(
      <ToastProvider>
        <ImportFrom />
      </ToastProvider>
    );
    await user.type(screen.getByLabelText("Or paste a file"), "kuma");
    await user.click(screen.getByRole("button", { name: "Read" }));
    const apps = await screen.findByRole("group", { name: /Apps/ });
    expect(within(apps).getByText("site.lan · Uptime Kuma · HTTP check · up on 200-399 · gives up after 48 s · not on boards")).toBeTruthy();
    expect(within(apps).getByText("power.lan · Uptime Kuma · JSON query $.watts · up on 200-399 · not on boards")).toBeTruthy();
  });

  it("says nothing of boards for apps that are tiles", async () => {
    const user = userEvent.setup();
    render(
      <ToastProvider>
        <ImportFrom />
      </ToastProvider>
    );
    await user.type(screen.getByLabelText("Or paste a file"), "- Media: x");
    await user.click(screen.getByRole("button", { name: "Read" }));
    const apps = await screen.findByRole("group", { name: /Apps/ });
    expect(within(apps).queryByText(/on no board/)).toBeNull();
    expect(within(apps).queryByText(/not on boards/)).toBeNull();
  });

  // #778: Homepage's layout, offered for a file with two groups or more.
  it("offers a card per group for the groups picked, and sends it only when ticked", async () => {
    const user = userEvent.setup();
    const tools = { ...PREVIEW.apps[0], ref: "app:2", name: "Grafana", url: "https://grafana.lan", group: "Tools" };
    previewed = { ...PREVIEW, apps: [PREVIEW.apps[0], tools], integrations: [], layoutGroups: ["Media", "Tools"] };
    render(
      <ToastProvider>
        <ImportFrom />
      </ToastProvider>
    );
    await user.type(screen.getByLabelText("Or paste a file"), "x");
    await user.click(screen.getByRole("button", { name: "Read" }));
    const box = (await screen.findByRole("checkbox", { name: /Lay out the home page as Homepage had it/ })) as HTMLInputElement;
    expect(box.checked).toBe(false);
    expect(screen.getByText(/Media, Tools/)).toBeTruthy();
    await user.click(box);
    // Unpicking Tools leaves one group: no offer, and none sent.
    await user.click(within(screen.getByRole("group", { name: /Apps/ })).getByRole("checkbox", { name: /Grafana/ }));
    expect(screen.queryByRole("checkbox", { name: /Lay out the home page/ })).toBeNull();
    await user.click(within(screen.getByRole("group", { name: /Apps/ })).getByRole("checkbox", { name: /Grafana/ }));
    await user.click(screen.getByRole("button", { name: "Add 2 items" }));
    expect(sent.at(-1)?.body).toMatchObject({ layout: true });
  });

  // #914: the offer named two groups and dropped a third without a word,
  // its apps all here already.
  it("says which of the file's groups the layout offer leaves out, and why", async () => {
    const user = userEvent.setup();
    const tools = { ...PREVIEW.apps[0], ref: "app:2", name: "Grafana", url: "https://grafana.lan", group: "Tools" };
    const net = { ...PREVIEW.apps[0], ref: "app:3", name: "Router", url: "https://router.lan", group: "Network", exists: true };
    previewed = { ...PREVIEW, apps: [PREVIEW.apps[0], tools, net], integrations: [], layoutGroups: ["Media", "Tools", "Network"] };
    render(
      <ToastProvider>
        <ImportFrom />
      </ToastProvider>
    );
    await user.type(screen.getByLabelText("Or paste a file"), "x");
    await user.click(screen.getByRole("button", { name: "Read" }));
    await screen.findByRole("checkbox", { name: /Lay out the home page as Homepage had it/ });
    expect(screen.getByText(/Network isn't among them: its apps are here already\./)).toBeTruthy();
  });

  // Flame (#756): a database or a zip goes as its bytes, and an icon that
  // came with it shows in the preview and goes back with the picks.
  it("sends a Flame database as its bytes, and its notes and icons come back", async () => {
    const user = userEvent.setup();
    const png = "data:image/png;base64,iVBORw0KGgo=";
    previewed = {
      ...PREVIEW,
      files: [{ name: "db.sqlite", as: "Flame", notes: ["Flame showed 1 app to everyone."] }],
      apps: [{ ...PREVIEW.apps[0], icon: "imported:0123456789abcdef" }],
      integrations: [],
      icons: { "0123456789abcdef": png, fedcba9876543210: png },
    };
    render(
      <ToastProvider>
        <ImportFrom />
      </ToastProvider>
    );
    await user.upload(screen.getByLabelText("Files to bring in"), new File([new Uint8Array([83, 81, 76])], "db.sqlite"));
    await user.click(screen.getByRole("button", { name: "Read" }));
    expect(sent[0].body).toEqual({ files: [{ name: "db.sqlite", text: "", data: "U1FM" }] });
    await screen.findByText("Flame showed 1 app to everyone.");
    await user.click(screen.getByRole("button", { name: "Add 1 item" }));
    expect((sent[1].body as { icons: unknown }).icons).toEqual({ "0123456789abcdef": png });
  });

  // #756: the offers of a card for Flame's apps (ticked) and of keeping
  // public what Flame showed to everyone (not).
  it("offers a card for Flame's apps and to show its public items to everyone", async () => {
    const user = userEvent.setup();
    previewed = {
      ...PREVIEW,
      files: [{ name: "db.sqlite", as: "Flame" }],
      apps: [{ ...PREVIEW.apps[0], group: "Apps", everyone: true }],
      integrations: [],
      cardFor: "Apps",
    };
    render(
      <ToastProvider>
        <ImportFrom />
      </ToastProvider>
    );
    await user.type(screen.getByLabelText("Or paste a file"), "x");
    await user.click(screen.getByRole("button", { name: "Read" }));
    const card = (await screen.findByRole("checkbox", { name: /Put a card for the apps on the home page/ })) as HTMLInputElement;
    const all = screen.getByRole("checkbox", { name: /Show them to everyone/ }) as HTMLInputElement;
    expect(card.checked).toBe(true);
    expect(all.checked).toBe(false);
    await user.click(all);
    await user.click(screen.getByRole("button", { name: /^Add/ }));
    expect(sent[1].body).toMatchObject({ card: "Apps", everyone: true });
  });
});
