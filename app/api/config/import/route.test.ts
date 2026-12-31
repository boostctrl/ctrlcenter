import { describe, it, expect, beforeAll, vi } from "vitest";
import fs from "node:fs/promises";
import * as YAML from "js-yaml";
import { useScratchConfig, request, adminSession, memberSession, staleSession } from "@/lib/testing/routes";
import type { ImportPreview } from "@/lib/import/types";
import { MAX_INTEGRATIONS } from "@/lib/schema/integrations";

// Bringing another dashboard's setup in (#544): read and shown first, then
// what's picked merged into the config, nothing replaced.
vi.mock("@/lib/icon-cache", () => ({ iconNames: async () => null, getCdnIconMetadata: vi.fn(async () => JSON.stringify({ plex: {}, sonarr: {} })) }));

let preview: typeof import("./preview/route").POST;
let apply: typeof import("./route").POST;
let admin: string;
let sam: string;

const SERVICES = `
- Media:
    - Plex:
        icon: plex.png
        href: https://plex.home.lan
        siteMonitor: https://plex.home.lan
    - Sonarr:
        href: https://sonarr.home.lan
        widget:
          type: sonarr
          url: http://sonarr:8989
          key: abc123
- Tools:
    - Wiki:
        href: https://wiki.lan
`;

const read = async (session?: string) =>
  preview(request("/api/config/import/preview", { method: "POST", body: { files: [{ name: "services.yaml", text: SERVICES }] }, session }));
const add = (body: unknown, session?: string) => apply(request("/api/config/import", { method: "POST", body, session }));

beforeAll(async () => {
  const configPath = await useScratchConfig();
  vi.stubEnv("ADMIN_PASSWORD", "pw");
  await fs.writeFile(configPath, YAML.dump({ apps: [{ id: "wiki", name: "Wiki", url: "https://wiki.lan" }] }), "utf8");
  ({ POST: preview } = await import("./preview/route"));
  ({ POST: apply } = await import("./route"));
  admin = await adminSession();
  sam = await memberSession("sam");
});

