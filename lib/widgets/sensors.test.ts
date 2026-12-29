import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { isValidElement, type ReactElement } from "react";
import { FAKE_KEY, startFakeServices } from "../../scripts/fake-services.mjs";
import type { Access } from "../permissions";
import { integrationSchema, newInstance, widgetInstanceSchema, widgetInstancesUpdateSchema, type Integration } from "../schema";
import { asWho } from "../testing/access";
import { useScratchConfig as scratchConfig } from "../testing/routes";
import type { HaReading } from "../services/homeassistant-words";
import type { MonitorEntry } from "../monitor";
import { pickable, sensorsView, sensorsWaiting, type SensorsRead, type SensorsView } from "./sensors";

const NOW = Date.parse("2026-12-28T12:00:00Z");
const MIN = 60_000;
const e = (state: string, over: Partial<HaReading> = {}): HaReading => ({ state, name: "", unit: "", deviceClass: "", figure: false, ...over });
const entities = new Map([
  ["lock.front_door", e("locked", { name: "Front door" })],
  ["sensor.hall", e("20.55", { name: "Hall", unit: "°C", figure: true })],
  ["sensor.shed", e("unavailable", { name: "Shed" })],
  ["person.sam", e("home", { name: "Sam" })],
  ["scene.dinner", e("unknown", { name: "Dinner" })],
  ["input_text.code", e("", { name: "Alarm code", secret: true })],
]);
const card = (visibility: "admin" | "members" | "public" = "members", ids = ["lock.front_door", "sensor.hall", "sensor.shed", "light.gone"]) => ({
  ...newInstance("sensors", "house"),
  integration: "ha",
  visibility,
  entities: ids.map((id) => ({ id, name: id === "sensor.hall" ? "Downstairs" : "" })),
});
const read = (over: Omit<Partial<MonitorEntry>, "data"> & { data?: unknown } = {}, at = NOW): SensorsRead => ({
  entry: { id: "ha", type: "homeassistant", label: "Home Assistant", configured: true, enabled: true, urlSet: true, actionsAllowed: false, data: {}, error: null, at, ...over } as SensorsRead["entry"],
  readings: { entities, precisions: { "sensor.hall": 1 }, at },
});
const rowsOf = (v: SensorsView | null) => v?.rows.map((r) => `${r.name}: ${"value" in r.says ? r.says.value : r.says.at}`);

