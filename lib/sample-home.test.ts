import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { startFakeServices, fakeSources } from "../scripts/fake-services.mjs";
import { populatedConfig } from "../.claude/skills/persona-audit/populated.mjs";
import { fetchCalendarRange } from "./calendar-fetch";
import { DAY_MS } from "./calendar";
import { fetchFeeds } from "./feed";
import { configSchema } from "./schema";
import { WIDGET_DEFS } from "./widgets/defs";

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
    expect(config.boards.map((b) => b.id)).toEqual(["home", "kitchen", "everything"]);
    for (const [i, board] of config.boards.entries()) expect(board.layout.sections).toHaveLength(raw.boards[i].layout.sections.length);
  });

  it("has a home board with a calendar and the news, and a wall tablet's board", () => {
    expect(shownOn("home")).toEqual(expect.arrayContaining(["calendar", "feed"]));
    expect(shownOn("kitchen")).toEqual(expect.arrayContaining(["calendar", "feed", "favorites"]));
    expect(config.boards.find((b) => b.id === "kitchen")?.kiosk).toBe("ambient");
  });

  it("points its tiles at something that answers", async () => {
    const tile = config.widgets.find((w) => w.type === "integration");
    expect(config.integrations.map((i) => i.id)).toContain(tile?.type === "integration" ? tile.integration : "");
    const api = config.widgets.find((w) => w.type === "api");
    expect((await fetch(api?.type === "api" ? api.url : "")).ok).toBe(true);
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
