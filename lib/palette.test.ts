import { describe, it, expect, vi, beforeEach } from "vitest";
import { integrationSchema } from "./schema";

// The command palette's actions (#546), from what the integrations hold.
vi.mock("./services/seerr", async (original) => ({
  ...(await original<typeof import("./services/seerr")>()),
  searchSeerr: vi.fn(async () => [{ mediaType: "movie", mediaId: 693134, title: "Dune: Part Two", year: "2024" }]),
  getSeerrDetail: vi.fn(async () => ({
    waiting: [
      { id: 7, title: "Dune", requester: "Sam", type: "movie", status: "pending", at: null },
      { id: 8, title: "Old one", requester: "Kim", type: "tv", status: "approved", at: null },
    ],
  })),
}));
vi.mock("./services/qbittorrent", async (original) => ({
  ...(await original<typeof import("./services/qbittorrent")>()),
  getQbittorrentDetail: vi.fn(async () => ({
    torrents: [
      { hash: "a".repeat(40), name: "ubuntu.iso", state: "downloading" },
      { hash: "b".repeat(40), name: "debian.iso", state: "paused" },
    ],
  })),
}));
vi.mock("./services/portainer", async (original) => ({
  ...(await original<typeof import("./services/portainer")>()),
  getPortainerSnapshot: vi.fn(async () => ({ endpoints: [{ id: 1, name: "local", hasSnapshot: true }] })),
  listContainers: vi.fn(async () => [
    { id: "c".repeat(12), name: "plex", state: "running", status: "Up 2 hours" },
    { id: "d".repeat(12), name: "backup", state: "exited", status: "Exited (0) 3 hours ago" },
    { id: "e".repeat(12), name: "odd", state: "paused", status: "Paused" },
  ]),
}));

vi.mock("./services/unraid", async (original) => ({
  ...(await original<typeof import("./services/unraid")>()),
  listUnraidContainers: vi.fn(async () => [
    { id: `${"f".repeat(64)}:${"a".repeat(64)}`, name: "nextcloud", state: "running", status: "Up 3 days" },
    { id: `${"f".repeat(64)}:${"b".repeat(64)}`, name: "duplicati", state: "exited", status: "Exited (0) 6 hours ago" },
  ]),
}));

const { paletteActions, requestActions } = await import("./palette");

const integrations = (allowActions: boolean) => [
  integrationSchema.parse({ id: "seerr", type: "seerr", url: "http://seerr.local", apiKey: "k", allowActions }),
  integrationSchema.parse({ id: "qb", type: "qbittorrent", url: "http://qb.local", username: "u", password: "p", allowActions }),
  integrationSchema.parse({ id: "portainer", type: "portainer", url: "http://portainer.local", apiKey: "k", allowActions }),
  integrationSchema.parse({ id: "sonarr", type: "sonarr", url: "http://sonarr.local", apiKey: "k", allowActions }),
];
const BUTTONS = [
  { id: "goodnight", name: "Goodnight", method: "POST" as const, url: "https://ha.lan/api/webhook/abc", body: "", confirm: false },
  { id: "reboot", name: "Reboot the NAS", method: "POST" as const, url: "https://nas.lan/reboot", body: "{}", confirm: true },
  { id: "blank", name: "", method: "GET" as const, url: "https://x.lan", body: "", confirm: false },
];
const APPS = [
  { id: "nas", name: "NAS", mac: "aa:bb:cc:dd:ee:ff" },
  { id: "plex", name: "Plex", mac: "" },
];
const config = (allowActions: boolean, totp: boolean, buttons = [] as typeof BUTTONS, apps = [] as typeof APPS) => ({
  integrations: integrations(allowActions),
  actionsAllowed: totp,
  settings: { webhooks: { buttons } },
  apps,
});

beforeEach(() => vi.clearAllMocks());

