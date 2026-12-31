import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isValidElement, type ReactElement } from "react";

// What a Needs a look card is told of the integrations (#1230): the deck's
// own judgement for an admin, and for anyone else nothing their tiles don't
// say, of nothing they have no tile of.
const { getMonitorSnapshot } = vi.hoisted(() => ({ getMonitorSnapshot: vi.fn() }));
vi.mock("@/lib/monitor", () => ({ getMonitorSnapshot }));

import { deckTrouble } from "@/components/monitor/CommandDeck";
import { integrationTrouble } from "@/components/monitor/trouble";
import type { MonitorEntry } from "../monitor";
import type { Access, Permission } from "../permissions";
import { appItemSchema, boardsSchema, integrationSchema, newInstance, type Board, type Integration, type WidgetInstance } from "../schema";
import { integrationLabels, SERVICE_IDS, SERVICE_META, type ServiceId } from "../services/ids";
import { asWho } from "../testing/access";
import { L, NOW, SNAPSHOTS } from "../testing/leak-snapshots";
import { useScratchConfig as scratchConfig } from "../testing/routes";
import type { Viewing } from "../visibility";
import { attentionLines } from "./attention";
import { ATTENTION_LISTED, type AttentionIntegrations } from "./attention-shape";

const entry = (type: ServiceId, data: unknown, error: string | null = null, over: Partial<MonitorEntry> = {}) =>
  ({ id: type, type, label: type, configured: true, enabled: true, urlSet: true, actionsAllowed: false, data, error, at: NOW, ...over }) as MonitorEntry;
const torrents = (errored: number) => ({
  ...(SNAPSHOTS.qbittorrent as object),
  counts: { total: 9, downloading: 0, seeding: 5, paused: 1, errored },
  errored: Array.from({ length: errored }, (_, i) => ({ hash: `h${i}`, name: L(`torrent-${i}`) })),
  stalled: [],
});
const told = (entries: MonitorEntry[], access: Access) => attentionLines(entries, { access, now: NOW, timeZone: "UTC" });
const only = (...can: Permission[]): Access => ({ who: "member", can: new Set(can) });

