import { afterEach, describe, expect, it, vi } from "vitest";

// The board said an app needed a look and the Status page that it was fine.
const { getMonitorSnapshot, getFigureApps } = vi.hoisted(() => ({ getMonitorSnapshot: vi.fn(), getFigureApps: vi.fn() }));
vi.mock("../monitor", () => ({ getMonitorSnapshot }));
vi.mock("../config", () => ({ getFigureApps }));

import { appItemSchema, integrationSchema, settingsSchema, type AppItem, type Integration } from "../schema";
import { asWho } from "../testing/access";
import { L, NOW, SNAPSHOTS } from "../testing/leak-snapshots";
import { loadInside } from "./app-inside";

const app = (over: Partial<AppItem> = {}) => appItemSchema.parse({ id: "sonarr", name: "Sonarr", url: "https://sonarr.lan", integration: "s", figuresFor: "public", ...over });
const settings = settingsSchema.parse({ statusChecks: true });
const read = (who: "admin" | "member" | "visitor", ids = ["sonarr"]) => loadInside(ids, { access: asWho(who), config: { settings } });
const home = (apps: AppItem[], over: object = {}) => {
  getFigureApps.mockResolvedValue({ apps, integrations: [integrationSchema.parse({ id: "s", type: "sonarr", url: "http://s", apiKey: "k" })] });
  getMonitorSnapshot.mockImplementation(async (list: Integration[]) =>
    list.map((i) => ({ id: i.id, type: i.type, label: "x", configured: true, enabled: true, urlSet: true, actionsAllowed: false, data: SNAPSHOTS[i.type], error: null, at: NOW, ...over }))
  );
};

afterEach(() => vi.clearAllMocks());

describe("what the Status page says is wrong inside an app", () => {
  it("is what its card tells the same person", async () => {
    home([app()]);
    expect(await read("admin")).toEqual({ inside: { sonarr: "1 error" }, live: true });
    expect(await read("member")).toEqual({ inside: { sonarr: "1 error" }, live: true });
    const visitor = await read("visitor");
    expect(visitor).toEqual({ inside: { sonarr: "Needs an admin" }, live: true });
    expect(JSON.stringify(visitor)).not.toContain(L("health"));
  });

  it("is nothing, and asks no service, where its figures aren't theirs", async () => {
    home([app({ figuresFor: "members" })]);
    expect(await read("visitor")).toEqual({ inside: {}, live: false });
    expect(getMonitorSnapshot).not.toHaveBeenCalled();
  });

  it("is only of the apps on the page", async () => {
    home([app()]);
    expect(await read("admin", ["nas"])).toEqual({ inside: {}, live: false });
    expect(getMonitorSnapshot).not.toHaveBeenCalled();
  });

  // The integration's trouble, which an admin's summary has (#916).
  it("isn't that its integration can't be read", async () => {
    home([app()], { data: null, error: "connect ECONNREFUSED" });
    for (const who of ["admin", "member", "visitor"] as const) expect(await read(who)).toEqual({ inside: {}, live: true });
  });

  it("doesn't hold the page up for a service that's slow", async () => {
    home([app()]);
    getMonitorSnapshot.mockImplementation(() => new Promise(() => {}));
    expect(await read("admin")).toEqual({ inside: {}, live: true });
  });
});
