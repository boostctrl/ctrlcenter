import { describe, it, expect } from "vitest";
import type { MonitorEntry } from "@/lib/monitor";
import type { HaEntry, HaNotification, HaRepair, HomeAssistantSnapshot } from "@/lib/services/homeassistant";
import { GLANCES, PUBLIC_GLANCES } from "./glances";
import { detailLevel, integrationTrouble, worthALook } from "./trouble";
import { deckTrouble } from "./CommandDeck";

// Home Assistant's card, its trouble and the deck (#651): red only for what
// needs fixing, and a red card says why.

const NOW = Date.UTC(2026, 11, 16, 12);
const snap = (over: Partial<HomeAssistantSnapshot> = {}): HomeAssistantSnapshot => ({
  version: "2026.12.2",
  location: "Home",
  state: "RUNNING",
  recoveryMode: false,
  safeMode: false,
  entities: { total: 1234, unavailable: 0, unknown: 0 },
  domains: [{ domain: "light", name: "", count: 20 }],
  unavailable: [],
  unknown: [],
  automations: { total: 14, on: 12, unavailable: 0 },
  automationsOff: [],
  updates: [],
  updateCount: 0,
  batteries: [],
  lowBatteries: 0,
  repairs: [],
  repairCounts: { red: 0, amber: 0 },
  notifications: [],
  notificationCount: 0,
  integrations: { total: 30, failed: 0, retrying: 0, unloadFailed: 0, troubled: [] },
  ...over,
});
const repair = (severity: HaRepair["severity"], title: string): HaRepair => ({ id: `x/${title}`, domain: "x", integration: "X", severity, title, at: null, breaksIn: null });
const notice = (title: string): HaNotification => ({ id: title, title, message: "", at: null });
// "Philips Hue: Bridge" is the Bridge entry of Philips Hue, named as Home
// Assistant's own pages name it: "Bridge (Philips Hue)".
const entry = (said: string, state: HaEntry["state"]): HaEntry => {
  const [integration, title = ""] = said.split(": ");
  return { id: said, domain: "x", integration, entry: title, name: title ? `${title} (${integration})` : integration, state, reason: "" };
};
const ha = (data: HomeAssistantSnapshot): MonitorEntry =>
  ({ id: "ha", type: "homeassistant", label: "Home Assistant", configured: true, enabled: true, urlSet: true, actionsAllowed: false, data, error: null, at: NOW }) as MonitorEntry;