describe("attentionLines", () => {
  const everything = SERVICE_IDS.map((type) => entry(type, SNAPSHOTS[type]));
  const cut = entry("plex", null, "Couldn't connect");

  it("has a line for each, the worst of it in the deck's words and order, and how much more there is", () => {
    const entries = [entry("qbittorrent", torrents(2)), entry("truenas", SNAPSHOTS.truenas), cut, entry("adguard", { ...(SNAPSHOTS.adguard as object), protectionEnabled: false })];
    const { problems } = deckTrouble(entries, NOW);
    const { lines, beyond, of } = told(entries, asWho("admin"));
    const names = [...new Set(problems.map((p) => p.source))];
    expect(names).toHaveLength(4);
    expect(lines.map((l) => l.name)).toEqual(names);
    for (const l of lines) {
      const its = problems.filter((p) => p.source === l.name);
      expect([l.level, l.says]).toEqual([its[0].tone, its[0].message]);
      expect(l.more ?? 0).toBeGreaterThanOrEqual(its.length - 1);
    }
    expect([beyond, of]).toEqual([0, 4]);
  });

  // #1490: "nothing needs a look", with alerts that reach nobody.
  it("has an alert channel that isn't getting through, for an admin alone", () => {
    const channels = [
      { id: "phone", name: "Phone", missing: [], recent: [{ at: NOW - 3_600_000, what: "x", outcome: "failed" as const, detail: "HTTP 401" }] },
      { id: "mail", name: "Mail", missing: ["an SMTP host"], recent: [] },
      { id: "ok", name: "Fine", missing: [], recent: [] },
    ];
    const { lines, of } = attentionLines([], { access: asWho("admin"), now: NOW, channels });
    expect(lines.map((l) => [l.level, l.name, l.alerts, l.href])).toEqual([
      ["down", "Alerts to Phone aren't getting through", true, "/admin/alerts?edit=phone"],
      ["down", "Alerts to Mail can't be sent", true, "/admin/alerts?edit=mail"],
    ]);
    expect(lines[0].says).toContain("HTTP 401");
    expect(of).toBe(0);
    for (const who of ["member", "visitor"] as const) expect(attentionLines([], { access: asWho(who), now: NOW, channels }).lines).toEqual([]);
  });
  it("tells one that can't be reached from one that says what's wrong", () => {
    const { lines } = told([cut, entry("truenas", SNAPSHOTS.truenas)], asWho("admin"));
    expect(Object.fromEntries(lines.map((l) => [l.name, l.out ?? false]))).toEqual({ plex: true, truenas: false });
  });

  it("counts as the Integrations page's Problems does, however much is wrong with one", () => {
    const wrong = everything.filter((e) => integrationTrouble(e, NOW).length > 0);
    const { lines, beyond } = told(everything, asWho("admin"));
    expect(lines).toHaveLength(ATTENTION_LISTED);
    expect(lines.length + beyond).toBe(wrong.length);
    expect(new Set(lines.map((l) => l.name)).size).toBe(lines.length);
  });

  it("counts what's amber behind something red, which the deck leaves out", () => {
    const home = (over: object) => entry("homeassistant", { ...(SNAPSHOTS.homeassistant as object), repairs: [], repairCounts: { red: 0, amber: 0 }, notifications: [], notificationCount: 0, problems: [], ...over });
    const blinds = { id: "b", domain: "automation", integration: "Automation", severity: "error", title: "Automation Morning blinds failed to set up", at: null, breaksIn: null };
    const leak = { id: "w", title: "Water leak under the sink", at: null };
    const bare = integrationTrouble(home({}), NOW).length;
    const [line] = told([home({ repairs: [blinds], repairCounts: { red: 1, amber: 0 }, notifications: [leak], notificationCount: 4 })], asWho("admin")).lines;
    expect(line).toMatchObject({ level: "down", says: blinds.title, more: 4 + bare });
  });

  it("puts a repair Home Assistant has in red after what can't be reached, and a pool before both", () => {
    const blinds = { id: "b", domain: "automation", integration: "Automation", severity: "error", title: "Automation Morning blinds failed to set up", at: null, breaksIn: null };
    const home = entry("homeassistant", { ...(SNAPSHOTS.homeassistant as object), repairs: [blinds], repairCounts: { red: 1, amber: 0 }, problems: [] });
    const pool = entry("truenas", { ...(SNAPSHOTS.truenas as object), alerts: [{ level: "critical", message: "Pool tank is DEGRADED" }] });
    const { lines } = told([home, cut, pool], asWho("admin"));
    expect(lines.map((l) => [l.name, l.pressing])).toEqual([["truenas", true], ["plex", undefined], ["homeassistant", undefined]]);
    expect(lines[2].says).toBe(blinds.title);
  });

  it("puts one whose last reading is all there is after the red and before the amber", () => {
    const { lines } = told([entry("qbittorrent", torrents(1)), entry("jellyfin", { ...(SNAPSHOTS.jellyfin as object), streamCount: 0 }, "Timed out"), cut], asWho("admin"));
    expect(lines.map((l) => [l.level, l.name, l.says, l.more])).toEqual([
      ["down", "plex", "Can't reach it", undefined],
      ["stale", "jellyfin", "It took too long to answer", undefined],
      ["warn", "qbittorrent", `A torrent errored: ${L("torrent-0")}`, undefined],
    ]);
    // What was wrong as of that reading counts too: ahead of it when it's
    // broken, and behind it when it's only worth a look.
    const old = told([entry("qbittorrent", torrents(1), "Timed out"), entry("adguard", { ...(SNAPSHOTS.adguard as object), protectionEnabled: false }, "Timed out")], asWho("admin"));
    expect(old.lines.map((l) => [l.level, l.name, l.says, l.more])).toEqual([
      ["down", "adguard", expect.stringMatching(/protection/i), 1],
      ["stale", "qbittorrent", "It took too long to answer", 1],
    ]);
  });

  it("leads to where it's put right: its settings when it can't be read, else its page", () => {
    const where = (e: MonitorEntry) => told([e], asWho("admin")).lines[0].href;
    expect(where(cut)).toBe("/admin/integrations?edit=plex");
    expect(where(entry("deluge", null, "Couldn't connect"))).toBe("/admin/integrations?edit=deluge");
    expect(where(entry("jellyfin", SNAPSHOTS.jellyfin, "Timed out"))).toBe("/admin/integrations?edit=jellyfin");
    expect(where(entry("qbittorrent", torrents(1)))).toBe("/admin/integrations/qbittorrent");
    const lite = everything.find((e) => SERVICE_META[e.type].lite && integrationTrouble(e, NOW).length > 0)!;
    expect(where(lite)).toBe(`/admin/integrations/${lite.id}`);
  });

  it("marks a service's own alert, which goes ahead of an app that's down", () => {
    const pressing = (e: MonitorEntry) => told([e], asWho("admin")).lines[0].pressing;
    expect(pressing(entry("truenas", { ...(SNAPSHOTS.truenas as object), alerts: [{ level: "critical", message: "Pool tank is DEGRADED" }] }))).toBe(true);
    expect(pressing(cut)).toBeUndefined();
    expect(pressing(entry("truenas", { ...(SNAPSHOTS.truenas as object), alerts: [{ level: "warning", message: "An update is available" }], pools: [] }))).toBeUndefined();
  });

  it.each(["member", "visitor"] as const)("tells a %s nothing that came from a service, and links nowhere", (who) => {
    const broken = SERVICE_IDS.map((type) => entry(type, null, L("http://10.0.0.5 refused")));
    const stale = SERVICE_IDS.map((type) => entry(type, SNAPSHOTS[type], L("http://10.0.0.5 refused")));
    for (const entries of [...everything, ...broken, ...stale].map((e) => [e])) {
      const said = told(entries, asWho(who));
      expect(JSON.stringify(said)).not.toContain("LEAK");
      expect(said.lines.every((l) => l.href === undefined && l.says !== "")).toBe(true);
    }
    // The same entries tell an admin.
    expect(JSON.stringify(told(broken.slice(0, 5), asWho("admin")))).toContain("LEAK");
  });

  it("says what turned their tile red in its words", () => {
    const says = (e: MonitorEntry, access: Access) => told([e], access).lines.map((l) => `${l.level}: ${l.says}`);
    const full = { ...(SNAPSHOTS.truenas as object), alerts: [], pools: [{ name: L("pool"), status: "ONLINE", healthy: true, usedRatio: 0.93, free: 1e12 }] };
    for (const access of [asWho("member"), asWho("visitor")]) {
      expect(says(entry("truenas", full), access)).toEqual(["down: At 93% capacity"]);
      expect(says(entry("adguard", { ...(SNAPSHOTS.adguard as object), protectionEnabled: false }), access)).toEqual(["down: Protection off"]);
      expect(says(entry("gluetun", { ...(SNAPSHOTS.gluetun as object), tunnel: "stopped" }), access)).toEqual(["down: VPN is down"]);
      expect(says(entry("docker", SNAPSHOTS.docker), access)).toEqual(["down: A container is unhealthy"]);
      expect(says(entry("prometheus", SNAPSHOTS.prometheus), access)).toEqual(["down: 2 servers are down"]);
    }
    expect(says(entry("sonarr", SNAPSHOTS.sonarr), asWho("member"))).toEqual(["down: 1 error"]);
    expect(says(entry("sonarr", SNAPSHOTS.sonarr), asWho("visitor"))).toEqual(["down: Something needs fixing"]);
    // Why it can't be read is the admin's, and how it can't a member's.
    expect(says(entry("plex", null, "HTTP 404"), asWho("member"))).toEqual(["down: It answers, but not as it should"]);
    expect(says(entry("plex", null, "HTTP 404"), asWho("visitor"))).toEqual(["down: Not available right now"]);
  });

  it("tells of what's worth a look only those who have Health", () => {
    const amber = [entry("qbittorrent", torrents(2)), entry("sonarr", { ...(SNAPSHOTS.sonarr as object), health: [{ type: "warning", message: "No indexers available" }] })];
    expect(told(amber, asWho("member")).lines).toEqual([
      { level: "warn", name: "qbittorrent", says: "2 errored torrents" },
      { level: "warn", name: "sonarr", says: "1 warning" },
    ]);
    expect(told(amber, only("counts", "playing"))).toEqual({ lines: [], beyond: 0, of: 2 });
    expect(told(amber, asWho("visitor"))).toEqual({ lines: [], beyond: 0, of: 2 });
  });

  it("says of one they know by an app's dot alone what that dot does", () => {
    const says = (e: MonitorEntry, access: Access) => attentionLines([e], { access, now: NOW, byApp: new Set([e.id]) }).lines.map((l) => `${l.level}: ${l.says}`);
    // As its card, which counts it since #1486, and never what it is.
    expect(says(entry("sonarr", SNAPSHOTS.sonarr), asWho("member"))).toEqual(["down: 1 error"]);
    expect(says(entry("sonarr", SNAPSHOTS.sonarr), asWho("visitor"))).toEqual(["down: Something needs fixing"]);
    for (const who of ["member", "visitor"] as const) expect(says(entry("docker", SNAPSHOTS.docker), asWho(who))).toEqual(["down: 1 unhealthy"]);
    // One only its tile tells of, not the card: how full a pool is.
    const full = { ...(SNAPSHOTS.truenas as object), alerts: [], pools: [{ name: L("pool"), status: "ONLINE", healthy: true, usedRatio: 0.93, free: 1e12 }] };
    expect(says(entry("truenas", full), asWho("member"))).toEqual(["down: Something needs fixing"]);
    expect(says(entry("qbittorrent", torrents(2)), asWho("member"))).toEqual(["warn: 2 errored torrents"]);
    expect(says(entry("sonarr", { ...(SNAPSHOTS.sonarr as object), health: [{ type: "warning", message: "No indexers available" }] }), asWho("member"))).toEqual(["warn: 1 warning"]);
    expect(says(entry("qbittorrent", torrents(2)), asWho("visitor"))).toEqual([]);
    expect(says(entry("plex", null, "HTTP 404"), asWho("visitor"))).toEqual(["down: Not available right now"]);
  });

  it("leaves out one that's turned off or not set up", () => {
    const off = entry("plex", null, null, { configured: false, enabled: false });
    const unset = entry("sonarr", null, null, { configured: false, urlSet: false });
    expect(told([off, unset], asWho("admin"))).toEqual({ lines: [], beyond: 0, of: 0 });
  });
});

