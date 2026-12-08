// The README's and the documentation's screenshots (#604, #856), from the production build in one command:
//
//   npm run build && npm run screenshots [-- name ...]
//
// writes docs/screenshots/<name>.png for every shot below, or only those
// named. It seeds the sample configuration (scripts/screenshots.yaml), starts
// the sample services (scripts/fake-services.mjs) for the integrations, serves
// the standalone build the way the smoke run does, and drives Chromium
// (`npx playwright-core install chromium` once, or CHROMIUM_PATH).
//
// The apps point at the projects' public sites and the weather comes from
// Open-Meteo, so this needs the internet: offline, the shots show apps down
// and no weather. The integrations never leave the machine.
//
// Framing, as the files have always been: 1440×960, dark, device scale 1,
// unless a shot says otherwise. Each file is written as an 8-bit indexed PNG
// with dithering (sharp's palette mode): a plain capture is three times the
// size, and a palette without dithering bands the backdrop.
import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import * as YAML from "js-yaml";
import sharp from "sharp";
import { launchBrowser } from "./page-check.mjs";
import { startFakeServices, fakeIntegrations } from "./fake-services.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const STANDALONE = path.join(ROOT, ".next", "standalone");
const OUT = path.join(ROOT, "docs", "screenshots");
const PASSWORD = "screenshots-password";
const VIEW = { width: 1440, height: 960 };

if (!fs.existsSync(path.join(STANDALONE, "server.js"))) {
  console.error("No standalone build — run `npm run build` first.");
  process.exit(2);
}
// The same assembly as the Dockerfile's runner stage and the smoke run.
for (const [from, to] of [
  [path.join(ROOT, ".next", "static"), path.join(STANDALONE, ".next", "static")],
  [path.join(ROOT, "public"), path.join(STANDALONE, "public")],
]) {
  fs.rmSync(to, { recursive: true, force: true });
  fs.cpSync(from, to, { recursive: true });
}

const day = (offset) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
const freePort = () =>
  new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// --- The sample ---

const fake = await startFakeServices(0);
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "ctrlcenter-screenshots-"));
const configPath = path.join(dataDir, "config.yaml");
const config = YAML.load(fs.readFileSync(path.join(ROOT, "scripts", "screenshots.yaml"), "utf8"));
config.widgets.find((w) => w.id === "countdown").items = [
  { label: "Domain renewal", date: day(7) },
  { label: "Server maintenance", date: day(14) },
  { label: "Fibre upgrade", date: day(32) },
];
// A home lab that's mostly well: with every sample service connected, a dozen
// report a problem at once. The download tools are among them, but
// not the ones with the most to report: these pictures are the first people
// see of CtrlCenter (#876).
const SHOWN = ["adguard", "speedtest", "truenas", "docker", "plex", "jellyfin", "seerr", "immich", "sonarr", "qbittorrent", "gluetun", "glances"];
const integrations = fakeIntegrations(fake.base).filter((i) => SHOWN.includes(i.id));
config.integrations = integrations;
fs.writeFileSync(configPath, YAML.dump(config));

// Ninety days of checks, with an outage now and then: the status page has
// something to show. In the form CtrlCenter used before its database, which
// it reads in on its first start.
const HOUR = 3_600_000;
const thisHour = Math.floor(Date.now() / HOUR);
const history = { apps: {}, outages: {} };
config.apps.forEach((app, n) => {
  // How long ago each outage was, in hours, and how long it lasted.
  const outages = [[[430, 2]], [], [[1210, 1], [95, 3]], [], [[1700, 5]], []][n % 6];
  const ms = 40 + ((n * 37) % 90);
  history.apps[app.id] = {};
  for (let ago = 1; ago < 90 * 24; ago++) {
    const down = outages.some(([start, hours]) => ago <= start && ago > start - hours);
    history.apps[app.id][thisHour - ago] = down ? [0, 12] : [12, 0, 12, 12 * (ms + ((ago * 7) % 23)), ms + 60];
  }
  history.outages[app.id] = outages.map(([start, hours]) => [(thisHour - start) * HOUR, (thisHour - start + hours) * HOUR]);
});
fs.writeFileSync(path.join(dataDir, "status-history.json"), JSON.stringify(history));

