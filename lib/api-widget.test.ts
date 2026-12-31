import { afterEach, describe, expect, it, vi } from "vitest";
import { formatApiValue, sayApiValue, type ApiClock } from "./api-format";
import { apiListPaths, apiTone, buildApiView, fetchApiJson, getApiHeadline, getApiView } from "./api-widget";
import { alertingWidgets } from "./alert-channels";
import { log } from "./log";
import { MAX_API_PATH, newInstance, widgetInstanceSchema, widgetInstancesUpdateSchema, type InstanceOf } from "./schema";
import { withoutEnvSecrets } from "./secrets";
import { swrCache } from "./swr-cache";

// The generic API widget (#302).
const api = (over: Partial<InstanceOf<"api">> = {}): InstanceOf<"api"> => ({
  ...newInstance("api", "nas"),
  url: "http://nas.lan/api",
  ...over,
});
const CLOCK: ApiClock = { now: Date.UTC(2026, 11, 30, 15), timeZone: "America/New_York", timeFormat: "12h" };
const DATA = {
  pool: { used_pct: 91.256, name: "tank" },
  ok: true,
  disks: [
    { name: "sda", temp: 34 },
    { name: "sdb", temp: 41 },
  ],
  "disk usage": "7 TB",
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("mapping", () => {
  it("formats values for display", () => {
    expect(formatApiValue(91.256)).toBe("91.26");
    expect(formatApiValue(true)).toBe("yes");
    expect(formatApiValue(undefined)).toBe("—");
    expect(formatApiValue({ a: 1 })).toBe('{"a":1}');
    expect(formatApiValue({ a: "x".repeat(100) })).toHaveLength(80);
  });

  // A job's last message was cut at 80 letters, with no way to the rest.
  it("has a text whole, up to 300 letters", () => {
    const message = `The nightly job finished with 3 warnings: ${"x".repeat(200)}`;
    expect(formatApiValue(message)).toBe(message);
    expect(sayApiValue(message, "bytes", CLOCK)).toBe(message);
    expect(formatApiValue("x".repeat(301))).toBe(`${"x".repeat(299)}…`);
  });

  it("tints past the thresholds, counting up or down", () => {
    const t = { warn: 80, critical: 90, direction: "above" as const };
    expect(apiTone(50, t)).toBe("ok");
    expect(apiTone("85", t)).toBe("warn");
    expect(apiTone(95, t)).toBe("critical");
    expect(apiTone(5, { warn: 20, critical: 10, direction: "below" })).toBe("critical");
    expect(apiTone("n/a", t)).toBe("ok");
  });

  it("builds each display from its paths", () => {
    const thresholds = { warn: 80, critical: 90, direction: "above" as const };
    expect(buildApiView(api({ fields: [{ label: "Used", path: "$.pool.used_pct", unit: "%" }], thresholds }), DATA, CLOCK)).toEqual({
      display: "stat",
      label: "Used",
      value: "91.26",
      unit: "%",
      tone: "critical",
    });
    const gauge = buildApiView(api({ display: "gauge", max: 200, fields: [{ label: "", path: "$.pool.used_pct", unit: "" }] }), DATA, CLOCK);
    expect(gauge).toMatchObject({ display: "gauge", ratio: 91.256 / 200 });
    expect(
      buildApiView(
        api({
          display: "kv",
          fields: [
            { label: "Pool", path: "$.pool.name", unit: "" },
            { label: "", path: '$["disk usage"]', unit: "" },
            { label: "Gone", path: "$.nope", unit: "" },
          ],
        }),
        DATA,
        CLOCK
      )
    ).toEqual({
      display: "kv",
      rows: [
        { label: "Pool", value: "tank" },
        { label: '$["disk usage"]', value: "7 TB" },
        { label: "Gone", value: "—" },
      ],
    });
    expect(buildApiView(api({ display: "list", list: { path: "$.disks", label: "$.name", value: "$.temp" } }), DATA, CLOCK)).toEqual({
      display: "list",
      rows: [
        { label: "sda", value: "34" },
        { label: "sdb", value: "41" },
      ],
    });
  });

  it("shows the first ten of a list, and says how many more it has", () => {
    const list = (n: number) => buildApiView(api({ display: "list", list: { path: "$", label: "$.name", value: "" } }), Array.from({ length: n }, (_, i) => ({ name: `Backup ${i + 1}` })), CLOCK);
    expect(list(30)).toMatchObject({ display: "list", more: 20 });
    expect((list(30) as { rows: unknown[] }).rows).toHaveLength(10);
    expect(list(10)).not.toHaveProperty("more");
  });

  it("says what's wrong with a bad path or a list that isn't one", () => {
    expect(() => buildApiView(api({ fields: [{ label: "", path: "pool", unit: "" }] }), DATA, CLOCK)).toThrow(/Start the query with \$/);
    expect(() => buildApiView(api({ fields: [{ label: "", path: "$.ok == true", unit: "" }] }), DATA, CLOCK)).toThrow(/without a comparison/);
    expect(() => buildApiView(api({ display: "list", list: { path: "$.pool", label: "$", value: "" } }), DATA, CLOCK)).toThrow(/array/);
  });
});

// #1416: a value as it comes, or in the format its field names.
// What Test offers to count (#1518). Each offer is held to its word: the path
// with `.length` on it has to show the number.
describe("a path that reaches a list", () => {
  const SHOP = {
    due_products: [{ id: 1, tags: ["milk", "cold"] }, { id: 2, tags: [] }, { id: 3, tags: ["bread"] }],
    "past due": [],
    shelf: { bins: [[1, 2], [3]] },
    name: "Pantry",
  };
  const field = (path: string, label = "") => ({ label, path, unit: "" });

  it("is named with how many it has, on a number, a gauge and rows", () => {
    for (const display of ["stat", "gauge"] as const) {
      expect(apiListPaths(api({ display, fields: [field(" $.due_products "), field("$.shelf.bins")] }), SHOP)).toEqual([{ of: 0, path: "$.due_products", count: 3 }]);
    }
    const rows = ["$.name", "$.due_products", '$["past due"]', "$.shelf.bins[0]", "$.due_products[0].tags", "$.due_products.length", "$.nothing", "$.shelf", "$.due_products.length()"];
    expect(apiListPaths(api({ display: "kv", fields: rows.map((p) => field(p)) }), SHOP)).toEqual([
      { of: 1, path: "$.due_products", count: 3 },
      { of: 2, path: '$["past due"]', count: 0 },
      { of: 3, path: "$.shelf.bins[0]", count: 2 },
      { of: 4, path: "$.due_products[0].tags", count: 2 },
    ]);
  });

  it("is the whole response where that's a list, for a card with no path yet too", () => {
    for (const fields of [[], [field("")], [field("$")]]) expect(apiListPaths(api({ fields }), SHOP.due_products)).toEqual([{ of: 0, path: "$", count: 3 }]);
  });

  it("is an item's, on a list, which isn't offered to be counted itself", () => {
    const list = { path: "$.due_products", label: "$.id", value: "$.tags" };
    expect(apiListPaths(api({ display: "list", list }), SHOP)).toEqual([{ of: "value", path: "$.tags", count: null }]);
    expect(apiListPaths(api({ display: "list", list: { ...list, value: "" } }), SHOP)).toEqual([]);
    expect(apiListPaths(api({ display: "list", list: { path: "$.shelf.bins", label: "", value: "" } }), SHOP)).toEqual([{ of: "label", path: "$", count: null }]);
    expect(apiListPaths(api({ display: "list", list: { ...list, path: "$.name" } }), SHOP)).toEqual([]);
  });

  it("shows the number once .length is on it, on every display", () => {
    const rows = ["$.due_products", '$["past due"]', "$.shelf.bins[0]", "$.due_products[0].tags"];
    const counted = rows.map((p) => field(`${p}.length`, p));
    expect(buildApiView(api({ display: "kv", fields: counted }), SHOP, CLOCK)).toMatchObject({ rows: ["3", "0", "2", "2"].map((value) => ({ value })) });
    expect(buildApiView(api({ fields: [field("$.length")] }), SHOP.due_products, CLOCK)).toMatchObject({ value: "3" });
    const thresholds = { warn: 2, critical: null, direction: "above" as const };
    expect(buildApiView(api({ display: "gauge", max: 6, fields: counted, thresholds }), SHOP, CLOCK)).toMatchObject({ value: "3", ratio: 0.5, tone: "warn" });
    expect(buildApiView(api({ display: "list", list: { path: "$.due_products", label: "$.tags.length", value: "$.tags.length" } }), SHOP, CLOCK)).toMatchObject({
      rows: ["2", "0", "1"].map((n) => ({ label: n, value: n })),
    });
    expect(buildApiView(api({ display: "list", list: { path: "$.shelf.bins", label: "$.length", value: "" } }), SHOP, CLOCK)).toMatchObject({ rows: [{ label: "2" }, { label: "1" }] });
  });

  // A path past the limit is dropped as it's saved.
  it("isn't offered where .length wouldn't fit", () => {
    const key = "k".repeat(MAX_API_PATH - 8);
    expect(apiListPaths(api({ fields: [field(`$.${key}`)] }), { [key]: [1] })).toEqual([]);
  });

  it("says to leave out the brackets of length()", () => {
    expect(() => buildApiView(api({ fields: [field("$.due_products.length()")] }), SHOP, CLOCK)).toThrow("Field: Leave out the brackets: .length on its own counts a list");
  });
});

describe("formats", () => {
  const say = (v: unknown, format?: Parameters<typeof sayApiValue>[1], clock = CLOCK) => sayApiValue(v, format, clock);

  it("says a size, a speed, a percentage and a duration", () => {
    expect(say(1288490188800, "bytes")).toBe("1.2 TiB");
    expect(say("1288490188800", "bytes")).toBe("1.2 TiB");
    expect(say(12_582_912, "rate")).toBe("12 MiB/s");
    expect(say(91.256, "percent")).toBe("91.3%");
    expect(say(92, "percent")).toBe("92%");
    expect(say(273_600, "duration")).toBe("3d 4h");
    // Half a second read as 0s.
    expect([0, 0.5, 0.0234, 0.999, 1.26, 9.97, 12.8].map((s) => say(s, "duration"))).toEqual(["0s", "0.5s", "0.02s", "1s", "1.3s", "10s", "12s"]);
    expect(say(-5 * 1024 ** 3, "bytes")).toBe("-5.0 GiB");
  });

  it("says a date in the site's zone and clock, and how long ago one was", () => {
    expect(say("2026-12-30T13:00:00Z", "date")).toBe("Dec 30, 8:00 AM");
    expect(say(Date.UTC(2026, 11, 30, 13) / 1000, "date", { ...CLOCK, timeFormat: "24h" })).toBe("Dec 30, 08:00");
    // Another year's says so, and a day alone is that day wherever it's read.
    expect(say("2025-03-04T17:30:00Z", "date")).toBe("Mar 4, 2025, 12:30 PM");
    expect(say("2026-12-24", "date")).toBe("Dec 24");
    expect(say("2026-12-30T12:00:00Z", "since")).toBe("3h ago");
    expect(say("2026-12-31T15:00:00Z", "since")).toBe("in 1d");
    expect(say("0001-01-01T00:00:00Z", "since")).toBe("Never");
    expect(say(0, "date")).toBe("Never");
  });

  it("leaves one that isn't of its kind as it comes", () => {
    expect(say("unknown", "bytes")).toBe("unknown");
    expect(say(true, "percent")).toBe("yes");
    expect(say("last night", "since")).toBe("last night");
    expect(say(undefined, "date")).toBe("—");
    expect(say(5, "since")).toBe("5");
  });

  it("puts a format in a unit's place, on every display", () => {
    const data = { size: 1288490188800, at: "2026-12-30T12:00:00Z", runs: [{ name: "nightly", took: 5400 }] };
    const thresholds = { warn: 1e12, critical: 2e12, direction: "above" as const };
    const size = { label: "Kept", path: "$.size", unit: "GB", format: "bytes" as const };
    expect(buildApiView(api({ fields: [size], thresholds }), data, CLOCK)).toEqual({ display: "stat", label: "Kept", value: "1.2 TiB", unit: "", tone: "warn" });
    expect(buildApiView(api({ display: "gauge", max: 2 * 1288490188800, fields: [size] }), data, CLOCK)).toMatchObject({ value: "1.2 TiB", unit: "", ratio: 0.5 });
    expect(buildApiView(api({ display: "kv", fields: [size, { label: "Last", path: "$.at", unit: "", format: "since" }] }), data, CLOCK)).toMatchObject({
      rows: [
        { label: "Kept", value: "1.2 TiB" },
        { label: "Last", value: "3h ago" },
      ],
    });
    expect(buildApiView(api({ display: "list", list: { path: "$.runs", label: "$.name", value: "$.took", format: "duration" } }), data, CLOCK)).toMatchObject({
      rows: [{ label: "nightly", value: "1h 30m" }],
    });
  });

  // Seconds since 1970 would be past any threshold.
  it("holds no moment against a threshold", async () => {
    const thresholds = { warn: 1, critical: 2, direction: "above" as const };
    const w = api({ id: "moment", fields: [{ label: "Last", path: "$.at", unit: "", format: "since" as const }], thresholds });
    const data = { at: Date.UTC(2026, 11, 30, 12) / 1000 };
    expect(buildApiView(w, data, CLOCK)).toMatchObject({ value: "3h ago", tone: "ok" });
    vi.stubGlobal("fetch", vi.fn(async () => Response.json(data)));
    expect(await getApiHeadline(w)).toBeNull();
    expect(alertingWidgets([{ ...w, alerts: true }])).toEqual([]);
    expect(alertingWidgets([{ ...w, alerts: true, fields: [{ ...w.fields[0], format: "duration" as const }] }])).toHaveLength(1);
  });

  it("drops a format it doesn't know, and stores none for a card without one", () => {
    const read = (format: unknown) => widgetInstanceSchema.parse({ ...newInstance("api", "a"), fields: [{ label: "", path: "$", unit: "GB", format }] });
    expect(read("bytes")).toMatchObject({ fields: [{ format: "bytes" }] });
    expect(read("parsecs")).toMatchObject({ fields: [{ path: "$", unit: "GB", format: undefined }] });
    const plain = widgetInstanceSchema.parse({ ...newInstance("api", "a"), fields: [{ label: "", path: "$", unit: "GB" }] });
    expect(JSON.stringify(plain)).not.toContain("format");
  });
});

describe("fetching", () => {
  it("expands ${ENV} in headers, sends a POST body as JSON, and refuses a non-http URL", async () => {
    vi.stubEnv("NAS_TOKEN", "t0k");
    const fetchMock = vi.fn(async () => Response.json(DATA));
    vi.stubGlobal("fetch", fetchMock);
    await fetchApiJson(api({ method: "POST", body: '{"q":1}', headers: [{ name: "Authorization", value: "Bearer ${NAS_TOKEN}" }] }));
    const init = (fetchMock.mock.calls[0] as unknown[])[1] as RequestInit;
    const headers = new Headers(init.headers);
    expect(headers.get("Authorization")).toBe("Bearer t0k");
    expect(headers.get("Content-Type")).toBe("application/json");
    expect(init.body).toBe('{"q":1}');
    await expect(fetchApiJson(api({ url: "file:///etc/passwd" }))).rejects.toThrow(/http/);
  });

  it("sends no environment value inside withoutEnvSecrets", async () => {
    vi.stubEnv("NAS_TOKEN", "t0k");
    const fetchMock = vi.fn(async () => Response.json(DATA));
    vi.stubGlobal("fetch", fetchMock);
    await withoutEnvSecrets(() => fetchApiJson(api({ headers: [{ name: "X-Key", value: "${NAS_TOKEN}" }] })));
    expect(new Headers(((fetchMock.mock.calls[0] as unknown[])[1] as RequestInit).headers).get("X-Key")).toBe("");
  });

  it("caches per refresh window and keeps the last good data when a fetch fails", async () => {
    swrCache("api-widget:60", 0).deleteWhere(() => true);
    const warn = vi.spyOn(log, "warn").mockImplementation(() => undefined);
    let status = 200;
    const fetchMock = vi.fn(async () => (status === 200 ? Response.json(DATA) : new Response("no", { status })));
    vi.stubGlobal("fetch", fetchMock);
    const w = api({ id: "cache-test", fields: [{ label: "", path: "$.pool.name", unit: "" }] });
    expect(await getApiView(w, CLOCK)).toEqual({ view: expect.objectContaining({ value: "tank" }), error: null });
    await getApiView(w, CLOCK);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    // Editing the fields reuses the cached response.
    expect((await getApiView({ ...w, fields: [{ label: "", path: "$.ok", unit: "" }] }, CLOCK)).view).toMatchObject({ value: "yes" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    // Past the window a failing refresh runs behind the stale view, then the
    // last good data stays with the error beside it.
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(Date.now() + 61_000);
      status = 500;
      expect((await getApiView(w, CLOCK)).error).toBeNull();
      await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
      await vi.waitFor(async () =>
        expect(await getApiView(w, CLOCK)).toEqual({ view: expect.objectContaining({ value: "tank" }), error: expect.any(String) })
      );
      // And in the server's log (#1497).
      expect(warn.mock.calls).toEqual([["service fetch error", { host: "nas.lan", widget: "cache-test", reason: "HTTP 500" }]]);
    } finally {
      vi.useRealTimers();
      warn.mockRestore();
    }
  });
});

// What the alert check reads (#539): the number, as shown, and when it was
// fetched, so the check can tell a new reading from the same one read again.
describe("a card with no address yet", () => {
  it("says that, and isn't asked for or logged as a failure", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const warned = vi.spyOn(log, "warn").mockImplementation(() => {});
    const w = { ...newInstance("api", "blank"), alerts: true };
    expect(await getApiView(w, CLOCK)).toEqual({ view: null, error: "It has no address yet. Give it one in its settings." });
    expect(await getApiHeadline(w)).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(warned).not.toHaveBeenCalled();
    warned.mockRestore();
  });
});

describe("getApiHeadline", () => {
  it("reads the first field's number and its fetch time from the shared cache", async () => {
    swrCache("api-widget:60", 0).deleteWhere(() => true);
    let status = 200;
    const fetchMock = vi.fn(async () => (status === 200 ? Response.json(DATA) : new Response("no", { status })));
    vi.stubGlobal("fetch", fetchMock);
    const w = api({ id: "headline", fields: [{ label: "Used", path: "$.pool.used_pct", unit: "%" }] });
    const first = await getApiHeadline(w);
    expect(first).toEqual({ at: expect.any(Number), value: 91.256, text: "91.26 %" });
    // The page reads the same fetch, and a second read is the same reading.
    expect((await getApiView(w, CLOCK)).view).toMatchObject({ value: "91.26" });
    expect(await getApiHeadline(w)).toEqual(first);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    // A failed refresh is no reading at all, though the page keeps the last
    // good data.
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(Date.now() + 61_000);
      status = 500;
      await getApiHeadline(w);
      await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
      await vi.waitFor(async () => expect(await getApiHeadline(w)).toBeNull());
      expect((await getApiView(w, CLOCK)).view).toMatchObject({ value: "91.26" });
      // The next good fetch is a new reading.
      vi.setSystemTime(Date.now() + 61_000);
      status = 200;
      await getApiHeadline(w);
      await vi.waitFor(async () => expect((await getApiHeadline(w))?.at).toBeGreaterThan(first!.at));
    } finally {
      vi.useRealTimers();
    }
  });

  it("has nothing for a value that isn't a number, a bad path, or rows and lists", async () => {
    swrCache("api-widget:60", 0).deleteWhere(() => true);
    vi.stubGlobal("fetch", vi.fn(async () => Response.json(DATA)));
    const one = (path: string) => api({ id: "headline-none", fields: [{ label: "", path, unit: "" }] });
    expect(await getApiHeadline(one("$.pool.name"))).toBeNull();
    expect(await getApiHeadline(one("$.missing"))).toBeNull();
    expect(await getApiHeadline(one("$["))).toBeNull();
    expect(await getApiHeadline({ ...one("$.pool.used_pct"), display: "kv" })).toBeNull();
    expect(await getApiHeadline(one("$.disks[1].temp"))).toMatchObject({ value: 41, text: "41" });
    // In its format (#1416), as the card has it.
    const sized = api({ id: "headline-size", fields: [{ label: "", path: "$.disks[1].temp", unit: "°C", format: "bytes" }] });
    expect(await getApiHeadline(sized)).toMatchObject({ value: 41, text: "41 B" });
  });
});

describe("limits", () => {
  it("caps API widgets and checks their URL scheme", () => {
    const many = Array.from({ length: 21 }, (_, i) => ({ ...newInstance("api", `a${i}`) }));
    expect(widgetInstancesUpdateSchema.safeParse(many).success).toBe(false);
    expect(widgetInstancesUpdateSchema.safeParse([{ ...newInstance("api", "a"), url: "ftp://x" }]).success).toBe(false);
    expect(widgetInstancesUpdateSchema.safeParse([{ ...newInstance("api", "a"), url: "https://x" }]).success).toBe(true);
  });

  // A widget saved as 3.3 shaped it, without the alert switch (#539), still
  // saves, and stores no switch.
  it("takes a widget without the alert switch", () => {
    const { alerts, ...older } = { ...newInstance("api", "a"), alerts: true };
    void alerts;
    expect(widgetInstancesUpdateSchema.safeParse([older]).success).toBe(true);
    expect(widgetInstancesUpdateSchema.safeParse([{ ...older, alerts: "yes" }]).success).toBe(false);
    expect("alerts" in newInstance("api", "a")).toBe(false);
  });
});