// A board's data, as the page is sent it.
describe("a Needs a look card on a board", () => {
  const integration = (id: string, type: ServiceId, name: string) => integrationSchema.parse({ id, type, name, url: `http://${id}.lan`, apiKey: "k" });
  const integrations = [
    integration("sonarr", "sonarr", "Shows"),
    integration("qb", "qbittorrent", "Torrents"),
    integration("nas", "truenas", "Vault"),
    integration("dns", "adguard", "Resolver"),
    integration("lab-plex", "plex", "Lab films"),
  ];
  const tile = (id: string, of: string, visibility: "admin" | "members" | "public"): WidgetInstance => ({ ...newInstance("integration", id), integration: of, visibility });
  const card = (visibility: "admin" | "members" | "public") => ({ ...newInstance("attention", "look"), visibility });
  const app = appItemSchema.parse({ id: "wiki", name: "Wiki", url: "https://wiki.example", monitor: true });
  const sam: Viewing = { account: { id: "sam", groups: [] }, isAdmin: false };

  let config: typeof import("@/lib/config");
  let loadHomeData: typeof import("./load").loadHomeData;
  beforeEach(async () => {
    vi.resetModules();
    await scratchConfig();
    config = await import("@/lib/config");
    ({ loadHomeData } = await import("./load"));
    // Each is out of reach, so each has a line for whoever may know of it.
    getMonitorSnapshot.mockImplementation(async (list: Integration[], _actions: boolean, all: Integration[] = list) =>
      list.map((i) => entry(i.type, null, L("connection refused"), { id: i.id, label: integrationLabels(all)[i.id] }))
    );
  });
  afterEach(() => vi.clearAllMocks());

  async function board(visibility: "admin" | "members" | "public", viewer: Viewing | null, access: Access = asWho(!viewer ? "visitor" : viewer.isAdmin ? "admin" : "member"), over: { apps?: (typeof app)[] } = {}) {
    const widgets = [
      card(visibility),
      tile("t-sonarr", "sonarr", "public"),
      tile("t-qb", "qb", "members"),
      tile("t-nas", "nas", "admin"),
      tile("t-plex", "lab-plex", "members"),
      // For everyone, and hidden on the only board it's placed on.
      tile("t-dns", "dns", "public"),
    ];
    const boards: Board[] = boardsSchema.parse([
      { id: "home", layout: { sections: ["look", "t-sonarr", "t-qb", "t-nas"].map((widget) => ({ widget })).concat([{ widget: "t-dns", hidden: true } as { widget: string }]) } },
      { id: "lab", visibility: "private", audience: { users: ["alex"] }, layout: { sections: [{ widget: "t-plex" }] } },
    ]);
    await config.replaceIntegrations(integrations);
    await config.replaceWidgets(widgets);
    await config.replaceBoards(boards);
    const { settings } = await config.readConfigInternal();
    const data = await loadHomeData({
      settings: { ...settings, statusChecks: true, weather: { ...settings.weather, enabled: false } },
      // As BoardPage has them: what's on this board, no more.
      instances: [card(visibility)],
      apps: over.apps ?? [app],
      bookmarks: [],
      groups: [],
      widgets: [{ id: "look", type: "attention", span: 8, hidden: false }],
      isAdmin: access.who === "admin",
      access,
      viewer,
      now: new Date(NOW),
    });
    const node = data.nodes.look;
    const props = isValidElement(node) ? (node as ReactElement<{ integrations: AttentionIntegrations }>).props : null;
    return { data, sent: JSON.stringify({ ...data, nodes: Object.values(data.nodes).map((n) => isValidElement(n) && (n as ReactElement).props) }), names: props?.integrations?.lines.map((l) => l.name), integrations: props?.integrations };
  }
  const NAMES = integrations.map((i) => i.name!);

  it("is about every integration for the admin", async () => {
    const { names } = await board("admin", { account: { id: "admin", groups: [] }, isAdmin: true });
    expect(names).toEqual(NAMES);
  });

  it("is about those with a tile for them on a board they can open, for anyone else", async () => {
    const member = await board("public", sam);
    expect(member.names).toEqual(["Shows", "Torrents"]);
    expect(member.integrations).toMatchObject({ beyond: 0, of: 2 });
    const visitor = await board("public", null);
    expect(visitor.names).toEqual(["Shows"]);
    expect(visitor.integrations).toMatchObject({ beyond: 0, of: 1 });
    // Not a word of the others, nor an address, in anything the page is sent,
    // and none of them asked for.
    for (const [seen, theirs] of [[member, ["Shows", "Torrents"]], [visitor, ["Shows"]]] as const) {
      for (const name of NAMES.filter((n) => !(theirs as readonly string[]).includes(n))) expect(seen.sent).not.toContain(name);
      expect(seen.sent).not.toMatch(/LEAK|\.lan|admin\/integrations/);
    }
    expect(new Set(getMonitorSnapshot.mock.calls.flatMap(([list]) => list.map((i: Integration) => i.id)))).toEqual(new Set(["sonarr", "qb"]));
    // Someone the lab is shared with sees its tile, so its line too.
    expect((await board("public", { account: { id: "alex", groups: [] }, isAdmin: false })).names).toEqual(["Shows", "Torrents", "Lab films"]);
  });

  // Two dots were amber on a member's board, and the card said nothing of them.
  it("is about those whose figures an app of theirs has too, and no other app's", async () => {
    const films = appItemSchema.parse({ id: "films", name: "Films", url: "https://films.example", monitor: false, integration: "lab-plex", figuresFor: "members" });
    const nas = appItemSchema.parse({ id: "nas", name: "Files", url: "https://nas.example", monitor: false, integration: "nas" });
    await config.replaceIntegrations(integrations);
    for (const a of [app, films, nas]) await config.restoreApp(a, 9);
    const apps = [app, films, nas];
    // Vault's figures are an admin's, as they start.
    expect((await board("public", sam, undefined, { apps })).names).toEqual(["Shows", "Torrents", "Lab films"]);
    expect((await board("public", null, undefined, { apps })).names).toEqual(["Shows"]);
    // One they can't see says nothing, nor do figures they may not have.
    expect((await board("public", sam, undefined, { apps: [app, nas] })).names).toEqual(["Shows", "Torrents"]);
    expect((await board("public", sam, only("health"), { apps })).names).toEqual([]);
  });

  it("tells those without Counts and states of no integration", async () => {
    const { integrations: told, sent } = await board("members", sam, only("health"));
    expect(told).toEqual({ lines: [], beyond: 0, of: 0, waiting: false });
    for (const name of NAMES) expect(sent).not.toContain(name);
    expect(getMonitorSnapshot).not.toHaveBeenCalled();
  });

  it("isn't there for who it isn't for, nor with nothing to watch", async () => {
    for (const [visibility, viewer] of [["admin", sam], ["admin", null], ["members", null]] as const) {
      const { data } = await board(visibility, viewer);
      expect(data.nodes, `${visibility}`).toEqual({});
      expect(getMonitorSnapshot).not.toHaveBeenCalled();
    }
    expect((await board("members", sam, only("health"), { apps: [] })).data.nodes).toEqual({});
  });

  it("is only an admin's until it's set to more", () => {
    expect(newInstance("attention", "look")).toEqual({ id: "look", type: "attention", title: "", visibility: "admin" });
  });

  it("doesn't wait for a slow one, and says it's still checking", async () => {
    getMonitorSnapshot.mockImplementation((list: Integration[]) => (list[0].id === "qb" ? new Promise(() => {}) : Promise.resolve(list.map((i) => entry(i.type, null, "Couldn't connect", { id: i.id, label: i.name! })))));
    const { data } = await board("members", sam);
    const node = data.nodes.look as ReactElement<{ fallback: ReactElement<{ integrations: AttentionIntegrations }> }>;
    expect(node.props.fallback.props.integrations).toMatchObject({ waiting: true, of: 1 });
    expect(node.props.fallback.props.integrations.lines.map((l) => l.name)).toEqual(["Shows"]);
  });
});
