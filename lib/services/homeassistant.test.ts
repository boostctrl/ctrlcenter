import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import http from "node:http";
import { FAKE_KEY, acceptWebSocket, startFakeServices } from "../../scripts/fake-services.mjs";
import {
  BAD_REQUEST,
  BANNED,
  INVALID_TOKEN,
  NOT_API,
  NO_API,
  SOCKET_BLOCKED,
  forgetHaReadings,
  forgetHaRefusals,
  HA_GONE_AFTER_MS,
  HA_LIST_CAP,
  HELD_WHY,
  getHomeAssistantSnapshot,
  haEntityNow,
  haListed,
  haReadings,
  heldOf,
  mapHomeAssistant,
  mapHaConfig,
  mapHaEntries,
  mapHaNotifications,
  mapHaRepairs,
  mapHaStates,
  plainText,
  probeHomeAssistant,
  probeSummary,
  type HomeAssistantSnapshot,
  wasDown,
} from "./homeassistant";
import { ServiceError } from "./http";
import { entryIssue, haProblemList, haTrouble, unreadLine } from "./homeassistant-health";

vi.mock("../log", () => ({ log: { warn: vi.fn(), info: vi.fn(), debug: vi.fn() }, hostOf: (u: string) => u, errorReason: (e: unknown) => String(e) }));

// Home Assistant (#651): its REST API and its WebSocket API, read-only.

const state = (entity_id: string, s: string, attributes: Record<string, unknown> = {}, last_changed = "2026-12-16T10:00:00+00:00") => ({ entity_id, state: s, attributes, last_changed });