describe("sensorsView", () => {
  const member = { access: asWho("member"), now: NOW };
  const admin = { access: asWho("admin"), now: NOW };

  it("has each one picked, in its order, by its name or Home Assistant's", () => {
    expect(sensorsView(card(), read(), member)).toEqual({
      rows: [
        { name: "Front door", says: { value: "Locked" } },
        { name: "Downstairs", says: { value: "20.6", unit: "°C" } },
        { name: "Shed", says: { value: "Unavailable", missing: true } },
        // Its name was made from its id, which is the admin's to read.
        { name: "Sensor", says: { value: "Unavailable", missing: true } },
      ],
    });
    // Why the last has nothing to say is the admin's to put right.
    expect(rowsOf(sensorsView(card(), read(), admin))?.at(-1)).toBe("Gone: Not in Home Assistant");
  });

  it("goes to who it's set for, and only with Counts and states", () => {
    const seen = (visibility: "admin" | "members" | "public", access: Access) => sensorsView(card(visibility), read(), { access, now: NOW }) !== null;
    for (const [visibility, who] of [["admin", ["admin"]], ["members", ["admin", "member"]], ["public", ["admin", "member", "visitor"]]] as const)
      expect((["admin", "member", "visitor"] as const).filter((w) => seen(visibility, asWho(w)))).toEqual(who);
    expect(seen("public", { who: "member", can: new Set(["health", "playing"]) })).toBe(false);
    expect(seen("public", { who: "visitor", can: new Set() })).toBe(false);
  });

  it("keeps its last states for half an hour when it can't be read, saying from when, and no longer", () => {
    const cut = read({ error: "Connection refused" }, NOW - 29 * MIN);
    expect(sensorsView(card(), cut, member)?.note).toEqual({ says: "Can’t be read right now", from: NOW - 29 * MIN });
    expect(rowsOf(sensorsView(card(), cut, member))?.[0]).toBe("Front door: Locked");
    expect(sensorsView(card(), cut, admin)?.note?.says).toBe("Can’t read Home Assistant: Connection refused");
    // Whether it's still locked is anyone's guess.
    const long = sensorsView(card(), read({ error: "Connection refused" }, NOW - 31 * MIN), member);
    expect(long?.note).toEqual({ says: "Can’t be read right now" });
    expect(rowsOf(long)).toEqual(["Front door: Unavailable", "Downstairs: Unavailable", "Shed: Unavailable", "Sensor: Unavailable"]);
    // Never read at all, since CtrlCenter started.
    const never = sensorsView(card(), { ...read({ data: null, error: "Connection refused" }), readings: null }, member);
    expect(rowsOf(never)?.[1]).toBe("Downstairs: Unavailable");
    expect(never?.note).toEqual({ says: "Can’t be read right now" });
  });

  it("says Home Assistant is restarting, and takes nothing from one that isn't running as itself", () => {
    expect(sensorsView(card(), read({ data: { held: "starting" } }, NOW - MIN), member)).toMatchObject({ rows: [{ says: { value: "Locked" } }, {}, {}, {}], note: { says: "Home Assistant is restarting", from: NOW - MIN } });
    const recovery = sensorsView(card(), read({ data: { held: "recovery" } }), member);
    expect(recovery?.note).toEqual({ says: "Can’t be read right now" });
    expect(rowsOf(recovery)?.[0]).toBe("Front door: Unavailable");
    expect(sensorsView(card(), read({ data: { held: "recovery" } }), admin)?.note?.says).toContain("recovery mode");
  });

  it("tells the admin alone of a Home Assistant that's off or gone", () => {
    const off = read({ configured: false, enabled: false, data: null });
    expect(sensorsView(card(), off, admin)).toEqual({ rows: [], note: { says: "Home Assistant is off, or has no address yet: see Integrations." } });
    expect(sensorsView(card(), null, admin)?.rows).toEqual([]);
    expect([sensorsView(card(), off, member), sensorsView(card(), null, member), sensorsView(card("members", []), read(), admin)]).toEqual([null, null, null]);
  });

  it("names one by its id to an admin alone", () => {
    const names = (v: SensorsView | null) => v?.rows.map((r) => r.name);
    const never = { ...read({ data: null, error: "Connection refused" }), readings: null };
    expect(names(sensorsView(card(), read(), member))).toEqual(["Front door", "Downstairs", "Shed", "Sensor"]);
    expect(names(sensorsView(card(), read(), admin))?.at(-1)).toBe("Gone");
    expect(names(sensorsView(card(), never, member))).toEqual(["Sensor", "Downstairs", "Sensor", "Sensor"]);
    expect(names(sensorsWaiting(card(), member.access))).toEqual(["Sensor", "Downstairs", "Sensor", "Sensor"]);
    expect(names(sensorsWaiting(card(), admin.access))).toEqual(["Front door", "Downstairs", "Shed", "Gone"]);
  });

  it("offers the admin what has something to say, by name, and never a password", () => {
    const { entities: offered, others } = pickable(read(), { now: NOW, timeZone: "UTC" }) as { entities: unknown[]; others: string[] };
    expect(others).toEqual(["scene.dinner", "input_text.code"]);
    expect(offered).toEqual([
      { id: "lock.front_door", name: "Front door", says: "Locked" },
      { id: "sensor.hall", name: "Hall", says: "20.6 °C" },
      { id: "person.sam", name: "Sam", says: "Home" },
      { id: "sensor.shed", name: "Shed", says: "Unavailable" },
    ]);
    expect(pickable({ ...read({ error: "Connection refused" }), readings: null }, { now: NOW, timeZone: "UTC" })).toEqual({ error: "Can’t read Home Assistant: Connection refused" });
  });
});