const port = await freePort();
const BASE = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, [path.join(STANDALONE, "server.js")], {
  env: { ...process.env, NODE_ENV: "production", PORT: String(port), HOSTNAME: "127.0.0.1", CONFIG_PATH: configPath, ADMIN_PASSWORD: PASSWORD },
  stdio: ["ignore", "ignore", "inherit"],
});
let up = false;
for (let i = 0; i < 100 && !up; i++) {
  try {
    up = (await fetch(`${BASE}/api/health`)).ok;
  } catch {
    await wait(200);
  }
}
if (!up) {
  console.error("The server didn't start.");
  process.exit(1);
}

const browser = await launchBrowser("chromium");
const contexts = [];
// The visitor's clock and zone are the sample's, so the greeting and the
// clocks read as the site's own.
const contextFor = async (scheme, viewport = VIEW, signedIn = true) => {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1, colorScheme: scheme, timezoneId: config.settings.timezone });
  contexts.push(ctx);
  if (signedIn) {
    const page = await ctx.newPage();
    await page.goto(`${BASE}/login?next=/admin`);
    await page.getByLabel("Password").fill(PASSWORD);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.waitForURL((u) => u.pathname === "/admin");
    await page.close();
  }
  return ctx;
};

// Every image on the page loaded, or given up on.
const imagesDone = (page) =>
  page.waitForFunction(() => [...document.images].every((i) => i.complete), null, { timeout: 20_000 }).catch(() => undefined);

// The status checks' first round, the integrations' first readings and the
// weather: the pages show what they have, so the shots wait for it. The
// server fetches each icon the first time it is asked for: a first visit to
// the pages with icons fills its cache, so no shot catches a letter in an
// icon's place.
console.log("Waiting for the first status checks, integration readings and icons…");
{
  const ctx = await contextFor("dark");
  for (const url of ["/", "/status", "/admin/apps", "/admin/bookmarks"]) {
    const page = await ctx.newPage();
    await page.goto(`${BASE}${url}`);
    await imagesDone(page);
    await page.close();
  }
}
await wait(15_000);

// --- The shots ---

// Write a capture as an 8-bit indexed PNG.
async function save(name, buffer) {
  const file = path.join(OUT, `${name}.png`);
  await sharp(buffer).png({ palette: true, colours: 256, dither: 1, effort: 10, compressionLevel: 9 }).toFile(file);
  const { width, height } = await sharp(file).metadata();
  console.log(`  ${name}.png  ${width}×${height}  ${Math.round(fs.statSync(file).size / 1024)} KB`);
}

// The pointer out of the way: a shot that clicked and then scrolled would
// otherwise show a hover on whatever moved under it.
const settle = async (page, ms = 800) => {
  await page.mouse.move(1, 1);
  await page.waitForTimeout(ms);
};

// Open a page and let it settle: requests answered, animations started.
async function open(ctx, url, ready) {
  const page = await ctx.newPage();
  await page.goto(`${BASE}${url}`);
  await page.waitForLoadState("load");
  if (ready) await ready(page);
  await imagesDone(page);
  await page.waitForTimeout(2500);
  return page;
}

