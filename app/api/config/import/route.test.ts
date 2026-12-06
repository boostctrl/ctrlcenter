import { describe, it, expect, beforeAll, vi } from "vitest";
import fs from "node:fs/promises";
import * as YAML from "js-yaml";
import { useScratchConfig, request, adminSession, memberSession, staleSession } from "@/lib/testing/routes";
import type { ImportPreview } from "@/lib/import/types";

// Bringing another dashboard's setup in (#544): read and shown first, then
// what's picked merged into the config, nothing replaced.
vi.mock("@/lib/icon-cache", () => ({ getCdnIconMetadata: vi.fn(async () => JSON.stringify({ plex: {}, sonarr: {} })) }));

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
    const { readConfigInternal } = await import("@/lib/config");
    expect((await readConfigInternal()).apps).toHaveLength(1);
  });
});

describe("POST /api/config/import", () => {
  it("merges the apps picked, in their groups, with their checks", async () => {
    const p = (await (await read(admin)).json()) as ImportPreview;
    const res = await add({ apps: p.apps.filter((a) => !a.exists) }, admin);
    expect(await res.json()).toEqual({ apps: 2, bookmarks: 0, integrations: 0, channels: 0 });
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

  it("asks for a recent confirmation before adding an integration, and keeps its key", async () => {
    const p = (await (await read(admin)).json()) as ImportPreview;
    await staleSession(admin);
    const refused = await add({ integrations: p.integrations }, admin);
    expect(refused.status).toBe(403);
    const fresh = await adminSession();
    expect(await (await add({ integrations: p.integrations }, fresh)).json()).toMatchObject({ integrations: 1 });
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
    const added = await add({ apps: p.apps, bookmarks: p.bookmarks, channels: p.channels }, fresh);
    expect(await added.json()).toEqual({ apps: 1, bookmarks: 1, integrations: 0, channels: 1 });
    const { readConfigInternal } = await import("@/lib/config");
    const config = await readConfigInternal();
    // A monitor is a check, not a tile (#662).
    expect(config.apps.find((a) => a.name === "Router")).toMatchObject({ url: "http://192.168.1.1", checkType: "icmp", interval: 2, monitor: true, onBoards: false });
    expect(config.bookmarks).toEqual([expect.objectContaining({ name: "Docs", url: "https://docs.lan" })]);
    expect(config.settings.alerts.channels).toEqual([expect.objectContaining({ type: "telegram", name: "Phone", token: "1:a", chatId: "-5", onDown: true })]);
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
    const room = 50 - before;
    const p = (await (await read(admin)).json()) as ImportPreview;
    expect(p.integrationRoom).toBe(room);
    const picks = Array.from({ length: room + 1 }, (_, i) => ({ ...p.integrations[0], url: `http://sonarr${i}:8989` }));
    const res = await add({ integrations: picks }, await adminSession());
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe(`Only ${room} more integrations fit: CtrlCenter keeps 50. Unpick 1.`);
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
});