describe("Home Assistant's card", () => {
  it("is calm when nothing needs a look, and says what's counted", () => {
    expect(GLANCES.homeassistant(snap(), NOW)).toEqual({
      center: "1,234",
      caption: "entities",
      alert: false,
      trouble: undefined,
      lines: ["All entities available", "12 of 14 automations on", "Home Assistant 2026.12.2"],
    });
    expect(GLANCES.homeassistant(snap({ entities: { total: 1, unavailable: 0, unknown: 0 }, automations: { total: 0, on: 0, unavailable: 0 } }), NOW).caption).toBe("entity");
  });

  it("leads a red card with what needs fixing, its headline calm", () => {
    const g = GLANCES.homeassistant(
      snap({
        repairs: [repair("error", "Automation Morning blinds failed to set up"), repair("warning", "The country has not been configured")],
        repairCounts: { red: 1, amber: 1 },
        integrations: { total: 30, failed: 1, retrying: 0, unloadFailed: 0, troubled: [entry("Philips Hue: Bridge", "failed")] },
        notifications: [notice("Water leak in the laundry room")],
        notificationCount: 1,
        entities: { total: 1234, unavailable: 3, unknown: 0 },
      }),
      NOW
    );
    expect(g).toMatchObject({ alert: true, calm: true, trouble: "Bridge (Philips Hue) didn't set up" });
    // The worst first, a repair at error before an integration, each worded
    // to fit, never cut: the repair's title doesn't, so it's said in fewer
    // words, and the page has it whole. The entry named, as the page names
    // it, and the warning counted as what it is.
    expect(g.lines).toEqual(["A repair needs fixing", "Bridge didn't set up", "1 repair at warning"]);
    for (const l of g.lines) expect(l.length).toBeLessThanOrEqual(34);
  });

  // #651's second try-out: "Try tools didn't set up" led over a critical
  // repair.
  it("leads with a critical repair, then one at error, then an integration that didn't set up", () => {
    const g = GLANCES.homeassistant(
      snap({
        repairs: [repair("critical", "Z-Wave needs a firmware update"), repair("error", "X"), repair("error", "Y")],
        repairCounts: { red: 3, amber: 0 },
        integrations: { total: 30, failed: 1, retrying: 0, unloadFailed: 0, troubled: [entry("Try tools: Shed hub", "failed")] },
      }),
      NOW
    );
    expect(g.lines).toEqual(["1 critical repair", "2 repairs at error", "Shed hub didn't set up"]);
    const one = GLANCES.homeassistant(snap({ repairs: [repair("critical", "Z-Wave needs updating")], repairCounts: { red: 1, amber: 0 } }), NOW);
    expect(one.lines[0]).toBe("Z-Wave needs updating");
  });

  // #651's review: past the list's cap, the repairs at error were counted
  // as every red one listed, less the critical ones listed.
  it("counts the red repairs from them all, not the ones listed", () => {
    const listed = [...Array.from({ length: 60 }, (_, i) => repair("critical", `C${i}`)), ...Array.from({ length: 40 }, (_, i) => repair("error", `E${i}`))];
    const g = GLANCES.homeassistant(snap({ repairs: listed, repairCounts: { red: 130, amber: 0, critical: 60 } }), NOW);
    expect(g.lines.slice(0, 2)).toEqual(["60 critical repairs", "70 repairs at error"]);
  });

  // #651's second try-out: while it restarted, the card's dot went green
  // though its last reading had a repair at error.
  it("keeps its last reading's colour while Home Assistant restarts, and says so", () => {
    const d = snap({ held: "starting", carriedFrom: NOW - 60_000, repairs: [repair("error", "X")], repairCounts: { red: 1, amber: 0 } });
    const g = GLANCES.homeassistant(d, NOW);
    expect(g).toMatchObject({ alert: true, lines: ["Starting: its last reading", "X", "All entities available"] });
    expect(integrationTrouble(ha(d), NOW).map((t) => t.tone)).toEqual(["down"]);
    expect(PUBLIC_GLANCES.homeassistant(d, NOW).lines[0]).toBe("Starting");
  });

  it("isn't red for what's worth a look, or for what's only counted", () => {
    const g = GLANCES.homeassistant(
      snap({
        repairs: [repair("warning", "The country has not been configured")],
        repairCounts: { red: 0, amber: 1 },
        notifications: [notice("A"), notice("B")],
        notificationCount: 2,
        integrations: { total: 30, failed: 0, retrying: 1, unloadFailed: 0, troubled: [entry("Sonos: Living room", "retrying")] },
        entities: { total: 1234, unavailable: 4, unknown: 2 },
        updateCount: 3,
        lowBatteries: 2,
      }),
      NOW
    );
    expect(g.alert).toBe(false);
    expect(g.lines).toEqual(["1 repair at warning", "2 notifications", "Living room is retrying setup"]);
    const counted = GLANCES.homeassistant(snap({ entities: { total: 1234, unavailable: 4, unknown: 2 }, updateCount: 3, lowBatteries: 2 }), NOW);
    expect(counted.alert).toBe(false);
    expect(counted.lines).toEqual(["4 entities unavailable", "12 of 14 automations on", "3 updates ready"]);
  });

  it("says it's starting, stopping or recovering, and counts nothing then", () => {
    const why = "held";
    const held = (h: NonNullable<HomeAssistantSnapshot["held"]>) =>
      snap({ held: h, recoveryMode: h === "recovery", unread: ["repairs", "notifications", "integrations", "entities"], unreadWhy: { repairs: why, notifications: why, integrations: why, entities: why } });
    expect(GLANCES.homeassistant(held("starting"), NOW)).toEqual({ center: "–", caption: "starting", alert: false, trouble: undefined, lines: ["Starting", "Read once it's running"] });
    expect(GLANCES.homeassistant(held("recovery"), NOW)).toMatchObject({ caption: "recovery mode", alert: true, lines: ["Recovery mode: config didn't load", "Its integrations aren't running"] });
    expect(PUBLIC_GLANCES.homeassistant(held("starting"), NOW)).toEqual({ center: "–", caption: "starting", alert: false, lines: ["Starting"] });
    // Starting isn't trouble; recovery mode is.
    expect(integrationTrouble(ha(held("starting")), NOW)).toEqual([]);
    expect(integrationTrouble(ha(held("recovery")), NOW)).toEqual([
      { kind: "tile", tone: "down", message: "Home Assistant is in recovery mode: its configuration didn't load" },
    ]);
    const result = { id: "ha", service: "homeassistant", label: "Home Assistant", actionsAllowed: false, error: null } as const;
    expect(detailLevel({ ...result, data: held("starting") } as never, NOW)).toBeNull();
  });

  it("says a notification is one, and counts in thousands", () => {
    expect(GLANCES.homeassistant(snap({ notifications: [notice("Water leak in hall")], notificationCount: 1 }), NOW).lines[0]).toBe("Notification: Water leak in hall");
    expect(GLANCES.homeassistant(snap({ notifications: [notice("A very long notification title that won't fit")], notificationCount: 1 }), NOW).lines[0]).toBe("1 notification");
    expect(GLANCES.homeassistant(snap({ entities: { total: 1952, unavailable: 0, unknown: 0 } }), NOW).center).toBe("1,952");
    expect(GLANCES.homeassistant(snap({ entities: { total: 23456, unavailable: 0, unknown: 0 } }), NOW).center).toBe("23.5k");
  });

  it("doesn't call repairs none when they couldn't be read", () => {
    const g = GLANCES.homeassistant(snap({ unread: ["repairs", "notifications", "integrations"] }), NOW);
    expect(g.lines[0]).toBe("Repairs and more unread");
  });

  // #651's try-out: "1 repair" beside a green dot. What's worth a look
  // stays the admin's, as the maintainer decided for every public tile
  // (#935): a visitor's counts are of what needs fixing, as Unraid's are.
  it("shows a visitor counts alone, of what needs fixing, nothing named and nothing of what's on", () => {
    const d = snap({
      repairs: [repair("error", "Automation Morning blinds failed to set up")],
      repairCounts: { red: 1, amber: 0 },
      notifications: [notice("Front door unlocked")],
      notificationCount: 1,
      integrations: { total: 30, failed: 1, retrying: 0, unloadFailed: 0, troubled: [entry("August lock", "failed")] },
    });
    expect(PUBLIC_GLANCES.homeassistant(d, NOW)).toEqual({
      center: "1,234",
      caption: "entities",
      alert: true,
      calm: true,
      lines: ["1 integration didn't set up", "1 repair needed", "14 automations"],
    });
    // A warning repair and a notification aren't counted for a visitor.
    const amber = snap({ repairs: [repair("warning", "X")], repairCounts: { red: 0, amber: 1 }, notifications: [notice("Y")], notificationCount: 1 });
    expect(PUBLIC_GLANCES.homeassistant(amber, NOW).lines).toEqual(["14 automations"]);
    expect(PUBLIC_GLANCES.homeassistant(snap(), NOW).lines).toEqual(["14 automations"]);
  });
});