const SHOTS = {
  // The home dashboard, under the README's title.
  dashboard: async () => {
    const page = await open(await contextFor("dark", VIEW, false), "/");
    await save("dashboard", await page.screenshot());
  },
  // The same page in the layout editor.
  "layout-editor": async () => {
    const page = await open(await contextFor("dark"), "/?edit=1");
    await save("layout-editor", await page.screenshot());
  },
  // The themes a visitor can pick from and change.
  "theme-builder": async () => {
    const page = await open(await contextFor("dark", VIEW, false), "/account?section=look");
    await page.getByRole("heading", { name: "Theme", exact: true }).waitFor();
    await settle(page);
    await save("theme-builder", await page.screenshot());
  },
  status: async () => {
    const page = await open(await contextFor("dark", VIEW, false), "/status");
    await save("status", await page.screenshot());
  },
  // In light mode, as the weather page reads best.
  weather: async () => {
    const page = await open(await contextFor("light", VIEW, false), "/weather");
    await save("weather", await page.screenshot());
  },
  // The admin's pages.
  "admin-apps": async () => {
    const page = await open(await contextFor("dark"), "/admin/apps?edit=plex", (p) => p.locator("[data-inplace-editor]").waitFor());
    await page.evaluate(() => window.scrollTo(0, 0));
    await settle(page);
    await save("admin-apps", await page.screenshot());
  },
  "admin-alerts": async () => {
    const page = await open(await contextFor("dark"), "/admin/alerts?edit=phone", (p) => p.locator("[data-inplace-editor]").waitFor());
    const tab = page.locator("[data-inplace-editor]").getByRole("tab", { name: /^Quiet hours/ });
    await tab.click();
    await page.locator('[data-inplace-editor] [role="tab"][aria-selected="true"]', { hasText: "Quiet hours" }).waitFor();
    await page.evaluate(() => window.scrollTo(0, 0));
    await settle(page);
    await save("admin-alerts", await page.screenshot());
  },
  // The Themes gallery with one theme's editor open under its row, from the
  // top of the page (opening an editor scrolls to it).
  "admin-themes": async () => {
    const page = await open(await contextFor("dark"), "/admin/themes");
    await page.locator("[data-row-open]").nth(1).click();
    await page.locator("[data-inplace-editor]").waitFor();
    await page.waitForTimeout(900);
    await page.evaluate(() => window.scrollTo(0, 0));
    await settle(page);
    await save("admin-themes", await page.screenshot());
  },
  monitor: async () => {
    const page = await open(await contextFor("dark"), "/admin/integrations");
    await page.waitForTimeout(2000);
    await save("monitor", await page.screenshot());
  },
  "monitor-adguard": async () => {
    const page = await open(await contextFor("dark"), "/admin/integrations/adguard");
    await page.waitForTimeout(1500);
    await save("monitor-adguard", await page.screenshot());
  },
  // The whole page, clipped to its column, in a window narrow enough that
  // the column is about 900 wide. The email preview is a frame that paints
  // only once in view, so the window is as tall as the page.
  "inbound-webhooks": async () => {
    const width = 1200;
    const page = await open(await contextFor("dark", { width, height: VIEW.height }), "/admin/webhooks");
    const height = await page.evaluate(() => document.documentElement.scrollHeight);
    await page.setViewportSize({ width, height });
    await settle(page, 1500);
    const main = await page.locator("main").boundingBox();
    const x = Math.max(0, main.x - 16);
    await save("inbound-webhooks", await page.screenshot({ clip: { x, y: 0, width: Math.min(width - x, main.width + 32), height } }));
  },
  // Last: the Overview with something to list — an integration that can't be
  // reached and an account that still has to set up two-factor, beside
  // whatever the checks found. The account makes the sign-in form ask for a
  // username, so the session is the one opened before it.
  "admin-overview": async () => {
    const ctx = await contextFor("dark");
    const api = (method, url, data) => ctx.request.fetch(`${BASE}${url}`, { method, headers: { Origin: BASE }, data });
    await api("PUT", "/api/integrations", [
      ...integrations,
      { id: "cabin-nas", type: "truenas", name: "Cabin NAS", enabled: true, url: "http://127.0.0.1:9", username: "", password: "", apiKey: "x", allowInsecureTls: false, allowActions: false },
    ]);
    await api("POST", "/api/accounts", { id: "kim", name: "Kim Lee", role: "member", password: "a-long-first-password", requireTwoFactor: true });
    await wait(8000);
    const page = await open(ctx, "/admin");
    await save("admin-overview", await page.screenshot());
  },
};

const wanted = process.argv.slice(2);
const unknown = wanted.filter((n) => !(n in SHOTS));
if (unknown.length) {
  console.error(`No such shot: ${unknown.join(", ")}. The shots: ${Object.keys(SHOTS).join(", ")}.`);
  process.exitCode = 2;
} else {
  fs.mkdirSync(OUT, { recursive: true });
  for (const [name, take] of Object.entries(SHOTS)) {
    if (wanted.length && !wanted.includes(name)) continue;
    try {
      await take();
    } catch (e) {
      console.error(`  ${name}: ${e instanceof Error ? e.message.split("\n")[0] : e}`);
      process.exitCode = 1;
    }
  }
}

for (const ctx of contexts) await ctx.close();
await browser.close();
server.kill();
await fake.close();
fs.rmSync(dataDir, { recursive: true, force: true });
