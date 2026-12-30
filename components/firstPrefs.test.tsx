import { describe, it, expect, vi, beforeEach } from "vitest";
import { act } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { hydrateRoot } from "react-dom/client";
import { PrefsProvider, useFavorites, useLocalePrefs, useMyDashboard, type DefaultTheme } from "./PrefsProvider";
import { DASHBOARD_KEY, FAVORITES_KEY, PREFS_KEY, firstPrefsOf } from "@/lib/prefs";

// A signed-in page has the server draw it again for a board changed on
// another device (#1110), through the router.
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  useRouter: () => ({ push: () => {}, refresh: () => {}, replace: () => {} }),
}));

// #1030: right after signing in, the home page was drawn with the site's
// units and no favorites, then jumped to the account's. The server has the
// account's copy, so the page is drawn with it, and the first render in
// the browser matches.
const DEFAULT_THEME: DefaultTheme = { mode: "dark", design: "glass", scene: "aurora", font: "jakarta", accentFrom: "#a5f3fc", accentTo: "#4ade80" };
const ACCOUNT = {
  [PREFS_KEY]: JSON.stringify({ units: "metric", timezone: "Europe/Berlin", location: { latitude: 52.5, longitude: 13.4, label: "Berlin" } }),
  [FAVORITES_KEY]: '["plex","nas"]',
  [DASHBOARD_KEY]: '{"hiddenApps":["mealie"],"hiddenGroups":[]}',
};

const seen: string[] = [];
function Probe() {
  const { units, timezone, location } = useLocalePrefs();
  const { favorites } = useFavorites();
  const { hiddenApps } = useMyDashboard();
  const line = `${units} ${timezone} ${location.isDefault ? "site" : location.label} [${favorites.join(",")}] hidden:${[...hiddenApps].join(",")}`;
  seen.push(line);
  return <p>{line}</p>;
}
const tree = (first: ReturnType<typeof firstPrefsOf> | null) => (
  <PrefsProvider
    defaults={{ timezone: "America/Chicago", latitude: 41.9, longitude: -87.6, units: "imperial" }}
    weatherEnabled={false}
    ipLocation={false}
    defaultTheme={DEFAULT_THEME}
    account={{ id: "sam", name: "Sam" }}
    first={first}
  >
    <Probe />
  </PrefsProvider>
);

beforeEach(() => {
  localStorage.clear();
  seen.length = 0;
  window.matchMedia = () => ({ matches: true, addEventListener() {}, removeEventListener() {} }) as unknown as MediaQueryList;
});

describe("a signed-in account's own choices from the first paint (#1030)", () => {
  it("takes its time zone, units and dashboard from the account's copy, not its place", () => {
    expect(firstPrefsOf(ACCOUNT)).toEqual({
      prefs: { units: "metric", timezone: "Europe/Berlin" },
      favorites: ["plex", "nas"],
      dashboard: { hiddenApps: ["mealie"], hiddenGroups: [] },
      look: {},
    });
    expect(firstPrefsOf({ [FAVORITES_KEY]: "not json" })).toEqual({ prefs: {}, favorites: [], dashboard: { hiddenApps: [], hiddenGroups: [] }, look: {} });
  });

  // #1108: the mode read "System", then "Dark"; and a browser keeping its own
  // settings was drawn with the account's units first.
  it("takes the mode, motion and text size, and a browser's own zone, clock and units where it keeps them", () => {
    const account = { ...ACCOUNT, "ctrlcenter:theme": "dark", "ctrlcenter:motion": "reduce", "ctrlcenter:text-size": "large" };
    expect(firstPrefsOf(account).look).toEqual({ mode: "dark", reduceMotion: true, textSize: "large" });
    expect(firstPrefsOf({ "ctrlcenter:theme": "neon", "ctrlcenter:motion": "full", "ctrlcenter:text-size": "vast" }).look).toEqual({});
    const own = firstPrefsOf(account, { units: "imperial", timezone: "Asia/Tokyo" });
    expect(own.prefs).toEqual({ units: "imperial", timezone: "Asia/Tokyo" });
    // Its look is its own, which the server can't know; its dashboard is the
    // account's.
    expect(own.look).toEqual({});
    expect(own.favorites).toEqual(["plex", "nas"]);
  });

  // #1362: from its cookie, as the look and the pins there can't be.
  it("takes a zone, clock and units on their way to the account over the ones it has, and nothing else", () => {
    const first = firstPrefsOf({ ...ACCOUNT, "ctrlcenter:theme": "dark" }, null, { units: "imperial" });
    expect(first).toMatchObject({ prefs: { units: "imperial" }, favorites: ["plex", "nas"], look: { mode: "dark" } });
    expect(first.prefs).toEqual({ units: "imperial" });
  });

  it("shows what was held back for this browser's pins once they're on the page", async () => {
    localStorage.setItem(FAVORITES_KEY, '["plex"]');
    document.documentElement.setAttribute("data-catching-up", "board");
    const container = document.createElement("div");
    container.innerHTML = renderToString(tree(null));
    document.body.appendChild(container);
    const root = await act(async () => hydrateRoot(container, tree(null)));
    expect(container.textContent).toContain("[plex]");
    expect(document.documentElement.hasAttribute("data-catching-up")).toBe(false);
    act(() => root.unmount());
    container.remove();
  });

  it("draws the page with them, and the browser's first render matches, then never shows the site's", async () => {
    const markup = renderToString(tree(firstPrefsOf(ACCOUNT)));
    expect(markup).toContain("metric Europe/Berlin site [plex,nas] hidden:mealie");
    // The browser holds the account's copy, as the page-load script left it.
    for (const [k, v] of Object.entries(ACCOUNT)) localStorage.setItem(k, v);
    const container = document.createElement("div");
    container.innerHTML = markup;
    document.body.appendChild(container);
    const errors: unknown[] = [];
    seen.length = 0;
    const root = await act(async () => hydrateRoot(container, tree(firstPrefsOf(ACCOUNT)), { onRecoverableError: (e) => errors.push(e) }));
    expect(errors).toEqual([]);
    expect(seen.every((l) => l.startsWith("metric Europe/Berlin"))).toBe(true);
    expect(seen.some((l) => l.includes("[]"))).toBe(false);
    expect(container.textContent).toBe("metric Europe/Berlin Berlin [plex,nas] hidden:mealie");
    act(() => root.unmount());
    container.remove();
  });

  it("is the site's for a page drawn without them", () => {
    expect(renderToString(tree(null))).toContain("imperial America/Chicago site [] hidden:");
  });
});
