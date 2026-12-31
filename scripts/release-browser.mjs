// What a browser keeps of a release (#1460), for release-home.mjs: its own
// choices as that release's pages write them, put in a browser that then opens
// the release's pages, which take them, paint themselves by them and add what
// they keep of their own accord.
//
// A release that keeps something new in a browser adds it to CHOSEN, under
// its own number. Everything in it is made up.
import { chromium } from "playwright-core";
import { upTo } from "./release-shapes.mjs";

const pair = (dark, light) => JSON.stringify({ dark, light });
const DARK = { background: "#16121f", foreground: "#efeaf7", accentFrom: "#c084fc", accentTo: "#f472b6" };
const LIGHT = { background: "#f7f3ff", foreground: "#241a33", accentFrom: "#7c3aed", accentTo: "#db2777" };
const TUNE = { radius: 140, border: 60, blur: 80, shadow: 50, fill: 110, glow: 20 };
const STATUS = { up: "#34d399", down: "#fb7185", warning: "#fbbf24", info: "#60a5fa" };
const TYPE = { textSize: "large", headingWeight: "bold", headingSpacing: "wide", headingCase: "smallcaps", numberFont: "jetbrains" };
const ICONS = { color: "accent", shape: "circle", size: "large" };

// Each key and its value, by the release that first kept it so.
const CHOSEN = ({ wallpaper, apps, groups }) => {
  const paper = { src: wallpaper, blur: 6, dim: 35, fit: "cover" };
  const own = { id: "dusk", name: "Dusk", ...{ dark: DARK, light: LIGHT }, design: "clay", scene: "petals", font: "lora", designLight: "outline", sceneLight: "waves", fontLight: "nunito", tune: TUNE, sceneFx: { intensity: 70, motion: "calm" }, headingFont: "grotesk", density: "compact", status: STATUS, wallpaper: paper };
  return {
    "3.4": {
      "ctrlcenter:prefs": JSON.stringify({ timezone: "Europe/Madrid", units: "metric", greetingName: "Casey", location: { latitude: 40.4, longitude: -3.7, label: "Madrid", source: "manual" } }),
      "ctrlcenter:favorites": JSON.stringify([apps[2], apps[0], "gone-since", apps[4]]),
      "ctrlcenter:theme": "system",
      "ctrlcenter:activeTheme": JSON.stringify({ dark: DARK, light: LIGHT }),
      "ctrlcenter:themes": JSON.stringify([own]),
      "ctrlcenter:accent": JSON.stringify({ dark: { from: "#22d3ee", to: "#a3e635" }, light: null }),
      "ctrlcenter:design": pair("clay", "outline"),
      "ctrlcenter:scene": pair("petals", "waves"),
      "ctrlcenter:tune": pair(TUNE, "none"),
      "ctrlcenter:scene-fx": pair({ intensity: 70, motion: "calm" }, "none"),
      "ctrlcenter:motion": "reduce",
      "ctrlcenter:heading": pair("grotesk", "body"),
      "ctrlcenter:status": pair(STATUS, "none"),
      "ctrlcenter:wallpaper": pair(paper, { src: "" }),
      "ctrlcenter:density": pair("spacious", "compact"),
      "ctrlcenter:schedule": "off",
      "ctrlcenter:font": pair("lora", "nunito"),
      "ctrlcenter:announcement": "Movie night on **Friday**",
      "ctrlcenter:signin-name": "sam",
    },
    "3.6": { "ctrlcenter:dashboard": JSON.stringify({ hiddenApps: [apps[3]], hiddenGroups: [groups[1]], start: "lab", mine: ["news", "weather", "family"] }) },
    "3.8": { "ctrlcenter:calendar": JSON.stringify({ view: "month", hidden: ["family"] }) },
    "3.9": {
      "ctrlcenter:prefs": JSON.stringify({ timezone: "Europe/Madrid", timeFormat: "24h", units: "metric", greetingName: "Casey", location: { latitude: 40.4, longitude: -3.7, label: "Madrid", source: "manual" } }),
      "ctrlcenter:activeTheme": JSON.stringify({ dark: DARK, light: LIGHT, names: { dark: "Dusk", light: "Dusk" }, from: { dark: "saved:dusk", light: "saved:dusk" } }),
      "ctrlcenter:themes": JSON.stringify([{ ...own, typography: TYPE, icons: ICONS }]),
      "ctrlcenter:text-size": "large",
      "ctrlcenter:typography": pair(TYPE, "none"),
      "ctrlcenter:icons": pair(ICONS, "none"),
      "ctrlcenter:sections": JSON.stringify({ "everything/ahead": true, "everything/media": false }),
      "ctrlcenter:reading:read": JSON.stringify(["https://news.example.com/1", "https://news.example.com/2"]),
      "ctrlcenter:reading:feeds": JSON.stringify(["news"]),
      "ctrlcenter:theme-own-colors": JSON.stringify({ ember: { dark: DARK, light: LIGHT } }),
    },
    "3.10": { "ctrlcenter:torrent-sort": "name" },
  };
};
const chosen = (release, home) => Object.assign({}, ...Object.entries(CHOSEN(home)).filter(([since]) => upTo(since, release) <= 0).map(([, kept]) => kept));