describe("POST /api/config/import/preview", () => {
  it("is the admin's alone, and refuses an empty or oversized read", async () => {
    expect((await read()).status).toBe(401);
    expect((await read(sam)).status).toBe(401);
    expect((await preview(request("/api/config/import/preview", { method: "POST", body: { files: [] }, session: admin }))).status).toBe(400);
    const big = { files: [{ name: "big.yaml", text: "x".repeat(2 * 1024 * 1024 + 1) }] };
    const res = await preview(request("/api/config/import/preview", { method: "POST", body: big, session: admin }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/too big/);
  });

  it("shows what the files hold, marking what's here already, and saves nothing", async () => {
    const res = await read(admin);
    const p = (await res.json()) as ImportPreview;
    expect(p.files).toEqual([{ name: "services.yaml", as: "Homepage services" }]);
    expect(p.apps.map((a) => [a.name, a.icon, a.exists ?? false])).toEqual([
      ["Plex", "plex", false],
      ["Sonarr", "sonarr", false],
      ["Wiki", "", true],
    ]);
    expect(p.integrations).toEqual([expect.objectContaining({ ref: "integration:0", type: "sonarr", apiKey: "abc123" })]);
    // Two groups: the offer of Homepage's layout (#778).
    expect(p.layoutGroups).toEqual(["Media", "Tools"]);
    const { readConfigInternal } = await import("@/lib/config");
    expect((await readConfigInternal()).apps).toHaveLength(1);
  });
});

describe("POST /api/config/import", () => {
  it("merges the apps picked, in their groups, with their checks", async () => {
    const p = (await (await read(admin)).json()) as ImportPreview;
    const res = await add({ apps: p.apps.filter((a) => !a.exists) }, admin);
    expect(await res.json()).toEqual({ apps: 2, bookmarks: 0, integrations: 0, channels: 0, cards: 0 });
    const { readConfigInternal } = await import("@/lib/config");
    const config = await readConfigInternal();
    expect(config.apps.map((a) => a.name)).toEqual(["Wiki", "Plex", "Sonarr"]);
    const plex = config.apps.find((a) => a.name === "Plex")!;
    expect(plex).toMatchObject({ icon: "plex", monitor: true, onBoards: true, checkType: "http", expectStatus: "200-399" });
    expect(config.groups.find((g) => g.id === plex.group)?.name).toBe("Media");
    expect(config.apps.find((a) => a.name === "Sonarr")?.monitor).toBe(false);
  });

  // #710: a keyword or DNS check came in as "Any response".
  it("starts every imported check on a success or a redirect, as a hand-made one does", async () => {
    const res = await add(
      {
        apps: [
          { name: "Wiki page", url: "https://wiki.lan", group: "", check: { monitor: true, checkType: "keyword", keyword: "Main Page" } },
          { name: "NAS name", url: "https://nas.lan", group: "", check: { monitor: true, checkType: "dns" } },
          { name: "Kuma codes", url: "https://kuma.lan", group: "", check: { monitor: true, checkType: "keyword", keyword: "ok", expectStatus: "200-299" } },
        ],
      },
      admin
    );
    expect(res.status).toBe(200);
    const { readConfigInternal } = await import("@/lib/config");
    const { apps } = await readConfigInternal();
    expect(apps.find((a) => a.name === "Wiki page")?.expectStatus).toBe("200-399");
    expect(apps.find((a) => a.name === "NAS name")?.expectStatus).toBe("200-399");
    // What the source said wins.
    expect(apps.find((a) => a.name === "Kuma codes")?.expectStatus).toBe("200-299");
  });

  // #775: each push check gets an address its job has to be given, so the
  // answer says which, but for a paused one, which waits for no job.
  it("gives each push check an address, and says which ones wait for their jobs", async () => {
    const job = (name: string, monitor: boolean) => ({ name, url: "", group: "Jobs", onBoards: false, check: { monitor, checkType: "push", interval: 1440 } });
    const res = await add({ apps: [job("Photo backup", true), job("Old backup", false)] }, admin);
    const { pushes } = (await res.json()) as { pushes: { id: string; name: string }[] };
    expect(pushes.map((x) => x.name)).toEqual(["Photo backup"]);
    const { readConfigInternal } = await import("@/lib/config");
    const { apps } = await readConfigInternal();
    expect(apps.find((x) => x.id === pushes[0].id)).toMatchObject({ url: "", checkType: "push", interval: 1440, onBoards: false });
    expect(apps.find((x) => x.name === "Old backup")!.pushToken).toMatch(/^[\w-]{20,}$/);
    // One that waits for no job still needs an address of its own.
    const bare = await add({ apps: [{ name: "Bare", url: "", group: "", check: { monitor: true, checkType: "http" } }] }, admin);
    expect(bare.status).toBe(400);
    expect((await bare.json()).error).toMatch(/It needs a URL/);
  });

  // #1396: a file's check for an app that's here goes on it, and nothing else.
  it("puts a check on the app that's here, in place of its own, and leaves the rest of it", async () => {
    const { createApp, readConfigInternal } = await import("@/lib/config");
    const { appInputSchema } = await import("@/lib/schema");
    const input = appInputSchema.parse({ name: "Tower", subtitle: "Files", url: "http://tower.lan", icon: "unraid", monitor: false, checkType: "keyword", keyword: "old", timeout: 30, groupName: "Lab" });
    const tower = await createApp(input);
    const pick = (id: unknown, check: object) => ({ name: "NAS ping", url: "http://tower.lan", group: "Uptime Kuma", onBoards: false, check: { monitor: true, ...check }, onto: { id, name: "Tower" } });
    const before = (await readConfigInternal()).apps.length;
    const res = await add({ apps: [pick(tower.id, { checkType: "icmp", interval: 2, retries: 1 })] }, admin);
    expect(await res.json()).toEqual({ apps: 0, bookmarks: 0, integrations: 0, channels: 0, checks: 1, cards: 0 });
    const { apps, groups } = await readConfigInternal();
    expect(apps).toHaveLength(before);
    const now = apps.find((a) => a.id === tower.id)!;
    expect(now).toEqual({ ...tower, monitor: true, checkType: "icmp", keyword: "", expectStatus: "200-399", interval: 2, retries: 1, timeout: undefined });
    expect(groups.some((g) => g.name === "Uptime Kuma")).toBe(false);
    // A job's check gets the address its job has to call.
    const { pushes } = await (await add({ apps: [pick(tower.id, { checkType: "push", interval: 1440 })] }, admin)).json();
    expect(pushes).toEqual([{ id: tower.id, name: "Tower" }]);
    expect((await readConfigInternal()).apps.find((a) => a.id === tower.id)!.pushToken).toMatch(/^[\w-]{20,}$/);
    // Deleted since the files were read, there's nothing to put it on.
    expect(await (await add({ apps: [pick("gone", { checkType: "icmp" })] }, admin)).json()).toEqual({ apps: 0, bookmarks: 0, integrations: 0, channels: 0, cards: 0 });
    expect((await add({ apps: [pick(7, { checkType: "icmp" })] }, admin)).status).toBe(400);
  });

  it("asks for a recent confirmation before adding an integration, and keeps its key", async () => {
    const p = (await (await read(admin)).json()) as ImportPreview;
    await staleSession(admin);
    const refused = await add({ integrations: p.integrations }, admin);
    expect(refused.status).toBe(403);
    const fresh = await adminSession();
    // Which it became, for what's left to add of it to lead there (#1419).
    expect(await (await add({ integrations: p.integrations }, fresh)).json()).toMatchObject({ integrations: 1, integrationIds: ["sonarr"] });
    const { readConfigInternal } = await import("@/lib/config");
    expect((await readConfigInternal()).integrations).toEqual([
      expect.objectContaining({ id: "sonarr", type: "sonarr", url: "http://sonarr:8989", apiKey: "abc123", enabled: true }),
    ]);
    // A second of the type gets an id of its own.
    await add({ integrations: p.integrations }, fresh);
    expect((await readConfigInternal()).integrations.map((i) => i.id)).toEqual(["sonarr", expect.stringMatching(/^sonarr-[0-9a-f]{6}$/)]);
  });

  it("refuses a pick that isn't one, saying which", async () => {
    const res = await add({ apps: [{ name: "Bad", url: "ftp://x", group: "", check: { monitor: false, checkType: "http" } }] }, admin);
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/^The app "Bad" can't be added: url/);
    expect((await add({ apps: [] })).status).toBe(401);
  });

  it("brings an Uptime Kuma backup's checks and channels in, and a browser's bookmarks", async () => {
    const kuma = JSON.stringify({
      version: "1.23.16",
      notificationList: [{ id: 1, name: "Phone", config: JSON.stringify({ type: "telegram", telegramBotToken: "1:a", telegramChatID: "-5" }) }],
      monitorList: [{ id: 1, name: "Router", type: "ping", hostname: "192.168.1.1", interval: 120, active: 1 }],
    });
    const html = '<!DOCTYPE NETSCAPE-Bookmark-file-1><DL><p><DT><H3>Docs</H3><DL><p><DT><A HREF="https://docs.lan/">Docs</A></DL><p></DL>';
    const res = await preview(
      request("/api/config/import/preview", {
        method: "POST",
        body: { files: [{ name: "kuma.json", text: kuma }, { name: "bookmarks.html", text: html }] },
        session: admin,
      })
    );
    const p = (await res.json()) as ImportPreview;
    expect(p.files.map((f) => f.as)).toEqual(["Uptime Kuma backup", "Browser bookmarks"]);
    const fresh = await adminSession();
    const { listSecurityEvents } = await import("@/lib/security-events");
    const changes = async () => (await listSecurityEvents(200)).filter((e) => e.kind === "integration.changed" || e.kind === "channel.changed");
    const before = (await changes()).length;
    const added = await add({ apps: p.apps, bookmarks: p.bookmarks, channels: p.channels }, fresh);
    expect(await added.json()).toEqual({ apps: 1, bookmarks: 1, integrations: 0, channels: 1, cards: 0 });
    const { readConfigInternal } = await import("@/lib/config");
    const config = await readConfigInternal();
    // A monitor is a check, not a tile (#662).
    expect(config.apps.find((a) => a.name === "Router")).toMatchObject({ url: "http://192.168.1.1", checkType: "icmp", interval: 2, monitor: true, onBoards: false });
    expect(config.bookmarks).toEqual([expect.objectContaining({ name: "Docs", url: "https://docs.lan" })]);
    expect(config.settings.alerts.channels).toEqual([expect.objectContaining({ type: "telegram", name: "Phone", token: "1:a", chatId: "-5", onDown: true })]);
    // Said of the channel, and of no integration, as none came with it.
    const since = (await changes()).slice(0, -before || undefined);
    expect(since.map((e) => [e.kind, e.detail])).toEqual([["channel.changed", "Phone (added)"]]);
  });

  // #657: past a limit, the reason, and nothing written.
  it("says why it refuses more than one import brings in, or more files than it reads", async () => {
    const many = Array.from({ length: 1001 }, (_, i) => ({ name: `A${i}`, url: `https://a${i}.lan`, group: "", check: { monitor: false, checkType: "http" } }));
    const res = await add({ apps: many }, admin);
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("One import brings in 1000 apps at most.");
    const files = Array.from({ length: 11 }, (_, i) => ({ name: `f${i}.yaml`, text: "a: 1" }));
    const read11 = await preview(request("/api/config/import/preview", { method: "POST", body: { files }, session: admin }));
    expect(read11.status).toBe(400);
    expect((await read11.json()).error).toBe("10 files at most, pasted text counting as one.");
  });

  it("refuses more integrations than fit, rather than adding some", async () => {
    const { readConfigInternal } = await import("@/lib/config");
    const before = (await readConfigInternal()).integrations.length;
    const room = MAX_INTEGRATIONS - before;
    const p = (await (await read(admin)).json()) as ImportPreview;
    expect(p.integrationRoom).toBe(room);
    const picks = Array.from({ length: room + 1 }, (_, i) => ({ ...p.integrations[0], url: `http://sonarr${i}:8989` }));
    const res = await add({ integrations: picks }, await adminSession());
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe(`Only ${room} more integrations fit: CtrlCenter keeps ${MAX_INTEGRATIONS}. Unpick 1.`);
    expect((await readConfigInternal()).integrations).toHaveLength(before);
  });

  it("refuses groups past the config's, rather than losing them on the next read", async () => {
    const { readConfigInternal } = await import("@/lib/config");
    const have = (await readConfigInternal()).groups.length;
    const bookmarks = Array.from({ length: 101 - have }, (_, i) => ({ name: `B${i}`, url: `https://b${i}.lan`, icon: "", group: `New ${i}` }));
    const res = await add({ bookmarks }, admin);
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/more than the 100 groups/);
    expect((await readConfigInternal()).groups).toHaveLength(have);
  });

  // #778: Homepage's groups as a card each on the home page.
  it("lays the home page out with a card per group when asked, where the all-groups card was", async () => {
    const { readConfigInternal } = await import("@/lib/config");
    const homepage = ["- Video:", "    - Kodi:", "        href: https://kodi.lan", "- Network:", "    - Router:", "        href: https://router.lan", "- Docs:", "    - Paper:", "        href: https://paper.lan", ""].join("\n");
    const res0 = await preview(request("/api/config/import/preview", { method: "POST", body: { files: [{ name: "services.yaml", text: homepage }] }, session: admin }));
    const p = (await res0.json()) as ImportPreview;
    expect(p.layoutGroups).toEqual(["Video", "Network", "Docs"]);
    // An app on the boards in no group would lose its card, so that's refused, and nothing is written.
    // Nothing else is held back: the apps come in, the page stays, and it says why.
    const left = await add({ apps: p.apps.map((a) => ({ ...a, name: `${a.name} 0`, url: a.url.replace(".lan", "0.lan") })), layout: true }, admin);
    expect(left.status).toBe(200);
    expect(await left.json()).toMatchObject({ apps: 3, cards: 0, layoutNote: expect.stringMatching(/stays as it was: Wiki.* in no group/) });
    const { mutate } = await import("@/lib/config/store");
    await mutate((c) => {
      c.groups.push({ id: "misc", name: "Misc" });
      for (const a of c.apps) if (!a.group) a.group = "misc";
    });
    const before = await readConfigInternal();
    const home = before.boards[0].layout.sections;
    const at = home.findIndex((r) => before.widgets.find((w) => w.id === r.widget)?.type === "apps");
    expect(at).toBeGreaterThanOrEqual(0);

    const res = await add({ apps: p.apps, layout: true }, admin);
    const after = await readConfigInternal();
    // The file's groups first, in its order, then every other group with apps on the boards.
    const withApps = new Set(after.apps.filter((a) => a.onBoards !== false).map((a) => a.group));
    const others = after.groups.filter((g) => withApps.has(g.id) && !["Video", "Network", "Docs"].includes(g.name)).map((g) => g.name);
    const n = 3 + others.length;
    expect(await res.json()).toMatchObject({ apps: 3, cards: n });
    const rows = after.boards[0].layout.sections;
    expect(rows).toHaveLength(home.length - 1 + n);
    const cards = rows.slice(at, at + n).map((r) => after.widgets.find((w) => w.id === r.widget)!);
    expect(cards.map((w) => (w.type === "apps" ? w.title : w.type))).toEqual(["Video", "Network", "Docs", ...others]);
    const groupOf = (name: string) => after.groups.find((g) => g.name === name)!.id;
    expect(cards.slice(0, 3).map((w) => (w.type === "apps" ? w.filter.group : ""))).toEqual([groupOf("Video"), groupOf("Network"), groupOf("Docs")]);
    // The all-groups card is still a widget, just not on the page.
    expect(after.widgets.some((w) => w.id === home[at].widget)).toBe(true);
    expect(rows.slice(0, at)).toEqual(home.slice(0, at));
    expect(rows.slice(at + n)).toEqual(home.slice(at + 1));

    // Again: each group has its card, so nothing more is put there, and it says so.
    const again = await add({ apps: p.apps.map((a) => ({ ...a, name: `${a.name} 2`, url: a.url.replace(".lan", "2.lan") })), layout: true }, admin);
    expect(await again.json()).toMatchObject({ cards: 0, layoutNote: expect.stringMatching(/its own Applications card there already/) });
    expect((await readConfigInternal()).boards[0].layout.sections).toHaveLength(rows.length);
  });

  it("leaves the home page as it is unless asked", async () => {
    const { readConfigInternal } = await import("@/lib/config");
    const before = (await readConfigInternal()).boards[0].layout.sections;
    const apps = [
      { name: "A1", url: "https://a1.lan", icon: "", group: "Alpha", check: { monitor: false, checkType: "http" } },
      { name: "B1", url: "https://b1.lan", icon: "", group: "Beta", check: { monitor: false, checkType: "http" } },
    ];
    expect(await (await add({ apps }, admin)).json()).toMatchObject({ cards: 0 });
    expect((await readConfigInternal()).boards[0].layout.sections).toEqual(before);
  });

  // #1136: 7 of a Homepage's 10 apps came into groups with no card on the
  // home page, and nothing said so.
  it("says which apps no card on the home page shows, and their groups", async () => {
    const { readConfigInternal } = await import("@/lib/config");
    const { mutate } = await import("@/lib/config/store");
    const app = (name: string, group: string, more = {}) => ({
      name,
      url: `https://${name.toLowerCase()}.lan`,
      icon: "",
      group,
      check: { monitor: false, checkType: "http" },
      ...more,
    });
    const kept = (await readConfigInternal()).boards[0].layout.sections;
    // One card, for one group.
    await mutate((c) => {
      c.groups.push({ id: "shown", name: "Shown" });
      c.widgets.push({ id: "shown-card", type: "apps", title: "Shown", filter: { group: "shown", tag: "", private: "any" } } as (typeof c.widgets)[number]);
      c.boards[0].layout.sections = [{ widget: "shown-card" }];
    });
    const apps = [
      app("Seen", "Shown"),
      app("Unseen1", "Away"),
      app("Unseen2", "away"),
      app("Loose", ""),
      // On no board at all, so no card is missing for it.
      app("Checked", "Elsewhere", { onBoards: false }),
    ];
    expect((await (await add({ apps }, admin)).json()).offHome).toEqual({ apps: 3, groups: ["Away", ""] });
    // A card for every group shows them all.
    await mutate((c) => {
      c.widgets.push({ id: "all-card", type: "apps", title: "", filter: { group: "", tag: "", private: "any" } } as (typeof c.widgets)[number]);
      c.boards[0].layout.sections.push({ widget: "all-card" });
    });
    expect(await (await add({ apps: [app("Later", "Away")] }, admin)).json()).not.toHaveProperty("offHome");
    await mutate((c) => {
      c.boards[0].layout.sections = kept;
      c.widgets = c.widgets.filter((w) => w.id !== "shown-card" && w.id !== "all-card");
      const names = new Set(["Seen", "Unseen1", "Unseen2", "Loose", "Checked", "Later"]);
      c.apps = c.apps.filter((a) => !names.has(a.name));
      c.groups = c.groups.filter((g) => !["Shown", "Away", "Elsewhere"].includes(g.name));
    });
  });

  it("adds the file's groups at the end with no all-groups card, and refuses to guess between two", async () => {
    const { readConfigInternal } = await import("@/lib/config");
    const { mutate } = await import("@/lib/config/store");
    const file = (g1: string, g2: string) => [
      { name: `${g1} app`, url: `https://${g1.toLowerCase()}.lan`, icon: "", group: g1, check: { monitor: false, checkType: "http" } },
      { name: `${g2} app`, url: `https://${g2.toLowerCase()}.lan`, icon: "", group: g2, check: { monitor: false, checkType: "http" } },
    ];
    // Two cards showing every group.
    await mutate((c) => {
      const every = c.widgets.find((w) => w.type === "apps" && !w.filter.group)!;
      for (const id of ["apps-twin", "apps-twin-2"]) {
        c.widgets.push({ ...every, id } as (typeof c.widgets)[number]);
        c.boards[0].layout.sections.push({ widget: id });
      }
    });
    const twice = await add({ apps: file("Gamma", "Delta"), layout: true }, admin);
    expect(await twice.json()).toMatchObject({ apps: 2, cards: 0, layoutNote: expect.stringMatching(/more than one Applications card showing every group/) });
    // None: the file's groups at the end, nothing else moved.
    await mutate((c) => {
      const every = new Set(c.widgets.filter((w) => w.type === "apps" && !w.filter.group).map((w) => w.id));
      c.boards[0].layout.sections = c.boards[0].layout.sections.filter((r) => !every.has(r.widget));
    });
    // Gamma's card is on the page already; Delta's is a widget off it, used again rather than copied.
    await mutate((c) => {
      const gamma = c.groups.find((g) => g.name === "Gamma")!.id;
      const delta = c.groups.find((g) => g.name === "Delta")!.id;
      c.widgets.push({ id: "gamma-card", type: "apps", title: "Gamma", filter: { group: gamma, tag: "", private: "any" } } as (typeof c.widgets)[number]);
      c.widgets.push({ id: "delta-card", type: "apps", title: "Delta", filter: { group: delta, tag: "", private: "any" } } as (typeof c.widgets)[number]);
      c.boards[0].layout.sections.push({ widget: "gamma-card" });
    });
    const before = await readConfigInternal();
    const rows0 = before.boards[0].layout.sections;
    expect(await (await add({ apps: file("Gamma", "Delta").map((a) => ({ ...a, name: `${a.name} 3`, url: a.url.replace(".lan", "3.lan") })), layout: true }, admin)).json()).toMatchObject({ cards: 1 });
    const after = await readConfigInternal();
    expect(after.boards[0].layout.sections).toEqual([...rows0, { widget: "delta-card" }]);
    expect(after.widgets).toHaveLength(before.widgets.length);
  });
});

