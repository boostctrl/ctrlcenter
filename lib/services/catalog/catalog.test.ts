import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { LITE_CATALOG, LITE_IDS } from ".";
import { liteDefinitionSchema, sayRule, sayWell } from "./schema";
import { mapLiteSnapshot } from "../lite";
import { parseLitePath, parseTest } from "../lite-path";
import { parseSelector } from "../prometheus";
import { CUT_IDS, SERVICE_IDS, SERVICE_META, serviceOfImage, FULL_SERVICE_IDS, type LiteServiceId } from "../ids";
import { MAX_INTEGRATIONS } from "../../schema/integrations";
import { MAX_IMPORT_INTEGRATIONS } from "../../import/types";

// The integration definitions (#755): every entry in the catalogue is a
// valid definition whose paths and tests parse, named under its own id.
describe("the catalogue of lite integrations", () => {
  it.each(LITE_IDS)("%s is a valid definition", (id) => {
    const def = LITE_CATALOG[id];
    expect(def.id).toBe(id);
    expect(liteDefinitionSchema.safeParse(def).success).toBe(true);
    const probe = typeof def.probe.expect === "string" && !def.probe.expect.startsWith("$") ? { metric: def.probe.expect } : { path: def.probe.expect };
    for (const m of [...def.fields, ...def.health, ...[...def.fields, ...def.health].flatMap((x) => (x.per ? [x.per] : [])), probe]) {
      for (const path of m.path === undefined ? [] : [m.path].flat()) expect(parseLitePath(path), path).toBeInstanceOf(Array);
      for (const metric of m.metric === undefined ? [] : [m.metric].flat()) expect(parseSelector(metric), metric).not.toHaveProperty("error");
    }
    for (const m of [...def.fields, ...def.health]) for (const w of m.where === undefined ? [] : [m.where].flat()) expect(parseTest(w)).not.toHaveProperty("error");
    for (const h of def.health) expect(parseTest(h.test)).not.toHaveProperty("error");
  });

  it("names no type twice, and none a full integration's", () => {
    expect(new Set(SERVICE_IDS).size).toBe(SERVICE_IDS.length);
    for (const id of LITE_IDS) expect(FULL_SERVICE_IDS as readonly string[]).not.toContain(id);
  });

  it("leaves room to connect one of each, and a second of one, as the smoke does", () => {
    expect(MAX_INTEGRATIONS).toBeGreaterThan(SERVICE_IDS.length);
    // And one import may bring in as many as fit.
    expect(MAX_IMPORT_INTEGRATIONS).toBe(MAX_INTEGRATIONS);
  });

  it("claims no image another type does", () => {
    for (const id of LITE_IDS) for (const image of LITE_CATALOG[id].images) expect(serviceOfImage(image), image).toBe(id);
  });

  it("marks each lite type, and offers its health rules as one alert switch", () => {
    for (const id of LITE_IDS) {
      expect(SERVICE_META[id].lite).toBe(true);
      // What's news and no problem has its own (#1415).
      const { health } = LITE_CATALOG[id];
      expect(SERVICE_META[id].alertConditions?.map((c) => c.id) ?? []).toEqual([...health.flatMap((h) => h.news?.id ?? []), ...(health.some((h) => !h.news) ? ["health"] : [])]);
    }
    expect(SERVICE_META.wud.alertConditions).toMatchObject([
      { id: "update", label: "A container has an update" },
      { id: "health", hint: "It watches for this, and alerts as soon as it's confirmed: some containers couldn't be checked. Cleared when it's well again." },
    ]);
    expect(SERVICE_META.sonarr.lite).toBeUndefined();
  });

  // #1159: "Its last config reload failed; some upstreams are down." read as
  // what was so now, under a switch.
  it("says what the switch watches for, not that it's so", () => {
    const hint = (id: LiteServiceId) => SERVICE_META[id].alertConditions?.[0].hint;
    expect(hint("syncthing")).toBe("It watches for this, and alerts as soon as it's confirmed: some errors need a look. Cleared when it's well again.");
    // Not "some warnings", of a rule that only names them.
    expect(hint("bazarr")).toBe("It watches for any of these, and alerts as soon as it's confirmed: health warnings; some providers are resting. Cleared when it's well again.");
    expect(hint("komga")).toBe("It watches for this, and alerts as soon as it's confirmed: some libraries are out of reach. Cleared when it's well again.");
    // One that waits says so, and which of its problems don't (#1162).
    expect(hint("caddy")).toBe(
      "It watches for any of these, and alerts once one has lasted the time you set: its last config reload failed; some upstreams are down. Cleared when it's well again."
    );
    expect(hint("uptimekuma")).toBe("It watches for this, and alerts once it has lasted the time you set: some monitors are down. Cleared when it's well again.");
    expect(hint("prometheus")).toBe(
      "It watches for any of these, and alerts once one has lasted the time you set: some targets are down; some critical alerts are firing (as soon as it's confirmed); some warnings are firing. Cleared when it's well again."
    );
  });

  // #1419: a power cut goes out at night, which nothing by its switch said, and
  // "some UPSes are on battery" was said to someone with one.
  it("says that a UPS's power cut is an outage to quiet hours", () => {
    expect(SERVICE_META.peanut.alertConditions?.[0].hint).toBe(
      "It watches for any of these, and alerts once one has lasted the time you set: a UPS is on battery (at once); a UPS's battery is nearly empty (at once); a UPS doesn't answer; a UPS is switched off; a UPS needs a new battery; a UPS is overloaded; PeaNUT can't reach your UPS server. Cleared when it's well again. What's sent at once is an outage to a channel's quiet hours: it goes out at night, unless the channel holds outages back too."
    );
    // The others' that can't wait stay as they are.
    expect(LITE_IDS.filter((id) => LITE_CATALOG[id].health.some((h) => h.outage))).toEqual(["peanut"]);
    expect(CUT_IDS).toEqual(["peanut"]);
    expect(LITE_CATALOG.peanut.health.map(sayWell)).toEqual(["No UPS is on battery", "No UPS battery is nearly empty", "Every UPS answers", "No UPS is switched off", "No UPS needs a new battery", "No UPS is overloaded", "PeaNUT reaches your UPS server"]);
  });

  // #1162: a state that passes by itself, such as a network rejoining after
  // a restart, sent an alert and its clearing.
  it("waits before it alerts where a reading can catch a passing state, and nowhere else", () => {
    const waits = LITE_IDS.flatMap((id) => {
      const after = SERVICE_META[id].alertConditions?.[0].after;
      return after ? [[id, after.minutes]] : [];
    });
    expect(Object.fromEntries(waits)).toEqual({
      pihole: 10,
      uptimekuma: 2,
      beszel: 2,
      prowlarr: 10,
      deluge: 2,
      traefik: 2,
      caddy: 2,
      prometheus: 2,
      healthchecks: 2,
      gatus: 2,
      autobrr: 2,
      peanut: 2,
    });
    expect(SERVICE_META.autobrr.alertConditions?.[0].after).toEqual({ label: "Alert after (minutes)", minutes: 2, min: 1, max: 1440 });
    // Not for one with nothing that waits.
    expect(liteDefinitionSchema.safeParse({ ...LITE_CATALOG.immich, alertAfter: 2 }).success).toBe(false);
    expect(liteDefinitionSchema.safeParse({ ...LITE_CATALOG.netdata, alertAfter: 2 }).success).toBe(false);
  });

  // #1081: the checks as Lidarr's source names them, their messages in
  // whatever language it's set to.
  it("tells Lidarr's warnings that stop downloads from its routine ones, and never sends them", () => {
    const read = (health: unknown[]) =>
      mapLiteSnapshot(LITE_CATALOG.lidarr, { status: { version: "3" }, queue: { totalRecords: 0 }, missing: { totalRecords: 0 }, health, grabbed: [], imported: [] }).trouble;
    const check = (source: string, type = "warning") => ({ source, type, message: `${source} says so` });
    expect(read([check("IndexerRssCheck"), check("UpdateCheck"), check("DownloadClientSortingCheck")])).toEqual([
      { rule: 1, text: "Downloads may be held up", names: "IndexerRssCheck says so", found: ["IndexerRssCheck says so"], warn: true, alerts: false, level: 1 },
    ]);
    for (const s of ["IndexerSearchCheck", "IndexerStatusCheck", "IndexerLongTermStatusCheck", "DownloadClientCheck", "DownloadClientStatusCheck"]) expect(read([check(s)]), s).toHaveLength(1);
    expect(read([check("UpdateCheck"), check("IndexerCheck")])).toEqual([]);
    expect(read([check("IndexerRssCheck", "error")])).toEqual([{ rule: 0, text: "1 health check is failing", names: "IndexerRssCheck says so", found: ["IndexerRssCheck says so"], known: ["IndexerRssCheck"], level: 1 }]);
    // Its Alerts tab says so (#1482).
    expect(SERVICE_META.lidarr.alertConditions?.[0].hint).toBe(
      "It watches for this, and alerts as soon as it's confirmed: some health checks are failing. Cleared when it's well again. Shown on its card, and not sent: downloads may be held up."
    );
    expect(SERVICE_META.prowlarr.alertConditions?.[0].hint).toMatch(/^It watches for any of these, and alerts once one has lasted the time you set: some indexers are failing; some health checks are failing\./);
  });

  // #1482: its heartbeats go by an id, and another answer has the names.
  it("names the monitors Uptime Kuma has down, and counts them without the page's answer", () => {
    const beat = (status: number) => [{ status: 1 }, { status }];
    const beats = { heartbeatList: { "1": beat(1), "2": beat(0), "7": beat(0), "9": beat(0) } };
    const page = { publicGroupList: [{ name: "Lab", monitorList: [{ id: 1, name: "Router" }, { id: 2, name: "NAS" }] }, { name: "Away", monitorList: [{ id: 7, name: "Backup" }] }] };
    const read = (replies: Record<string, unknown>) => mapLiteSnapshot(LITE_CATALOG.uptimekuma, replies);
    // One the page doesn't list is counted, without a name.
    expect(read({ beats, page }).trouble).toMatchObject([{ text: "3 monitors are down", names: "NAS, Backup and 1 more" }]);
    expect(read({ beats, page: undefined }).trouble).toEqual([{ rule: 0, text: "3 monitors are down", level: 3 }]);
    expect(read({ beats, page: { publicGroupList: null } }).fields.map((f) => f.value)).toEqual(["1", "4", "3"]);
    // Read as it came: what's kept of it isn't changed.
    expect(beats.heartbeatList["2"]).toEqual([{ status: 1 }, { status: 0 }]);
    const { requests } = LITE_CATALOG.uptimekuma;
    expect(liteDefinitionSchema.safeParse({ ...LITE_CATALOG.uptimekuma, requests: { beats: requests.beats } }).success).toBe(false);
  });

  // #1160: a failing watch with no title goes by its address, which can hold a
  // password or a key.
  it("names a changedetection.io watch by its address without what's secret in it", () => {
    const watch = { title: null, page_title: null, url: "https://me:s3cret@shop.example/deals?api_key=abc", last_error: "403", viewed: true, last_changed: 0 };
    const read = (over: object = {}) => mapLiteSnapshot(LITE_CATALOG.changedetection, { info: { version: "0.50" }, watches: { a: { ...watch, ...over } } }).trouble;
    expect(read()).toMatchObject([{ text: "1 watch is failing", names: "https://shop.example/deals", found: ["https://shop.example/deals"] }]);
    expect(read({ page_title: "Deals" })).toMatchObject([{ names: "Deals" }]);
  });

  it("refuses what's playing beside a health rule, or from a request it doesn't make", () => {
    const { playing, ...emby } = LITE_CATALOG.emby;
    const rule = { from: "counts", path: "$.MovieCount", test: "== 0", says: "No films" };
    expect(liteDefinitionSchema.safeParse({ ...emby, health: [rule] }).success).toBe(true);
    expect(liteDefinitionSchema.safeParse({ ...emby, playing, health: [rule] }).success).toBe(false);
    expect(liteDefinitionSchema.safeParse({ ...emby, playing: { ...playing, from: "nope" } }).success).toBe(false);
  });

  // A busy week's whole history was over the most an answer may be, for its
  // tracks: 4.6 MB for 300 albums, of a Lidarr filled for the purpose.
  it("counts Lidarr's week by the album, and never asks for its tracks", () => {
    const events = (...types: string[]) => types.map((eventType) => ({ eventType }));
    const fields = (replies: Record<string, unknown>) =>
      Object.fromEntries(mapLiteSnapshot(LITE_CATALOG.lidarr, replies).fields.map((f) => [f.label, f.number]));
    expect(fields({ grabbed: events("grabbed", "grabbed"), imported: events("downloadImported") })).toMatchObject({ "Grabbed this week": 2, "Imported this week": 1 });
    expect(fields({ imported: [] })).toMatchObject({ "Grabbed this week": null, "Imported this week": 0 });
    const history = Object.values(LITE_CATALOG.lidarr.requests).flatMap(({ path }) => (path.includes("/history") ? [new URL(path, "http://l.lan").searchParams.get("eventType")] : []));
    expect(history.sort()).toEqual(["downloadImported", "grabbed"]);
  });

  it("refuses a definition that reads from a request it doesn't make, or sends a key it doesn't take", () => {
    const base = LITE_CATALOG.immich;
    expect(liteDefinitionSchema.safeParse({ ...base, fields: [{ ...base.fields[0], from: "nope" }] }).success).toBe(false);
    expect(liteDefinitionSchema.safeParse({ ...base, credentials: "none" }).success).toBe(false);
    expect(liteDefinitionSchema.safeParse({ ...base, fields: [{ ...base.fields[0], format: "text" }] }).success).toBe(false);
    // A part of a field it doesn't have, or of itself (#1159).
    expect(liteDefinitionSchema.safeParse({ ...base, fields: [{ ...base.fields[0], of: "Nope" }] }).success).toBe(false);
    expect(liteDefinitionSchema.safeParse({ ...base, fields: [{ ...base.fields[0], of: base.fields[0].label }] }).success).toBe(false);
    expect(liteDefinitionSchema.safeParse(LITE_CATALOG.emby).success).toBe(true);
    // A figure that means something only where another counts something.
    expect(liteDefinitionSchema.safeParse({ ...base, fields: [{ ...base.fields[0], given: "Nope" }] }).success).toBe(false);
    // Whose a figure is, of one that adds them up (#1419).
    const [battery, ...others] = LITE_CATALOG.peanut.fields;
    expect(liteDefinitionSchema.safeParse(LITE_CATALOG.peanut).success).toBe(true);
    expect(liteDefinitionSchema.safeParse({ ...LITE_CATALOG.peanut, fields: [{ ...battery, reduce: "sum" }, ...others] }).success).toBe(false);
    expect(liteDefinitionSchema.safeParse({ ...LITE_CATALOG.peanut, fields: [{ ...battery, path: "$[*]" }, ...others] }).success).toBe(false);
    // Nor of some of them, where it's of one thing alone.
    expect(liteDefinitionSchema.safeParse({ ...LITE_CATALOG.peanut, fields: [{ label: "Battery", from: "devices", path: '$[0]["battery.charge"]', among: battery.among }, ...others] }).success).toBe(false);
  });

  it("is listed in README, all of it and in order", () => {
    const readme = readFileSync(path.join(process.cwd(), "README.md"), "utf8");
    const listed = /<!-- lite-integrations -->([\s\S]*?)<!-- \/lite-integrations -->/.exec(readme)?.[1] ?? "";
    const names = listed
      .replace(/\*\*/g, "")
      .split(/,|\band\b/)
      .map((s) => s.replace(/\s+/g, " ").trim())
      .filter(Boolean);
    expect(names).toEqual(LITE_IDS.map((id) => LITE_CATALOG[id].label));
  });
});