// What the page is painted with, and what it opens on.
const look = (page) =>
  page.evaluate(() => {
    const el = document.documentElement;
    const vars = Object.fromEntries([...el.style].filter((k) => k.startsWith("--")).map((k) => [k, el.style.getPropertyValue(k)]));
    return {
      classes: [...el.classList].filter((c) => /^(design|scene|font|heading|density|theme|motion|text)-/.test(c)).sort(),
      attrs: Object.fromEntries([...el.attributes].filter((a) => a.name.startsWith("data-")).map((a) => [a.name, a.value])),
      vars,
    };
  });

export async function browsersOf({ base, release, sam, admin, ...home }) {
  if (upTo("3.4", release) > 0) return undefined;
  const kept = chosen(release, home);
  const browser = await chromium.launch();
  const paths = ["/", "/b/everything", "/status", ...(upTo("3.8", release) <= 0 ? ["/calendar"] : []), ...(upTo("3.9", release) <= 0 ? ["/reading"] : [])];
  const open = async (storage, { cookies, scheme = "dark" } = {}) => {
    const context = await browser.newContext({ baseURL: base, colorScheme: scheme, timezoneId: "Europe/Madrid", locale: "en-US", userAgent: "Mozilla/5.0 (Tablet; made up for the upgrade tests)", viewport: { width: 1280, height: 900 }, extraHTTPHeaders: { "X-Forwarded-For": "192.0.2.10" } });
    // Nothing outside is asked for a fixture's sake.
    await context.route((url) => url.hostname !== "127.0.0.1", (route) => route.abort());
    if (cookies) await context.addCookies(Object.entries(cookies).map(([name, value]) => ({ name, value, url: base })));
    const page = await context.newPage();
    if (storage) {
      await page.goto("/api/health");
      await page.evaluate((all) => Object.entries(all).forEach(([k, v]) => localStorage.setItem(k, v)), storage);
    }
    return { context, page };
  };
  const read = async ({ context, page }) => {
    const painted = {};
    // Once to see its wallpaper, whose tones are kept from then on.
    for (const scheme of ["dark", "light"]) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.goto("/", { waitUntil: "load" });
      await page.waitForTimeout(1000);
      await page.reload({ waitUntil: "load" });
      painted[scheme] = await look(page);
    }
    await page.waitForTimeout(700);
    // The board it opens, by its cards' headings, and the favorites on it.
    const opens = await page.evaluate(() => {
      const headings = [...document.querySelectorAll("main h1, main h2, main h3")];
      const favorites = headings.find((h) => /^favorites$/i.test(h.textContent.trim()))?.closest("section");
      return {
        headings: [...new Set(headings.map((h) => h.textContent.trim()))],
        favorites: [...new Set([...(favorites?.querySelectorAll("a[href]") ?? [])].map((a) => new URL(a.href).search.slice(1)).filter(Boolean))],
      };
    });
    for (const path of paths) {
      await page.goto(path, { waitUntil: "load" });
      await page.waitForTimeout(700);
    }
    const storage = await page.evaluate(() => Object.fromEntries(Object.entries(localStorage).sort()));
    const cookies = (await context.cookies()).filter((c) => !/session/.test(c.name)).map((c) => [c.name, c.value]);
    await context.close();
    return { painted, opens, storage, cookies: Object.fromEntries(cookies) };
  };
  const out = {};
  const put = (settings) => admin.must("PUT", "/api/settings", settings);
  try {
    // A visitor who made the look their own, where the site lets them.
    await put({ visitorTheming: "all" });
    out.visitor = { policy: "all", ...(await read(await open(kept))) };
    // Sam, whose account keeps the same choices, in a browser that had none.
    if (upTo("3.6", release) <= 0) {
      const account = Object.fromEntries(Object.entries(kept).filter(([k]) => !/announcement|signin-name|calendar|sections|reading|own-colors|torrent/.test(k)));
      await sam.must("PUT", "/api/account/prefs", { values: account });
      out.sam = { policy: "all", ...(await read(await open(null, { cookies: sam.cookies }))) };
    }
    // And one Sam told to keep its own look and settings for the account.
    if (upTo("3.7", release) <= 0)
      out.own = { policy: "all", ...(await read(await open({ "ctrlcenter:account": "sam", "ctrlcenter:visitor": "{}", "ctrlcenter:prefs-own": "sam", "ctrlcenter:theme": "light", "ctrlcenter:prefs": JSON.stringify({ timezone: "Europe/London", units: "imperial" }) }, { cookies: sam.cookies }))) };
    // One who picked among the site's themes, where that's all it lets them.
    await put({ visitorTheming: "packs" });
    out.picker = { policy: "packs", ...(await read(await open({ ...kept, "ctrlcenter:pack": pair("Tide", "ember") }))) };
  } finally {
    await browser.close();
  }
  return out;
}