describe("paletteActions", () => {
  it("offers what each integration with actions on can do now, destructive ones marked", async () => {
    const actions = await paletteActions(config(true, true));
    expect(actions.map((a) => [a.label, a.destructive])).toEqual([
      ["Approve “Dune”", false],
      ["Decline “Dune”", true],
      ["Pause ubuntu.iso", false],
      ["Delete ubuntu.iso", true],
      ["Resume debian.iso", false],
      ["Delete debian.iso", true],
      ["Restart plex", true],
      ["Stop plex", true],
      ["Start backup", false],
    ]);
    expect(actions.find((a) => a.label === "Restart plex")).toMatchObject({
      meta: "Portainer · Up 2 hours",
      request: { integration: "portainer", service: "portainer", action: "restart", endpoint: 1, container: "c".repeat(12) },
    });
    expect(actions.find((a) => a.label === "Approve “Dune”")?.request).toEqual({ integration: "seerr", service: "seerr", action: "approve", id: 7 });
    expect(actions.find((a) => a.label === "Delete ubuntu.iso")?.meta).toBe("qBittorrent · keeps its files");
  });

  it("tells a film's 4K request from its other one", async () => {
    const { getSeerrDetail } = await import("./services/seerr");
    const one = { id: 7, title: "Dune", requester: "Sam", type: "movie", status: "pending", at: null };
    vi.mocked(getSeerrDetail).mockResolvedValueOnce({ waiting: [one, { ...one, id: 9, is4k: true }] } as unknown as Awaited<ReturnType<typeof getSeerrDetail>>);
    expect((await paletteActions(config(true, true))).slice(0, 4).map((a) => a.label)).toEqual(["Approve “Dune”", "Decline “Dune”", "Approve “Dune” in 4K", "Decline “Dune” in 4K"]);
  });

  it("offers nothing without the opt-in, or without the site's two-factor", async () => {
    expect(await paletteActions(config(false, true))).toEqual([]);
    expect(await paletteActions(config(true, false))).toEqual([]);
  });

  it("offers each named button with an address, by its name, sent to the buttons' route (#546)", async () => {
    const actions = await paletteActions(config(false, true, BUTTONS));
    expect(actions.map((a) => [a.label, a.meta, a.destructive, a.endpoint, a.request])).toEqual([
      ["Run Goodnight", "Button · POST", false, "/api/monitor/button", { id: "goodnight" }],
      ["Run Reboot the NAS", "Button · POST", true, "/api/monitor/button", { id: "reboot" }],
    ]);
    expect(await paletteActions(config(false, false, BUTTONS))).toEqual([]);
  });

  it("offers a Wake for each app with a MAC address (#546)", async () => {
    const actions = await paletteActions(config(false, true, [], APPS));
    expect(actions).toEqual([
      expect.objectContaining({ label: "Wake NAS", meta: "Wake-on-LAN · aa:bb:cc:dd:ee:ff", destructive: false, endpoint: "/api/monitor/wake", request: { app: "nas" } }),
    ]);
  });

  it("leaves out an integration it can't reach, keeping the rest", async () => {
    const { getSeerrDetail } = await import("./services/seerr");
    vi.mocked(getSeerrDetail).mockRejectedValueOnce(new Error("offline"));
    const labels = (await paletteActions(config(true, true))).map((a) => a.label);
    expect(labels).not.toContain("Approve “Dune”");
    expect(labels).toContain("Restart plex");
  });
});

// #1133: Unraid's containers, as a Docker host's.
describe("paletteActions, Unraid", () => {
  it("offers to start, stop and restart its containers", async () => {
    const tower = integrationSchema.parse({ id: "tower", type: "unraid", url: "http://tower.lan", apiKey: "k", allowActions: true });
    const actions = await paletteActions({ integrations: [tower], actionsAllowed: true, settings: { webhooks: { buttons: [] } }, apps: [] });
    expect(actions.map((a) => [a.label, a.meta, a.destructive])).toEqual([
      ["Restart nextcloud", "Unraid · Up 3 days", true],
      ["Stop nextcloud", "Unraid · Up 3 days", true],
      ["Start duplicati", "Unraid · Exited (0) 6 hours ago", false],
    ]);
    expect(actions[0].request).toEqual({ integration: "tower", service: "unraid", action: "restart", container: `${"f".repeat(64)}:${"a".repeat(64)}` });
  });
});

describe("requestActions (#546)", () => {
  it("lists what Seerr finds as requests, found by the search as typed", async () => {
    const [found] = await requestActions(config(true, true), "dune part");
    expect(found).toMatchObject({
      label: "Request “Dune: Part Two” (2024)",
      meta: "Seerr · movie",
      destructive: false,
      endpoint: "/api/monitor/action",
      request: { integration: "seerr", service: "seerr", action: "request", mediaType: "movie", mediaId: 693134 },
    });
    expect(found.words).toContain("request dune part");
  });

  it("asks nothing without a Seerr with actions on, two-factor, or two letters", async () => {
    expect(await requestActions(config(false, true), "dune")).toEqual([]);
    expect(await requestActions(config(true, false), "dune")).toEqual([]);
    expect(await requestActions(config(true, true), "d")).toEqual([]);
  });
});