describe("a sensors card as it's stored", () => {
  it("is for admins alone until it's set to more, and with a word it doesn't know", () => {
    expect(newInstance("sensors", "house")).toEqual({ id: "house", type: "sensors", title: "", integration: "", entities: [], visibility: "admin" });
    expect(widgetInstanceSchema.parse({ id: "house", type: "sensors", visibility: "everyone" })).toMatchObject({ visibility: "admin" });
  });

  it("drops an entity that isn't one, keeps the rest, and saves twelve at most", () => {
    const entities = [{ id: "lock.front_door" }, { id: "Front door" }, { id: "sensor.a", name: "x".repeat(61) }, "sensor.b"];
    expect(widgetInstanceSchema.parse({ id: "house", type: "sensors", entities })).toMatchObject({ entities: [{ id: "lock.front_door", name: "" }, { id: "sensor.a", name: "" }] });
    const many = (n: number) => widgetInstancesUpdateSchema.safeParse([{ ...card(), entities: Array.from({ length: n }, (_, i) => ({ id: `sensor.n${i}`, name: "" })) }]);
    expect(many(12).success).toBe(true);
    expect(many(13).error?.issues[0].message).toBe("At most 12 sensors on a card");
  });
});

// A board's data as the page is sent it, from a Home Assistant that answers.
describe("a sensors card on a board", () => {
  let server: { base: string; close: () => Promise<void> };
  let config: typeof import("@/lib/config");
  let loadHomeData: typeof import("./load").loadHomeData;
  let integrations: Integration[];
  beforeAll(async () => {
    server = await startFakeServices();
    integrations = [integrationSchema.parse({ id: "ha", type: "homeassistant", name: "Maple Street", url: `${server.base}/homeassistant`, apiKey: FAKE_KEY })];
  });
  afterAll(() => server?.close());
  beforeEach(async () => {
    vi.resetModules();
    await scratchConfig();
    config = await import("@/lib/config");
    ({ loadHomeData } = await import("./load"));
  });

  async function board(who: "admin" | "member" | "visitor", w: ReturnType<typeof card>, access = asWho(who)) {
    await config.replaceIntegrations(integrations);
    await config.replaceWidgets([w]);
    const { settings } = await config.readConfigInternal();
    const data = await loadHomeData({
      settings: { ...settings, weather: { ...settings.weather, enabled: false } },
      instances: [w],
      apps: [],
      bookmarks: [],
      groups: [],
      widgets: [{ id: w.id, type: "sensors", span: 8, hidden: false }],
      isAdmin: who === "admin",
      access,
      viewer: who === "visitor" ? null : { account: { id: who, groups: [] }, isAdmin: who === "admin" },
      now: new Date(),
    });
    const props = Object.values(data.nodes).map((n) => (isValidElement(n) ? (n as ReactElement<{ view: SensorsView }>).props : null));
    return { sent: JSON.stringify({ ...data, nodes: props }), view: props[0]?.view };
  }

  it("sends the entities picked, and nothing of the rest, their ids, the address or the token", async () => {
    const picked = card("public", ["lock.front_door", "sensor.outside_temperature", "binary_sensor.back_door", "sensor.garden_soil_moisture"]);
    for (const who of ["member", "visitor"] as const) {
      const { view, sent } = await board(who, picked);
      expect(rowsOf(view!)).toEqual(["Front door: Locked", "Outside temperature: 3.8", "Back door: Open", "Garden soil moisture: Unavailable"]);
      expect(sent).not.toMatch(/lock\.|sensor\.|homeassistant|127\.0\.0\.1|Maple Street/);
      expect(sent).not.toContain(FAKE_KEY);
      // Of the hundred and more others, not one.
      expect(sent).not.toMatch(/Kitchen|Alex|Energy meter|Garage/);
    }
  });

  it("sends nothing at all to who it isn't for", async () => {
    for (const [who, visibility, access] of [["visitor", "members"], ["member", "admin"], ["member", "public", { who: "member", can: new Set() } as Access]] as const) {
      const { view, sent } = await board(who, card(visibility), access);
      expect(view).toBeUndefined();
      expect(sent).not.toMatch(/Front door|Locked|lock\./);
    }
  });
});