describe("reading what Home Assistant says", () => {
  it("takes its version, its location's name and how it's running, and nothing of where it is", () => {
    expect(mapHaConfig({ version: "2026.12.2", location_name: "Home", state: "RUNNING", recovery_mode: false, safe_mode: true, latitude: 52.1 })).toEqual({
      version: "2026.12.2",
      location: "Home",
      state: "RUNNING",
      recoveryMode: false,
      safeMode: true,
    });
    // JSON at /api/config that isn't Home Assistant's.
    expect(() => mapHaConfig({ ok: true })).toThrow(NOT_API);
  });

  it("counts the entities by domain, and names the ones unavailable or unknown", () => {
    const s = mapHaStates([
      state("light.kitchen", "on", { friendly_name: "Kitchen" }),
      state("light.porch", "off", { friendly_name: "Porch" }),
      state("sensor.garage", "unavailable", { friendly_name: "Garage door" }),
      state("sensor.washer", "unknown", { friendly_name: "Washer remaining" }),
      // A button never pressed reads unknown, and that's how it's meant to be.
      state("button.restart", "unknown", { friendly_name: "Restart" }),
      state("scene.movie", "unknown"),
      state("automation.porch", "on"),
      state("automation.blinds", "unavailable", { friendly_name: "Morning blinds" }),
      state("automation.away", "off"),
      { state: "on" },
    ]);
    expect(s.entities).toEqual({ total: 9, unavailable: 2, unknown: 1 });
    expect(s.domains[0]).toEqual({ domain: "automation", name: "", count: 3 });
    expect(s.domains.find((d) => d.domain === "light")).toEqual({ domain: "light", name: "", count: 2 });
    expect(s.unavailable.map((e) => e.name)).toEqual(["Garage door", "Morning blinds"]);
    expect(s.unknown.map((e) => e.id)).toEqual(["sensor.washer"]);
    expect(s.unavailable[0].since).toBe(Date.parse("2026-12-16T10:00:00+00:00"));
    expect(s.automations).toEqual({ total: 3, on: 1, unavailable: 1 });
  });

  it("names each domain as Home Assistant does, where it says", () => {
    const s = mapHaStates([state("todo.shopping", "2"), state("light.kitchen", "on")], { "component.todo.title": "To-do list" });
    expect(s.domains).toEqual([
      { domain: "light", name: "", count: 1 },
      { domain: "todo", name: "To-do list", count: 1 },
    ]);
  });

  it("names the automations off, the unavailable first", () => {
    const s = mapHaStates([
      state("automation.porch", "on"),
      state("automation.away", "off", { friendly_name: "Away mode" }),
      state("automation.blinds", "unavailable", { friendly_name: "Morning blinds" }),
      state("automation.vacation", "off", { friendly_name: "Vacation mode" }),
    ]);
    expect(s.automationsOff.map((a) => [a.name, a.state])).toEqual([
      ["Morning blinds", "unavailable"],
      ["Away mode", "off"],
      ["Vacation mode", "off"],
    ]);
  });

  // #651's try-out: in recovery mode the page said "All 11 integrations set
  // up", the chart dropped to nothing, and the alerts sent clears nobody
  // made. Starting, stopping, recovering or in safe mode, nothing it says
  // is taken as it stands.
  it("holds everything while Home Assistant starts, stops, recovers or runs in safe mode", () => {
    expect(heldOf({ state: "RUNNING", recoveryMode: false, safeMode: false })).toBeUndefined();
    expect(heldOf({ state: "NOT_RUNNING", recoveryMode: false, safeMode: false })).toBe("starting");
    expect(heldOf({ state: "STARTING", recoveryMode: false, safeMode: false })).toBe("starting");
    expect(heldOf({ state: "STOPPING", recoveryMode: false, safeMode: false })).toBe("stopping");
    expect(heldOf({ state: "FINAL_WRITE", recoveryMode: false, safeMode: false })).toBe("stopping");
    expect(heldOf({ state: "RUNNING", recoveryMode: true, safeMode: false })).toBe("recovery");
    expect(heldOf({ state: "RUNNING", recoveryMode: false, safeMode: true })).toBe("safe");
    const replies = {
      config: { version: "2026.12.2", location_name: "Home", state: "RUNNING", recovery_mode: true },
      states: [state("light.kitchen", "on"), state("sensor.garage", "unavailable")],
      repairs: { issues: [] },
      notifications: [{ notification_id: "a", title: "Leak", message: "" }],
      entries: [{ entry_id: "1", domain: "adguard", title: "AdGuard", state: "not_loaded", disabled_by: null }],
    };
    const s = mapHomeAssistant(replies);
    expect(s.held).toBe("recovery");
    expect(s.unread).toEqual(["repairs", "notifications", "integrations", "entities"]);
    expect(s.unreadWhy?.integrations).toBe(HELD_WHY.recovery);
    expect([s.entities.total, s.unavailable.length, s.notificationCount, s.integrations.total, s.updateCount]).toEqual([0, 0, 0, 0, 0]);
    expect(probeSummary(s)).toBe(`Home Assistant 2026.12.2 at Home. ${HELD_WHY.recovery}`);
    const starting = mapHomeAssistant({ ...replies, config: { ...replies.config, recovery_mode: false, state: "NOT_RUNNING" } });
    expect(starting.held).toBe("starting");
    // Red for recovery mode alone; starting is how it should be.
    expect(haProblemList(s).map((p) => p.tone)).toEqual(["down"]);
    expect(haProblemList(starting)).toEqual([]);
  });

  it("lists the updates waiting and the batteries that are low", () => {
    const s = mapHaStates([
      state("update.core", "on", { friendly_name: "Home Assistant Core Update", installed_version: "2026.12.2", latest_version: "2026.12.3", in_progress: false }),
      // Skipped, or up to date: off.
      state("update.os", "off", { installed_version: "17.0", latest_version: "17.0" }),
      state("update.z2m", "on", { friendly_name: "Zigbee2MQTT", installed_version: "2.7.1", latest_version: "2.8.0", in_progress: 40 }),
      state("sensor.lock_battery", "14", { friendly_name: "Front door lock battery", device_class: "battery", unit_of_measurement: "%" }),
      state("sensor.motion_battery", "8.4", { friendly_name: "Hallway motion battery", device_class: "battery", unit_of_measurement: "%" }),
      state("sensor.leak_battery", "71", { device_class: "battery", unit_of_measurement: "%" }),
      state("sensor.gone_battery", "unavailable", { device_class: "battery", unit_of_measurement: "%" }),
      state("binary_sensor.gate_battery", "on", { friendly_name: "Gate battery", device_class: "battery" }),
      state("binary_sensor.door_battery", "off", { device_class: "battery" }),
    ]);
    expect(s.updates).toEqual([
      { id: "update.core", name: "Home Assistant Core Update", installed: "2026.12.2", latest: "2026.12.3", installing: false },
      { id: "update.z2m", name: "Zigbee2MQTT", installed: "2.7.1", latest: "2.8.0", installing: true },
    ]);
    expect(s.updateCount).toBe(2);
    expect(s.batteries).toEqual([
      { id: "binary_sensor.gate_battery", name: "Gate battery", level: null },
      { id: "sensor.motion_battery", name: "Hallway motion battery", level: 8 },
      { id: "sensor.lock_battery", name: "Front door lock battery", level: 14 },
    ]);
    expect(s.lowBatteries).toBe(3);
  });

  it("caps the lists of a big home, and counts every one", () => {
    const many = Array.from({ length: 400 }, (_, i) => state(`sensor.s${i}`, "unavailable", { friendly_name: `Sensor ${i}` }));
    const s = mapHaStates(many);
    expect(s.entities.unavailable).toBe(400);
    expect(s.unavailable).toHaveLength(250);
    // In the order a person counts.
    expect(s.unavailable.slice(0, 3).map((e) => e.name)).toEqual(["Sensor 0", "Sensor 1", "Sensor 2"]);
  });

  it("titles each repair in Home Assistant's own words, the most severe first, leaving out the ignored", () => {
    const issues = {
      issues: [
        { domain: "homeassistant", issue_id: "country_not_configured", translation_key: "country_not_configured", severity: "warning", created: "2026-12-10T00:00:00+00:00", ignored: false, dismissed_version: null },
        {
          domain: "automation",
          issue_id: "automation.blinds_validation_failed_actions",
          translation_key: "validation_failed_actions",
          translation_placeholders: { name: "Morning blinds" },
          severity: "error",
          created: "2026-12-15T00:00:00+00:00",
          breaks_in_ha_version: null,
        },
        { domain: "hue", issue_id: "old_bridge", translation_key: "deprecated_bridge", severity: "critical", ignored: true, dismissed_version: "2026.11.0" },
        // No translation: said as what it is.
        { domain: "zwave_js", issue_id: "x", translation_key: "invalid_server_version", severity: "critical", breaks_in_ha_version: "2027.1.0" },
      ],
    };
    const texts = {
      "component.automation.issues.validation_failed_actions.title": "Automation {name} failed to set up",
      "component.homeassistant.issues.country_not_configured.title": "The country has not been configured",
    };
    const r = mapHaRepairs(issues, texts, { "component.automation.title": "Automation", "component.zwave_js.title": "Z-Wave" });
    expect(r.repairs.map((x) => [x.severity, x.title])).toEqual([
      ["critical", "Z-Wave: invalid server version"],
      ["error", "Automation Morning blinds failed to set up"],
      ["warning", "The country has not been configured"],
    ]);
    expect(r.repairs[0].breaksIn).toBe("2027.1.0");
    expect(r.repairs[2].integration).toBe("Homeassistant");
    expect(r.repairCounts).toEqual({ red: 2, amber: 1, critical: 1 });
  });

  // #651's review: past the list's cap, the critical ones are still counted.
  it("counts every repair, though it lists at most its cap", () => {
    const issue = (n: number, severity: string) => ({ domain: "zwave_js", issue_id: `i${n}`, translation_key: "x", severity, created: "2026-12-15T00:00:00+00:00" });
    const r = mapHaRepairs({
      issues: [...Array.from({ length: 70 }, (_, i) => issue(i, "error")), ...Array.from({ length: 60 }, (_, i) => issue(100 + i, "critical")), issue(999, "warning")],
    });
    expect(r.repairs).toHaveLength(HA_LIST_CAP);
    expect(r.repairCounts).toEqual({ red: 130, amber: 1, critical: 60 });
  });

  it("reads each notification without its Markdown, newest first", () => {
    const n = mapHaNotifications([
      { notification_id: "old", title: "Login attempt failed", message: "From 192.0.2.50.", created_at: "2026-12-10T00:00:00+00:00" },
      {
        notification_id: "leak",
        title: "Water **leak**",
        message: "The **laundry sensor** reported water. See [the laundry](/lovelace/laundry), and `check` under\n\nthe washer.",
        created_at: "2026-12-16T00:00:00+00:00",
      },
      { notification_id: "bare", message: "No title here", created_at: null },
    ]);
    expect(n.notifications.map((x) => [x.id, x.title, x.message])).toEqual([
      ["leak", "Water leak", "The laundry sensor reported water. See the laundry, and check under the washer."],
      ["old", "Login attempt failed", "From 192.0.2.50."],
      ["bare", "No title here", ""],
    ]);
    expect(n.notificationCount).toBe(3);
    expect(plainText("# Heading\n- item *one*")).toBe("Heading item one");
    // No angle bracket survives, however nested (CodeQL's finding on #1140).
    expect(plainText("<<b>script>alert(1)<</b>/script> 2 < 3")).not.toMatch(/[<>]/);
  });

  it("names the integrations that didn't set up, the failed first, and leaves out the ones turned off", () => {
    const e = mapHaEntries(
      [
        { entry_id: "1", domain: "met", title: "Home", state: "setup_retry", reason: "Update of data from the web site failed:", disabled_by: null },
        { entry_id: "2", domain: "sun", title: "Sun", state: "loaded", disabled_by: null },
        { entry_id: "3", domain: "hue", title: "Bridge", state: "setup_error", reason: null, disabled_by: null },
        { entry_id: "4", domain: "plex", title: "Plex", state: "setup_error", disabled_by: "user" },
        { entry_id: "5", domain: "radio_browser", title: "Radio Browser", state: "setup_in_progress", disabled_by: null },
        // Couldn't be unloaded: still loaded and running, not failed.
        { entry_id: "6", domain: "sun", title: "Sun", state: "failed_unload", reason: null, disabled_by: null },
      ],
      { "component.met.title": "Met.no", "component.hue.title": "Philips Hue", "component.sun.title": "Sun" }
    );
    expect(e.total).toBe(5);
    expect(e.failed).toBe(1);
    expect(e.retrying).toBe(1);
    expect(e.unloadFailed).toBe(1);
    expect(e.troubled.map((x) => [x.name, x.state])).toEqual([
      ["Bridge (Philips Hue)", "failed"],
      ["Home (Met.no)", "retrying"],
      ["Sun", "unloadFailed"],
    ]);
    // The entry's own name, for a card's line.
    expect(e.troubled.map((x) => x.entry)).toEqual(["Bridge", "Home", ""]);
    expect(entryIssue(e.troubled[2])).toBe("Sun couldn't be unloaded, and is still running: restart Home Assistant to reload it");
    // One plain sentence (#651's try-out: four colons deep).
    expect(entryIssue(e.troubled[1])).toBe("Home (Met.no) can't set up, and Home Assistant keeps retrying: Update of data from the web site failed");
    expect(entryIssue(e.troubled[0])).toBe("Bridge (Philips Hue) didn't set up");
  });
});