// Flame (#756): its database, or a zip of its data folder with the icons
// uploaded to it, which come in as uploaded icons here.
describe("a Flame import (#756)", () => {
  it("previews a zip of Flame's folder, and stores the icons the picked items use", async () => {
    const { PNG, sample, zip } = await import("@/lib/testing/flame");
    const data = zip({ "data/db.sqlite": sample(), "data/uploads/1638000000000--sonarr.png": PNG }).toString("base64");
    const res = await preview(request("/api/config/import/preview", { method: "POST", body: { files: [{ name: "flame.zip", data }] }, session: admin }));
    expect(res.status).toBe(200);
    const p = (await res.json()) as ImportPreview;
    expect(p.files[0].as).toBe("Flame, with its uploads");
    const sonarr = p.apps.find((a) => a.name === "Sonarr")!;
    expect(Object.keys(p.icons)).toEqual([sonarr.icon.slice("imported:".length)]);
    const added = await add({ apps: [sonarr], icons: p.icons }, admin);
    expect(added.status).toBe(200);
    const { readConfigInternal } = await import("@/lib/config");
    const stored = (await readConfigInternal()).apps.filter((a) => a.name === "Sonarr").at(-1)!;
    expect(stored.icon).toMatch(/^\/api\/icons\/sonarr-[0-9a-f]{8}\.png$/);
    expect(stored.private).toBe(true);
    const { readIcon } = await import("@/lib/uploads");
    expect((await readIcon(stored.icon.split("/").pop()!))?.type).toBe("image/png");
  });

  it("leaves an item without an icon whose image isn't one, and refuses a second binary file", async () => {
    const res = await add(
      {
        apps: [{ name: "Fake", url: "https://fake.lan", icon: "imported:0123456789abcdef", group: "", check: { monitor: false, checkType: "http" } }],
        icons: { "0123456789abcdef": "data:image/png;base64,PHNjcmlwdD4=" },
      },
      admin
    );
    expect(res.status).toBe(200);
    const { readConfigInternal } = await import("@/lib/config");
    expect((await readConfigInternal()).apps.find((a) => a.name === "Fake")?.icon).toBe("");
    const big = "A".repeat(4 * 1024 * 1024);
    const two = await preview(
      request("/api/config/import/preview", { method: "POST", body: { files: [{ name: "a.zip", data: big }, { name: "b.zip", data: big }] }, session: admin })
    );
    expect(two.status).toBe(400);
  });
});