// A basic sign-in may be left blank, unless the service reads nothing
// without it: "How to connect" said "any sign-in" of Nextcloud's admin.
describe("a lighter integration's sign-in", () => {
  it("is optional on basic auth, unless the definition needs it", () => {
    expect(SERVICE_META.prometheus.keyOptional).toBe(true);
    expect(SERVICE_META.traefik.keyOptional).toBe(true);
    expect(SERVICE_META.nextcloud.keyOptional).toBeFalsy();
  });
});

describe("a health rule's sentence", () => {
  // Anyone signed in sees an amber rule's sentence on a board tile, and a
  // visitor a red one's (#1165, #1178): what it quotes is a number it
  // compared, never a string the service sent (a name, a host, a message).
  it("quotes only a number it compared", () => {
    const quoting = LITE_IDS.flatMap((id) =>
      LITE_CATALOG[id].health.filter((r) => r.says.includes("{n}")).map((r) => ({ id, says: r.says, test: r.test }))
    );
    expect(quoting.length).toBeGreaterThan(0);
    for (const r of quoting) expect(r, `${r.id}: "${r.says}"`).toMatchObject({ test: expect.stringMatching(/^[^"']*[<>]=?\s*-?[\d.]+$|^[^"']*[=!]=\s*-?[\d.]+$/) });
  });

  // #1442: its page says it while nothing trips it.
  it("says what's so while nothing trips it, in a sentence of its own or as none of what it counts", () => {
    for (const id of LITE_IDS) for (const r of LITE_CATALOG[id].health) {
      const counts = /^\{n\} .*\b(is|are|has|have|needs?)\b/.test(r.says);
      expect(r.well !== undefined || counts, `${id}: "${r.says}" needs \`well\``).toBe(true);
    }
    expect(sayWell({ says: "{n} {drive is|drives are} failing" })).toBe("No drives are failing");
    expect(sayWell({ says: "Blocking is off", well: "Blocking is on" })).toBe("Blocking is on");
  });

  it("picks the word by the number, and has a general form", () => {
    expect(sayRule("{n} {drive is|drives are} failing", "1")).toBe("1 drive is failing");
    expect(sayRule("{n} {drive is|drives are} failing", "3")).toBe("3 drives are failing");
    expect(sayRule("{n} {drive is|drives are} failing", null)).toBe("Some drives are failing");
    expect(sayRule("A disk is nearly full ({n}%)", null)).toBe("A disk is nearly full");
    expect(sayRule("A disk is nearly full ({n}%)", "96")).toBe("A disk is nearly full (96%)");
  });
});