const snapshot = (over: Partial<HomeAssistantSnapshot> = {}): HomeAssistantSnapshot => ({
  version: "2026.12.2",
  location: "Home",
  state: "RUNNING",
  recoveryMode: false,
  safeMode: false,
  entities: { total: 0, unavailable: 0, unknown: 0 },
  domains: [],
  unavailable: [],
  unknown: [],
  automations: { total: 0, on: 0, unavailable: 0 },
  automationsOff: [],
  updates: [],
  updateCount: 0,
  batteries: [],
  lowBatteries: 0,
  repairs: [],
  repairCounts: { red: 0, amber: 0 },
  notifications: [],
  notificationCount: 0,
  integrations: { total: 0, failed: 0, retrying: 0, unloadFailed: 0, troubled: [] },
  ...over,
});

describe("what needs a look", () => {
  const failed = { id: "1", domain: "hue", integration: "Philips Hue", entry: "", name: "Philips Hue", state: "failed" as const, reason: "" };
  const retrying = { id: "2", domain: "sonos", integration: "Sonos", entry: "", name: "Sonos: Living room", state: "retrying" as const, reason: "Unable to connect" };

  it("is red for recovery mode and an integration that failed, amber for one retrying and safe mode", () => {
    const d = snapshot({ recoveryMode: true, safeMode: true, integrations: { total: 3, failed: 1, retrying: 1, unloadFailed: 0, troubled: [failed, retrying] } });
    expect(haProblemList(d).map((p) => [p.tone, p.line])).toEqual([
      ["down", "Recovery mode: config didn't load"],
      ["down", "Philips Hue didn't set up"],
      ["warn", "Sonos is retrying setup"],
      ["warn", "Safe mode: no custom integrations"],
    ]);
    expect(haTrouble(d)).toBe("Home Assistant is in recovery mode: its configuration didn't load, and Philips Hue didn't set up");
    for (const p of haProblemList(d)) expect(p.line.length).toBeLessThanOrEqual(34);
  });

  // Each card line fits, never cut: a long name gives way to fewer words
  // (#651's try-out: "Failed to set up: AdGuard Home: A…").
  it("words a card's line to fit, and never cuts it", () => {
    const long = { ...failed, integration: "Meteorologisk institutt (Met.no)", entry: "", name: "Meteorologisk institutt (Met.no): Home" };
    expect(haProblemList(snapshot({ integrations: { total: 3, failed: 1, retrying: 0, unloadFailed: 0, troubled: [long] } }))[0].line).toBe("An integration didn't set up");
    expect(haProblemList(snapshot({ integrations: { total: 3, failed: 1, retrying: 0, unloadFailed: 0, troubled: [{ ...failed, integration: "AdGuard Home" }] } }))[0]).toMatchObject({
      line: "AdGuard Home didn't set up",
    });
  });

  it("counts several integrations past the one it names", () => {
    const d = snapshot({ integrations: { total: 9, failed: 3, retrying: 0, unloadFailed: 0, troubled: [failed, { ...failed, id: "x", name: "ESPHome" }, { ...failed, id: "y", name: "MQTT" }] } });
    expect(haProblemList(d)).toEqual([{ says: "Philips Hue didn't set up, and 2 more integrations did too", line: "3 integrations didn't set up", tone: "down" }]);
    expect(haTrouble(snapshot())).toBeUndefined();
  });

  it("is amber, never red, for one that couldn't be unloaded", () => {
    const stuck = { id: "3", domain: "sun", integration: "Sun", entry: "", name: "Sun", state: "unloadFailed" as const, reason: "" };
    const d = snapshot({ integrations: { total: 3, failed: 0, retrying: 0, unloadFailed: 1, troubled: [stuck] } });
    expect(haProblemList(d)).toEqual([
      { says: "Sun couldn't be unloaded, and is still running: restart Home Assistant to reload it", line: "Sun couldn't unload", tone: "warn" },
    ]);
    expect(haTrouble(d)).toBeUndefined();
  });

  it("is worth a look when a part couldn't be read, saying what to change", () => {
    const d = snapshot({
      unread: ["repairs", "notifications", "integrations"],
      unreadWhy: { repairs: SOCKET_BLOCKED, notifications: SOCKET_BLOCKED, integrations: SOCKET_BLOCKED },
    });
    expect(haProblemList(d)).toEqual([
      { says: `Home Assistant's repairs, notifications and integrations couldn't be read. ${SOCKET_BLOCKED}`, line: "Repairs and more unread", tone: "warn" },
    ]);
    // Parts unread for different reasons are each said.
    const two = snapshot({ unread: ["repairs", "integrations"], unreadWhy: { repairs: "A", integrations: "B" } });
    expect(haProblemList(two)[0].says).toBe("Home Assistant's repairs couldn't be read. A. Home Assistant's integrations couldn't be read. B");
  });

  it("says which part couldn't be read", () => {
    expect(unreadLine(snapshot())).toBeNull();
    expect(unreadLine(snapshot({ unread: ["integrations"] }))).toBe("Couldn't read its integrations");
    expect(unreadLine(snapshot({ unread: ["repairs", "notifications", "integrations"] }))).toBe("Repairs and more unread");
  });
});

