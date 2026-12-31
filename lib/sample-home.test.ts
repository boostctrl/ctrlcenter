import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { shownKeys } from "@/components/monitor/figures";
import { startFakeServices, fakeSources } from "../scripts/fake-services.mjs";
import { populatedConfig, populatedCopies } from "../.claude/skills/persona-audit/populated.mjs";
import { sampleHistory } from "../.claude/skills/persona-audit/sample-history.mjs";
import { parseConfigYaml } from "./config";
import { copyFromName } from "./config/copies";
import { fetchCalendarRange } from "./calendar-fetch";
import { DAY_MS } from "./calendar";
import { fetchFeeds } from "./feed";
import { phoneWidgets, resolveLayout } from "./layout";
import { configSchema } from "./schema";
import { LITE_CATALOG } from "./services/catalog";
import { fieldKey } from "./services/catalog/schema";
import { isLiteType } from "./services/ids";
import { WIDGET_DEFS } from "./widgets/defs";
import { LIST_SPAN } from "./widgets/list-span";

// The sample home lab that audits, try-outs and `npm run look` use (#848). A
// kind of widget it doesn't show is one nobody looks at before a release:
// 3.6.0's ambient view shipped without its calendar or news ever being seen
// on an ordinary board, because the sample had neither.
let server: { base: string; close: () => Promise<void> };
let config: ReturnType<typeof configSchema.parse>;
beforeAll(async () => {
  server = await startFakeServices();
  config = configSchema.parse(populatedConfig(server.base));
});
afterAll(() => server.close());

const shownOn = (id: string) => {
  const rows = config.boards.find((b) => b.id === id)!.layout.sections;
  return rows.filter((r) => !r.hidden).map((r) => config.widgets.find((w) => w.id === r.widget)?.type);
};