describe("Home Assistant on the deck", () => {
  it("lists its repairs and notifications as they're titled, by what it calls them", () => {
    const d = snap({
      repairs: [repair("critical", "Z-Wave needs updating"), repair("warning", "The country has not been configured")],
      repairCounts: { red: 1, amber: 1 },
      notifications: [notice("Water leak in the laundry room")],
      notificationCount: 3,
    });
    expect(integrationTrouble(ha(d), NOW)).toEqual([
      { kind: "alert", tone: "down", message: "Z-Wave needs updating", word: "repair" },
      { kind: "alert", tone: "warn", message: "The country has not been configured", word: "repair" },
      { kind: "alert", tone: "warn", message: "Water leak in the laundry room", word: "notification" },
      { kind: "alert", tone: "warn", message: "2 more notifications in Home Assistant", count: 2, word: "notification" },
    ]);
    // Red, it lists what's red; amber, what's worth a look.
    const t = deckTrouble([ha(d)], NOW);
    expect(t.attention).toBe(true);
    expect(t.alerts).toEqual([{ type: "homeassistant", word: "repair", count: 1 }]);
    const amber = deckTrouble([ha({ ...d, repairs: d.repairs.slice(1), repairCounts: { red: 0, amber: 1 } })], NOW);
    expect(amber.attention).toBe(false);
    expect(amber.degraded).toBe(true);
    expect(amber.alerts).toEqual([
      { type: "homeassistant", word: "repair", count: 1 },
      { type: "homeassistant", word: "notification", count: 3 },
    ]);
  });

  it("is worth a look for a notification, a warning repair or an integration retrying, and red for one that failed", () => {
    expect(worthALook(ha(snap({ notifications: [notice("A")], notificationCount: 1 })), NOW)).toBe(true);
    expect(worthALook(ha(snap({ integrations: { total: 3, failed: 0, retrying: 1, unloadFailed: 0, troubled: [entry("Sonos", "retrying")] } })), NOW)).toBe(true);
    expect(worthALook(ha(snap({ entities: { total: 10, unavailable: 5, unknown: 1 }, updateCount: 4, lowBatteries: 3 })), NOW)).toBe(false);
    const failed = deckTrouble([ha(snap({ integrations: { total: 3, failed: 1, retrying: 0, unloadFailed: 0, troubled: [entry("Philips Hue", "failed")] } }))], NOW);
    expect(failed.fixing).toEqual(["Home Assistant"]);
    expect(failed.problems).toEqual([expect.objectContaining({ tone: "down", message: "Philips Hue didn't set up", source: "Home Assistant" })]);
  });

  // A proxy that doesn't pass /api/websocket on leaves the repairs, the
  // notifications and the integrations unread: an error-level repair or a
  // failed integration would go unseen. That's worth a look, with what to
  // change, on the deck, the card and the page alike.
  it("is worth a look when its WebSocket API couldn't be read, and says what to change", () => {
    const why = "Its WebSocket API didn't answer: if a reverse proxy is in front of Home Assistant, let it pass WebSocket connections on to /api/websocket";
    const d = snap({ unread: ["repairs", "notifications", "integrations"], unreadWhy: { repairs: why, notifications: why, integrations: why } });
    expect(integrationTrouble(ha(d), NOW)).toEqual([
      { kind: "health", tone: "warn", message: `Home Assistant's repairs, notifications and integrations couldn't be read. ${why}` },
    ]);
    expect(worthALook(ha(d), NOW)).toBe(true);
    const t = deckTrouble([ha(d)], NOW);
    expect(t.degraded).toBe(true);
    expect(t.problems).toEqual([expect.objectContaining({ tone: "warn", source: "Home Assistant" })]);
    const card = GLANCES.homeassistant(d, NOW);
    expect(card.alert).toBe(false);
    expect(card.lines[0]).toBe("Repairs and more unread");
    const result = { id: "ha", service: "homeassistant", label: "Home Assistant", actionsAllowed: false, error: null } as const;
    expect(detailLevel({ ...result, data: d } as never, NOW)).toBe("warn");
  });

  it("is worth a look, never red, for an integration that couldn't be unloaded", () => {
    const d = snap({ integrations: { total: 3, failed: 0, retrying: 0, unloadFailed: 1, troubled: [entry("Sun", "unloadFailed")] } });
    expect(GLANCES.homeassistant(d, NOW)).toMatchObject({ alert: false, lines: ["Sun couldn't unload", "All entities available", "12 of 14 automations on"] });
    expect(integrationTrouble(ha(d), NOW)).toEqual([
      { kind: "health", tone: "warn", message: "Sun couldn't be unloaded, and is still running: restart Home Assistant to reload it" },
    ]);
    expect(PUBLIC_GLANCES.homeassistant(d, NOW).lines).toEqual(["14 automations"]);
  });

  it("gives its page the card's verdict", () => {
    const result = { id: "ha", service: "homeassistant", label: "Home Assistant", actionsAllowed: false, error: null } as const;
    expect(detailLevel({ ...result, data: snap({ repairs: [repair("error", "X")], repairCounts: { red: 1, amber: 0 } }) } as never, NOW)).toBe("down");
    expect(detailLevel({ ...result, data: snap({ notifications: [notice("A")], notificationCount: 1 }) } as never, NOW)).toBe("warn");
    expect(detailLevel({ ...result, data: snap() } as never, NOW)).toBeNull();
  });
});
