import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ToastProvider } from "./Toast";
import type { ImportPreview } from "@/lib/import/types";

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
});
afterEach(() => vi.unstubAllGlobals());

describe("Bring in from another dashboard (#544)", () => {
  it("reads what's pasted, shows it with what's new picked, and adds the picks", async () => {
    const user = userEvent.setup();
    render(
      <ToastProvider>
        <ImportFrom />
      </ToastProvider>
    );
    expect(screen.getByRole("button", { name: "Read" })).toHaveProperty("disabled", true);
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
    expect(JSON.parse(sessionStorage.getItem("ctrlcenter:imported")!)).toEqual({ apps: 1, bookmarks: 0, integrations: 1, channels: 0 });
    sessionStorage.clear();
  });

  // #739: the reload took the toast with it, and nothing said that checks
  // and alerts were still off.
  it("says after the reload what came in, where, and what's still off", async () => {
    sessionStorage.setItem("ctrlcenter:imported", JSON.stringify({ apps: 2, bookmarks: 0, integrations: 1, channels: 1 }));
    render(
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
    // Said once: it's gone from storage.
    expect(sessionStorage.getItem("ctrlcenter:imported")).toBeNull();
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
    expect(await screen.findByText("Only 1 more integration fits: CtrlCenter keeps 50. Unpick 1.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add 3 items" })).toHaveProperty("disabled", true);
    await user.click(within(screen.getByRole("group", { name: /Integrations/ })).getByRole("checkbox", { name: /sonarr2/ }));
    expect(screen.queryByText(/more integration fits/)).toBeNull();
    expect(screen.getByRole("button", { name: "Add 2 items" })).toHaveProperty("disabled", false);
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