describe("the sample home lab (#848)", () => {
  it("shows every kind of widget", () => {
    const shown = new Set(shownOn("everything"));
    expect(WIDGET_DEFS.map((d) => d.id).filter((id) => !shown.has(id))).toEqual([]);
  });

  it("is read whole, with nothing the schema drops", () => {
    const raw = populatedConfig(server.base) as { widgets: { id: string }[]; boards: { layout: { sections: unknown[] } }[] };
    expect(config.widgets.map((w) => w.id)).toEqual(raw.widgets.map((w) => w.id));
    expect(config.boards.map((b) => b.id)).toEqual(["home", "kitchen", "everything", "server-room", "lab"]);
    for (const [i, board] of config.boards.entries()) expect(board.layout.sections).toHaveLength(raw.boards[i].layout.sections.length);
  });

  // Its charts were all "Collecting readings" (#1441). A figure renamed or
  // added has to be here too, or its chart is empty and nobody sees why.
  it("has a day of readings, of every figure its lighter integrations read", () => {
    const { series } = sampleHistory(config.integrations);
    for (const i of config.integrations) {
      const day = series[i.id];
      if (!day || !isLiteType(i.type)) continue;
      expect({ [i.id]: day.metrics }).toEqual({ [i.id]: LITE_CATALOG[i.type].fields.filter((f) => f.format !== "since").map((f) => fieldKey(f.label)) });
    }
    // Some have none yet, as one added a moment ago does.
    expect(config.integrations.filter((i) => isLiteType(i.type) && !series[i.id]).map((i) => i.id)).toEqual(expect.arrayContaining(["netdata", "komga"]));
  });

  it("has ten earlier versions, one of which can't be read (#1413)", () => {
    const copies = Object.entries(populatedCopies(populatedConfig(server.base)) as Record<string, string>);
    expect(copies.map(([name]) => copyFromName(name)?.before)).toEqual(["save", "save", "restore", "save", "save", "import", "save", "save", "save", "upgrade"]);
    const read = ([, text]: [string, string]) => {
      try {
        return configSchema.safeParse(parseConfigYaml(text)).success;
      } catch {
        return false;
      }
    };
    expect(copies.map(read).filter((ok) => !ok)).toHaveLength(1);
  });

  it("has a board a phone shows in an order of its own (#828)", () => {
    const board = config.boards.find((b) => b.id === "everything")!;
    const phone = phoneWidgets(resolveLayout(board.layout.sections, config.widgets), board.layout.phone);
    expect(phone.slice(0, 3).map((w) => w.id)).toEqual(["greeting", "family", "this-week"]);
    expect(phone.filter((w) => w.hidden).map((w) => w.id)).toEqual(["bookmarks"]);
  });

  it("has a section open and one that starts closed (#829)", () => {
    const { layout } = config.boards.find((b) => b.id === "everything")!;
    const cards = resolveLayout(layout.sections, config.widgets, layout.areas);
    expect(layout.areas?.map((a) => [a.title, !!a.collapsed, cards.filter((w) => w.area === a.id && !w.hidden).length])).toEqual([
      ["Media", false, 7],
      ["The days ahead", true, 2],
    ]);
  });

  it("has a home board with a calendar and the news, and a wall tablet's board", () => {
    expect(shownOn("home")).toEqual(expect.arrayContaining(["calendar", "feed"]));
    expect(shownOn("kitchen")).toEqual(expect.arrayContaining(["calendar", "feed", "favorites"]));
    expect(config.boards.find((b) => b.id === "kitchen")?.kiosk).toBe("ambient");
  });

  // #819: the admin's chores sat on the home page and the kitchen wall.
  it("keeps the admin's notes and dates on a board only they open", () => {
    const publicIds = config.boards.filter((b) => b.visibility === "public").flatMap((b) => b.layout.sections.map((r) => r.widget));
    expect(publicIds.filter((id) => id.startsWith("server-"))).toEqual([]);
    expect(config.boards.find((b) => b.id === "server-room")?.visibility).toBe("private");
    const notes = config.widgets.find((w) => w.id === "this-week");
    expect(notes?.type === "notes" ? notes.content : "").not.toMatch(/backup|certificate|theme/i);
  });

  it("keeps a feed on a board for the member alone, off every public board (#841)", () => {
    const lab = config.boards.find((b) => b.id === "lab");
    expect(lab?.visibility).toBe("private");
    expect(shownOn("lab")).toContain("feed");
    for (const b of config.boards.filter((b) => b.visibility === "public"))
      expect(b.layout.sections.map((r) => r.widget)).not.toContain("releases");
  });

  it("points its tiles at something that answers", async () => {
    const tile = config.widgets.find((w) => w.type === "integration");
    expect(config.integrations.map((i) => i.id)).toContain(tile?.type === "integration" ? tile.integration : "");
    const api = config.widgets.find((w) => w.type === "api");
    expect((await fetch(api?.type === "api" ? api.url : "")).ok).toBe(true);
  });

  it("has a list of each kind an integration's card can be, wide enough for one (#1232)", () => {
    const kinds = config.widgets.flatMap((w) => {
      if (w.type !== "integration" || w.view !== "list") return [];
      const spans = config.boards.flatMap((b) => b.layout.sections.filter((r) => r.widget === w.id).map((r) => r.span ?? 0));
      expect(Math.min(...spans), w.id).toBeGreaterThanOrEqual(LIST_SPAN);
      return config.integrations.filter((i) => i.id === w.integration).map((i) => i.type);
    });
    expect(kinds).toEqual(expect.arrayContaining(["jellyfin", "radarr", "sonarr", "proxmox", "unraid", "docker", "portainer"]));
  });

  it("has apps with figures on their cards, for each of those who can have them (#1231)", () => {
    const figured = config.apps.filter((a) => a.integration || a.figures);
    expect(new Set(figured.map((a) => a.figuresFor ?? "admin"))).toEqual(new Set(["public", "members", "admin"]));
    for (const app of figured) {
      const type = app.integration ? config.integrations.find((i) => i.id === app.integration)!.type : null;
      if (app.figures) expect(shownKeys(type, app.figures), app.id).toEqual(app.figures);
      else expect(type, app.id).not.toBeNull();
    }
    expect(figured.length).toBeLessThan(config.apps.length);
  });

  it("has a calendar and a feed in each state a person can meet", async () => {
    const { calendar, news } = fakeSources(server.base);
    const events = (url: string) => fetchCalendarRange(url, Date.now() - DAY_MS, Date.now() + 7 * DAY_MS).then((e) => e.length);
    const items = async (url: string) => (await fetchFeeds([url], 15))?.items.length ?? 0;
    expect(await events(calendar.ordinary)).toBeGreaterThan(3);
    expect(await events(calendar.empty)).toBe(0);
    expect(await events(calendar.overfull)).toBeGreaterThan(50);
    expect(await items(news.ordinary)).toBeGreaterThan(3);
    expect(await items(news.empty)).toBe(0);
    expect(await items(news.overfull)).toBe(15);
    expect((await fetch(calendar.broken)).status).toBe(500);
    expect((await fetch(news.broken)).status).toBe(500);
    // And slow (#883): the ordinary ones, answered seconds late. Not waited
    // for here; the smoke run's kiosk does.
    expect(calendar.slow).toMatch(/\/household\/calendar-slow\.ics$/);
    expect(news.slow).toMatch(/\/household\/news-slow\.xml$/);
  });
});