describe("icons from a Flame import and the library's cap (#756)", () => {
  it("uses an icon already in the library rather than storing it twice", async () => {
    const { PNG, sample, zip } = await import("@/lib/testing/flame");
    const { listIcons } = await import("@/lib/uploads");
    const data = zip({ "data/db.sqlite": sample(), "data/uploads/1638000000000--sonarr.png": PNG }).toString("base64");
    const p = (await (
      await preview(request("/api/config/import/preview", { method: "POST", body: { files: [{ name: "flame.zip", data }] }, session: admin }))
    ).json()) as ImportPreview;
    const before = (await listIcons()).length;
    const sonarr = p.apps.find((a) => a.name === "Sonarr")!;
    expect((await add({ apps: [{ ...sonarr, name: "Sonarr again" }], icons: p.icons }, admin)).status).toBe(200);
    expect((await listIcons()).length).toBe(before);
  });
});

describe("Flame's apps on the home page, and what it showed to everyone (#756)", () => {
  it("adds a card for Flame's apps when the home page doesn't show them, and keeps public what Flame had public when asked", async () => {
    const { sample } = await import("@/lib/testing/flame");
    const { readConfigInternal } = await import("@/lib/config");
    const { mutate } = await import("@/lib/config/store");
    // A home page of per-group cards only, none for Apps.
    await mutate((c) => {
      const ids = new Set(c.widgets.filter((w) => w.type === "apps" && !w.filter.group).map((w) => w.id));
      c.boards[0].layout.sections = c.boards[0].layout.sections.filter((r) => !ids.has(r.widget));
    });
    const data = sample().toString("base64");
    const p = (await (
      await preview(request("/api/config/import/preview", { method: "POST", body: { files: [{ name: "db.sqlite", data }] }, session: admin }))
    ).json()) as ImportPreview;
    expect(p.cardFor).toBe("Apps");
    const router = p.apps.find((a) => a.name === "Router")!;
    const hn = p.bookmarks.find((b) => b.name === "Hacker News")!;
    const res = await add({ apps: [router], bookmarks: [hn], card: p.cardFor, everyone: true }, admin);
    expect(await res.json()).toMatchObject({ apps: 1, bookmarks: 1, cards: 1 });
    const config = await readConfigInternal();
    const apps = config.groups.find((g) => g.name === "Apps")!;
    const card = config.widgets.find((w) => w.type === "apps" && w.filter.group === apps.id)!;
    expect(config.boards[0].layout.sections.at(-1)?.widget).toBe(card.id);
    expect(config.apps.filter((a) => a.name === "Router").at(-1)?.private).toBe(false);
    expect(config.bookmarks.filter((b) => b.name === "Hacker News").at(-1)?.private).toBe(false);
    // Shown now: the next preview makes no offer, and a second card isn't added.
    const again = (await (
      await preview(request("/api/config/import/preview", { method: "POST", body: { files: [{ name: "db.sqlite", data }] }, session: admin }))
    ).json()) as ImportPreview;
    expect(again.cardFor).toBeUndefined();
    const plex = again.apps.find((a) => a.name === "Plex")!;
    expect(await (await add({ apps: [plex], card: "Apps" }, admin)).json()).toMatchObject({ cards: 0 });
    // Without `everyone`, members only, whatever Flame had.
    expect((await readConfigInternal()).apps.filter((a) => a.name === "Plex").at(-1)?.private).toBe(true);
  });
});