describe("talking to it", () => {
  let fake: { base: string; close: () => Promise<void> };
  beforeAll(async () => {
    fake = await startFakeServices();
  });
  afterAll(() => fake.close());
  beforeEach(() => forgetHaRefusals());

  // A server that answers every request as told, and whose upgrades go
  // where told.
  async function server(answer: (req: http.IncomingMessage, res: http.ServerResponse) => void, upgrade?: (req: http.IncomingMessage, socket: import("node:stream").Duplex) => void) {
    const s = http.createServer(answer);
    s.on("upgrade", upgrade ?? ((_req, socket) => socket.end("HTTP/1.1 404 Not Found\r\n\r\n")));
    await new Promise<void>((r) => s.listen(0, "127.0.0.1", r));
    const { port } = s.address() as { port: number };
    return { url: `http://127.0.0.1:${port}`, close: () => new Promise<void>((r) => s.close(() => r())) };
  }
  const json = (res: http.ServerResponse, status: number, body: unknown) => {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(body));
  };

  it("reads the sample through both APIs, and says so in Test connection", async () => {
    const cfg = { url: `${fake.base}/homeassistant`, apiKey: FAKE_KEY };
    const s = await getHomeAssistantSnapshot(cfg);
    expect(s.unread).toBeUndefined();
    expect(s.repairs.map((r) => r.title)).toEqual(["Automation Morning blinds failed to set up", "The country has not been configured"]);
    expect(s.integrations.troubled.map((e) => e.name)).toEqual(["Living room (Sonos)"]);
    expect(await probeHomeAssistant(cfg)).toEqual({
      ok: true,
      detail: `Home Assistant 2026.12.2 at Maple Street: ${s.entities.total} entities, 2 repairs, 2 notifications`,
    });
  });

  it("says a wrong token is one", async () => {
    expect(await probeHomeAssistant({ url: `${fake.base}/homeassistant`, apiKey: "wrong" })).toEqual({ ok: false, error: INVALID_TOKEN });
  });

  it("says what to change for each way a request is turned away", async () => {
    for (const [status, words] of [
      [400, BAD_REQUEST],
      [403, BANNED],
      [404, NO_API],
    ] as const) {
      const s = await server((_req, res) => json(res, status, { message: "no" }));
      expect(await probeHomeAssistant({ url: s.url, apiKey: "k" }), String(status)).toEqual({ ok: false, error: words });
      await s.close();
    }
    // A sign-in page in front of it.
    const page = await server((_req, res) => {
      res.writeHead(200, { "content-type": "text/html" });
      res.end("<html>Sign in</html>");
    });
    expect(await probeHomeAssistant({ url: page.url, apiKey: "k" })).toEqual({ ok: false, error: NOT_API });
    // An address with a page's path after it, as copied from the browser.
    expect(await probeHomeAssistant({ url: `${page.url}/lovelace/0`, apiKey: "k" })).toEqual({
      ok: false,
      error: `This address has a page's path after it (/lovelace/0): use Home Assistant's address alone, such as ${page.url}`,
    });
    await page.close();
  });

  it("reads the rest when its WebSocket API doesn't answer, and says why", async () => {
    // REST passed on to the sample, and every upgrade refused: a proxy that
    // doesn't pass WebSockets on.
    const proxy = await server((req, res) => {
      const up = http.request(`${fake.base}/homeassistant${req.url}`, { headers: req.headers }, (r) => {
        res.writeHead(r.statusCode ?? 502, r.headers);
        r.pipe(res);
      });
      up.end();
    });
    const s = await getHomeAssistantSnapshot({ url: proxy.url, apiKey: FAKE_KEY });
    expect(s.unread).toEqual(["repairs", "notifications", "integrations"]);
    expect(s.unreadWhy?.repairs).toBe(SOCKET_BLOCKED);
    expect(s.repairs).toEqual([]);
    expect(s.entities.total).toBeGreaterThan(0);
    expect(probeSummary(s)).toBe(
      `Home Assistant 2026.12.2 at Maple Street: ${s.entities.total} entities. It couldn't read the repairs, the notifications or the integrations' state. ${SOCKET_BLOCKED}`
    );
    await proxy.close();
  });

  it("reads the parts the token may, and says which it can't", async () => {
    const s = await server(
      (req, res) => {
        if (req.url === "/api/config") return json(res, 200, { version: "2026.12.2", location_name: "Home", state: "RUNNING" });
        return json(res, 200, [state("light.kitchen", "on")]);
      },
      (req, socket) => {
        const ws = acceptWebSocket(req, socket, (text: string, ws: { send: (t: string) => void }) => {
          const m = JSON.parse(text);
          if (m.type === "auth") return ws.send(JSON.stringify({ type: "auth_ok", ha_version: "2026.12.2" }));
          if (m.type === "repairs/list_issues") return ws.send(JSON.stringify({ id: m.id, type: "result", success: false, error: { code: "unauthorized", message: "Unauthorized" } }));
          if (m.type === "config_entries/get") return ws.send(JSON.stringify({ id: m.id, type: "result", success: false, error: { code: "unknown_command", message: "Unknown command." } }));
          ws.send(JSON.stringify({ id: m.id, type: "result", success: true, result: [] }));
        });
        ws?.send(JSON.stringify({ type: "auth_required", ha_version: "2026.12.2" }));
      }
    );
    const snap = await getHomeAssistantSnapshot({ url: s.url, apiKey: "k" });
    expect(snap.unread).toEqual(["repairs", "integrations"]);
    expect(snap.unreadWhy).toEqual({
      repairs: "The token's user can't read the repairs: make the token as an administrator",
      integrations: "This Home Assistant doesn't answer for the integrations' state: update it",
    });
    expect(snap.notificationCount).toBe(0);
    await s.close();
  });
  // #651's review: on a big home, the states can take most of the reading's
  // time, and the names were asked for only once they'd come, past the
  // WebSocket session's deadline. Now they're asked with the rest.
  it("asks for the names it needs without waiting for the states", async () => {
    const seen: string[] = [];
    let asked: () => void = () => {};
    const bothAsked = new Promise<void>((r) => (asked = r));
    const s = await server(
      (req, res) => {
        if (req.url === "/api/config") return json(res, 200, { version: "2026.12.2", location_name: "Home", state: "RUNNING" });
        // The states answer once both kinds of names have been asked for, or
        // after a while all the same.
        const answer = () => {
          seen.push("states");
          json(res, 200, [state("light.kitchen", "on"), state("sensor.porch", "21")]);
        };
        void Promise.race([bothAsked, new Promise((r) => setTimeout(r, 1_500))]).then(answer);
      },
      (req, socket) => {
        const ws = acceptWebSocket(req, socket, (text: string, ws: { send: (t: string) => void }) => {
          const m = JSON.parse(text);
          const ok = (result: unknown) => ws.send(JSON.stringify({ id: m.id, type: "result", success: true, result }));
          if (m.type === "auth") return ws.send(JSON.stringify({ type: "auth_ok", ha_version: "2026.12.2" }));
          if (m.type === "repairs/list_issues")
            return ok({ issues: [{ domain: "zwave_js", issue_id: "x", translation_key: "old_firmware", severity: "error", created: "2026-12-15T00:00:00+00:00" }] });
          if (m.type === "frontend/get_translations") {
            seen.push(`${m.category}${m.integration ? `: ${m.integration.join(", ")}` : ""}`);
            if (seen.includes("title") && seen.includes("issues: zwave_js")) asked();
            return ok({
              resources:
                m.category === "title"
                  ? { "component.light.title": "Light", "component.sensor.title": "Sensor", "component.zwave_js.title": "Z-Wave" }
                  : { "component.zwave_js.issues.old_firmware.title": "A Z-Wave stick's firmware is too old" },
            });
          }
          ok([]);
        });
        ws?.send(JSON.stringify({ type: "auth_required", ha_version: "2026.12.2" }));
      }
    );
    const snap = await getHomeAssistantSnapshot({ url: s.url, apiKey: "k" });
    // Every loaded integration's title, asked for at once, and the repairs'
    // texts for theirs, both before the states had come.
    expect(seen).toEqual(["title", "issues: zwave_js", "states"]);
    expect(snap.domains.map((d) => d.name).sort()).toEqual(["Light", "Sensor"]);
    expect(snap.repairs.map((r) => [r.integration, r.title])).toEqual([["Z-Wave", "A Z-Wave stick's firmware is too old"]]);
    await s.close();
  });

  // A refused token is a failed sign-in to Home Assistant: a "Login attempt
  // failed" notification each time, and with login_attempts_threshold set,
  // a ban on CtrlCenter's address, which may be a proxy's shared with
  // everyone. So it's sent once.
  it("stops sending a token Home Assistant refused, until it or the address changes", async () => {
    let asked = 0;
    let taken = "right";
    const s = await server((req, res) => {
      asked += 1;
      if (req.headers.authorization !== `Bearer ${taken}`) return json(res, 401, { message: "401: Unauthorized" });
      if (req.url === "/api/config") return json(res, 200, { version: "2026.12.2", location_name: "Home", state: "RUNNING" });
      return json(res, 200, [state("light.kitchen", "on")]);
    });
    const wrong = { url: s.url, apiKey: "wrong" };
    await expect(getHomeAssistantSnapshot(wrong)).rejects.toThrow(INVALID_TOKEN);
    expect(asked).toBe(1);
    // Every later reading is refused at once, without asking.
    for (let i = 0; i < 5; i++) await expect(getHomeAssistantSnapshot(wrong)).rejects.toThrow(INVALID_TOKEN);
    expect(asked).toBe(1);
    expect(INVALID_TOKEN).toMatch(/^Invalid token: .*won't send this one again, so Home Assistant doesn't ban its address$/);
    // The same address with a trailing slash is the same address.
    await expect(getHomeAssistantSnapshot({ ...wrong, url: `${s.url}/` })).rejects.toThrow(INVALID_TOKEN);
    expect(asked).toBe(1);
    // Another address asks afresh.
    await expect(getHomeAssistantSnapshot({ ...wrong, url: s.url.replace("127.0.0.1", "localhost") })).rejects.toThrow(INVALID_TOKEN);
    expect(asked).toBe(2);
    // So does a new token.
    expect((await getHomeAssistantSnapshot({ url: s.url, apiKey: "right" })).entities.total).toBe(1);
    // Test connection asks once on purpose, and the reading after it still doesn't.
    asked = 0;
    expect(await probeHomeAssistant(wrong)).toEqual({ ok: false, error: INVALID_TOKEN });
    expect(asked).toBe(1);
    await expect(getHomeAssistantSnapshot(wrong)).rejects.toThrow(INVALID_TOKEN);
    expect(asked).toBe(1);
    // Taken now (the token made valid in Home Assistant), Test connection
    // lets it be read again.
    taken = "wrong";
    expect((await probeHomeAssistant(wrong)).ok).toBe(true);
    asked = 0;
    await getHomeAssistantSnapshot(wrong);
    expect(asked).toBe(2);
    await s.close();
  });

  it("stops sending a token its WebSocket API refused", async () => {
    let asked = 0;
    const s = await server(
      (req, res) => {
        asked += 1;
        if (req.url === "/api/config") return json(res, 200, { version: "2026.12.2", location_name: "Home", state: "RUNNING" });
        return json(res, 200, [state("light.kitchen", "on")]);
      },
      (req, socket) => {
        asked += 1;
        const ws = acceptWebSocket(req, socket, (text: string, ws: { send: (t: string) => void }) => {
          if (JSON.parse(text).type === "auth") ws.send(JSON.stringify({ type: "auth_invalid", message: "Invalid access token or password" }));
        });
        ws?.send(JSON.stringify({ type: "auth_required", ha_version: "2026.12.2" }));
      }
    );
    const cfg = { url: s.url, apiKey: "k" };
    await expect(getHomeAssistantSnapshot(cfg)).rejects.toThrow(INVALID_TOKEN);
    const once = asked;
    await expect(getHomeAssistantSnapshot(cfg)).rejects.toThrow(INVALID_TOKEN);
    expect(asked).toBe(once);
    await s.close();
  });

  it("remembers a few dozen refusals, the oldest forgotten first", async () => {
    let asked = 0;
    const s = await server((_req, res) => {
      asked += 1;
      json(res, 401, { message: "401: Unauthorized" });
    });
    for (let i = 0; i < 40; i++) await expect(getHomeAssistantSnapshot({ url: s.url, apiKey: `token-${i}` })).rejects.toThrow(INVALID_TOKEN);
    expect(asked).toBe(40);
    await expect(getHomeAssistantSnapshot({ url: s.url, apiKey: "token-39" })).rejects.toThrow(INVALID_TOKEN);
    expect(asked).toBe(40);
    await expect(getHomeAssistantSnapshot({ url: s.url, apiKey: "token-0" })).rejects.toThrow(INVALID_TOKEN);
    expect(asked).toBe(41);
    await s.close();
  });
  // #651's second try-out: while Home Assistant started, its card turned
  // green though its last reading had a repair at error; and an entity
  // gone at a restart read as back to normal.
  it("keeps an integration's last reading through a restart, and what it listed", async () => {
    forgetHaReadings();
    const one = (id: string, s: string) => ({ entity_id: id, state: s, attributes: {}, last_changed: "2026-12-16T10:00:00+00:00" });
    let state = "RUNNING";
    let entities = [one("light.kitchen", "on"), one("sensor.garage", "unavailable"), one("sensor.porch", "unavailable")];
    const s = await server((req, res) => {
      if (req.url === "/api/config") return json(res, 200, { version: "2026.12.2", location_name: "Home", state });
      return json(res, 200, entities);
    });
    const cfg = { url: s.url, apiKey: "k", id: "ha" };
    const first = await getHomeAssistantSnapshot(cfg, { now: 1_000 });
    expect(first.runningSince).toBe(1_000);
    expect(haEntityNow("ha", "sensor.garage")).toBe("unavailable");
    // Starting: its last reading, said as carried.
    state = "NOT_RUNNING";
    const starting = await getHomeAssistantSnapshot(cfg, { now: 2_000 });
    expect(starting).toMatchObject({ held: "starting", carriedFrom: 1_000, state: "NOT_RUNNING" });
    expect(starting.entities.total).toBe(3);
    // Not running as itself: how an entity stands now isn't known.
    expect(haEntityNow("ha", "sensor.garage")).toBeNull();
    // Running again: its run starts afresh, and what it lists now is known.
    state = "RUNNING";
    entities = [one("light.kitchen", "on"), one("sensor.porch", "unknown"), one("button.restart", "unknown")];
    const again = await getHomeAssistantSnapshot(cfg, { now: 3_000 });
    expect(again.runningSince).toBe(3_000);
    expect(again.held).toBeUndefined();
    expect(haEntityNow("ha", "sensor.garage")).toBe("absent");
    expect(haEntityNow("ha", "light.kitchen")).toBe("reporting");
    // Back, but without a value yet: not the same as reporting (#651's review).
    expect(haEntityNow("ha", "sensor.porch")).toBe("unknown");
    // A button never pressed reads unknown, and that's how it's meant to be.
    expect(haEntityNow("ha", "button.restart")).toBe("reporting");
    expect(haEntityNow("other", "light.kitchen")).toBeNull();
    // Its integration entries weren't read (no WebSocket here): not known.
    expect(haListed("ha", "entry-1")).toBeNull();
    // Without an id (a test before saving), nothing is kept.
    expect((await getHomeAssistantSnapshot({ url: s.url, apiKey: "k" })).runningSince).toBeUndefined();
    await s.close();
  });

  // #1233: what a card of sensors takes the few it's about from, and the
  // decimals it shows them with, which aren't asked for at every reading.
  it("keeps every entity as it stood, and asks how many decimals each has once an hour", async () => {
    forgetHaReadings();
    let asked = 0;
    let answers = true;
    const s = await server(
      (req, res) => {
        if (req.url === "/api/config") return json(res, 200, { version: "2026.12.2", location_name: "Home", state: "RUNNING" });
        return json(res, 200, [state("sensor.hall", "20.5501", { friendly_name: "Hall", device_class: "temperature", unit_of_measurement: "°C" }), state("input_text.code", "1234", { mode: "password" })]);
      },
      (req, socket) => {
        const ws = acceptWebSocket(req, socket, (text: string, ws: { send: (t: string) => void }) => {
          const m = JSON.parse(text);
          if (m.type === "auth") return ws.send(JSON.stringify({ type: "auth_ok", ha_version: "2026.12.2" }));
          if (m.type !== "config/entity_registry/list_for_display") return ws.send(JSON.stringify({ id: m.id, type: "result", success: true, result: [] }));
          asked++;
          ws.send(JSON.stringify(answers ? { id: m.id, type: "result", success: true, result: { entities: [{ ei: "sensor.hall", dp: 1 }, { ei: "light.kitchen" }] } } : { id: m.id, type: "result", success: false, error: { code: "unknown_command" } }));
        });
        ws?.send(JSON.stringify({ type: "auth_required", ha_version: "2026.12.2" }));
      }
    );
    const MIN = 60_000;
    const cfg = { url: s.url, apiKey: "k", id: "ha" };
    const at = async (now: number) => {
      await getHomeAssistantSnapshot(cfg, { now });
      return asked;
    };
    expect(haReadings(cfg)).toBeNull();
    expect(await at(0)).toBe(1);
    const kept = haReadings(cfg)!;
    expect([kept.at, kept.precisions]).toEqual([0, { "sensor.hall": 1 }]);
    expect(kept.entities.get("sensor.hall")).toEqual({ state: "20.5501", name: "Hall", unit: "°C", deviceClass: "temperature", figure: true });
    // What someone typed as a password isn't kept at all.
    expect(kept.entities.get("input_text.code")).toMatchObject({ state: "", secret: true });
    expect([await at(1 * MIN), await at(59 * MIN)]).toEqual([1, 1]);
    // One that couldn't be read keeps the last, and is asked again sooner.
    answers = false;
    expect([await at(60 * MIN), await at(61 * MIN), await at(70 * MIN)]).toEqual([2, 2, 3]);
    expect(haReadings(cfg)?.precisions).toEqual({ "sensor.hall": 1 });
    // Without an id (a test before saving), there's nothing to keep them for.
    await getHomeAssistantSnapshot({ url: s.url, apiKey: "k" });
    expect(asked).toBe(3);
    expect(haReadings({ url: s.url, apiKey: "k" })).toBeNull();
    // And another Home Assistant than the one they were read from has none.
    expect(haReadings({ ...cfg, apiKey: "other" })).toBeNull();
    await s.close();
  });

  // #651's review: any reading that failed started its run afresh, so a
  // home whose states read timed out now and then never sent its clears.
  it("keeps its run across a reading that failed, and starts it afresh after a long gap", async () => {
    forgetHaReadings();
    let fail = false;
    let state = "RUNNING";
    const s = await server((req, res) => {
      if (fail) return json(res, 500, { message: "500: Internal Server Error" });
      if (req.url === "/api/config") return json(res, 200, { version: "2026.12.2", location_name: "Home", state });
      return json(res, 200, [{ entity_id: "light.kitchen", state: "on", attributes: {}, last_changed: "2026-12-16T10:00:00+00:00" }]);
    });
    const cfg = { url: s.url, apiKey: "k", id: "ha" };
    const read = async (at: number, failing = false) => {
      fail = failing;
      if (failing) return getHomeAssistantSnapshot(cfg, { now: at }).then(() => "read", () => "failed");
      return (await getHomeAssistantSnapshot(cfg, { now: at })).runningSince;
    };
    const MIN = 60_000;
    expect(await read(0)).toBe(0);
    expect(await read(MIN, true)).toBe("failed");
    expect(await read(2 * MIN)).toBe(0);
    // Unread for longer than a clear waits: it may have restarted unseen.
    expect(await read(3 * MIN, true)).toBe("failed");
    expect(await read(2 * MIN + HA_GONE_AFTER_MS + 1)).toBe(2 * MIN + HA_GONE_AFTER_MS + 1);
    // Seen starting: afresh.
    state = "NOT_RUNNING";
    await read(10 * MIN);
    state = "RUNNING";
    expect(await read(11 * MIN)).toBe(11 * MIN);
    await s.close();
  });

  // #651's review: a restart between two readings, its server down for one
  // of them, is a start, though no reading saw it starting.
  it("takes only a refused or dropped connection for its server down, not a failure on CtrlCenter's side", () => {
    for (const m of ["Connection refused", "Connection dropped", "Connection closed"]) expect(wasDown(new ServiceError(m)), m).toBe(true);
    for (const m of ["Name not found", "Timed out", "Couldn't connect", "Certificate not trusted", "HTTP 502", "Network unreachable"])
      expect(wasDown(new ServiceError(m)), m).toBe(false);
  });

  it("starts its run afresh after a reading its server dropped, and not after one that answered an error", async () => {
    forgetHaReadings();
    let down = false;
    const s = await server((req, res) => {
      if (down) return void req.socket.destroy();
      if (req.url === "/api/config") return json(res, 200, { version: "2026.12.2", location_name: "Home", state: "RUNNING" });
      return json(res, 200, []);
    });
    const cfg = { url: s.url, apiKey: "k", id: "ha" };
    const MIN = 60_000;
    expect((await getHomeAssistantSnapshot(cfg, { now: 0 })).runningSince).toBe(0);
    down = true;
    await expect(getHomeAssistantSnapshot(cfg, { now: MIN })).rejects.toThrow();
    down = false;
    expect((await getHomeAssistantSnapshot(cfg, { now: 2 * MIN })).runningSince).toBe(2 * MIN);
    await s.close();
  });

  // #651's review: a component that failed to load isn't among the loaded
  // ones whose titles Home Assistant gives unasked, and read "Zwave js".
  it("asks by name for the titles of the integrations it hadn't loaded", async () => {
    const asked: string[] = [];
    const s = await server(
      (req, res) => {
        if (req.url === "/api/config") return json(res, 200, { version: "2026.12.2", location_name: "Home", state: "RUNNING" });
        return json(res, 200, [state("light.kitchen", "on")]);
      },
      (req, socket) => {
        const ws = acceptWebSocket(req, socket, (text: string, ws: { send: (t: string) => void }) => {
          const m = JSON.parse(text);
          const ok = (result: unknown) => ws.send(JSON.stringify({ id: m.id, type: "result", success: true, result }));
          if (m.type === "auth") return ws.send(JSON.stringify({ type: "auth_ok", ha_version: "2026.12.2" }));
          if (m.type === "repairs/list_issues") return ok({ issues: [{ domain: "mqtt", issue_id: "x", translation_key: "broker_gone", severity: "error" }] });
          if (m.type === "config_entries/get")
            return ok([
              { entry_id: "z", domain: "zwave_js", title: "Z-Wave JS", state: "setup_error", reason: "Requirements for zwave_js not found", disabled_by: null },
              { entry_id: "h", domain: "hue", title: "Bridge", state: "setup_retry", disabled_by: null },
              { entry_id: "l", domain: "light", title: "Light", state: "loaded", disabled_by: null },
            ]);
          if (m.type === "frontend/get_translations") {
            if (m.category === "title") asked.push(m.integration ? m.integration.join(", ") : "loaded");
            const all: Record<string, string> = { "component.zwave_js.title": "Z-Wave", "component.mqtt.title": "MQTT", "component.hue.title": "Philips Hue", "component.light.title": "Light" };
            const loaded = ["hue", "light"];
            const wanted: string[] = m.category === "title" ? (m.integration ?? loaded) : [];
            return ok({ resources: Object.fromEntries(Object.entries(all).filter(([k]) => wanted.includes(k.split(".")[1]))) });
          }
          ok([]);
        });
        ws?.send(JSON.stringify({ type: "auth_required", ha_version: "2026.12.2" }));
      }
    );
    const snap = await getHomeAssistantSnapshot({ url: s.url, apiKey: "k" });
    // Only those it hadn't named, the repairs' and the troubled entries'.
    expect(asked).toEqual(["loaded", "mqtt, zwave_js"]);
    expect(snap.integrations.troubled.map((e) => e.name)).toEqual(["Z-Wave JS (Z-Wave)", "Bridge (Philips Hue)"]);
    expect(snap.repairs.map((r) => r.integration)).toEqual(["MQTT"]);
    await s.close();
  });

  // #651's review: what was kept of one Home Assistant stood for another
  // once an integration was pointed at it, or given another token.
  it("drops what it kept of a Home Assistant once the integration is repointed", async () => {
    forgetHaReadings();
    const one = (id: string, s: string) => ({ entity_id: id, state: s, attributes: {}, last_changed: "2026-12-16T10:00:00+00:00" });
    const serve = (state: () => string, entities: unknown[]) =>
      server((req, res) => (req.url === "/api/config" ? json(res, 200, { version: "2026.12.2", location_name: "Home", state: state() }) : json(res, 200, entities)));
    let state = "RUNNING";
    const a = await serve(() => state, [one("light.kitchen", "on"), one("sensor.garage", "unavailable")]);
    const b = await serve(() => state, [one("light.hall", "on")]);
    await getHomeAssistantSnapshot({ url: a.url, apiKey: "k", id: "ha" }, { now: 1_000 });
    expect(haEntityNow("ha", "sensor.garage")).toBe("unavailable");
    // Another token for the same address: its run starts afresh.
    const token = await getHomeAssistantSnapshot({ url: a.url, apiKey: "k2", id: "ha" }, { now: 2_000 });
    expect(token.runningSince).toBe(2_000);
    // Another address, starting: nothing of the first is carried.
    state = "NOT_RUNNING";
    const starting = await getHomeAssistantSnapshot({ url: b.url, apiKey: "k2", id: "ha" }, { now: 3_000 });
    expect(starting.held).toBe("starting");
    expect(starting.carriedFrom).toBeUndefined();
    expect(starting.entities.total).toBe(0);
    expect(haEntityNow("ha", "sensor.garage")).toBeNull();
    state = "RUNNING";
    await getHomeAssistantSnapshot({ url: b.url, apiKey: "k2", id: "ha" }, { now: 4_000 });
    expect(haEntityNow("ha", "sensor.garage")).toBe("absent");
    expect(haEntityNow("ha", "light.hall")).toBe("reporting");
    await a.close();
    await b.close();
  });
});
