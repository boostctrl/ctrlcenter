// Browser smoke test of the production build, run in CI after `npm run build`
// (and locally via `npm run smoke`). Assembles the standalone output the way
// the Dockerfile does, serves it against a scratch copy of the example config,
// and renders the key pages in headless Chromium — failing on broken assets,
// same-origin errors, page errors, a missing stylesheet, or a WCAG 2.1 AA
// violation (axe-core, in both color schemes). Then signs in through the real
// login form and renders the admin pages. Last, it turns status checks on
// against local targets — one up, one down, one with a certificate warning —
// and renders the status surfaces in each state (#311).
//
// Screenshots land in $SMOKE_OUT (default smoke-screenshots/) for upload as a
// CI artifact. Needs a Chromium for playwright-core: `npx playwright-core
// install chromium`, or CHROMIUM_PATH pointing at one.
//
// The Chromium run is split into shards that run side by side, each with a
// server of its own (#807): see "Sharding" below.
//
// With SMOKE_BROWSER=webkit (`npm run smoke:webkit`, its own CI job) it
// launches Playwright's WebKit instead — Safari's engine, `npx playwright-core
// install webkit` or WEBKIT_PATH — and runs only what the engines differ in:
// the sized-cell keyboard contract (#355) and clip-box geometry (#354) on the
// seeded board (#430; see engineSizedCells), and the place in a story (#1433).
//
// With SMOKE_BROWSER=firefox (`npm run smoke:firefox`, in the nightly) it opens
// each page once in Playwright's Firefox (`npx playwright-core install firefox`
// or FIREFOX_PATH) at two widths, and does what a browser could differ in: see
// firefoxPhases (#1540).
import { execFileSync, spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import tls from "node:tls";
import * as YAML from "js-yaml";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import { launchBrowser, checkPage, axeScript, pictureOf } from "./page-check.mjs";
import { BACKUP_SAID, startFakeServices, fakeIntegrations, fakeSources } from "./fake-services.mjs";
import { startWeatherStub, stubThirdParty } from "./third-party-stubs.mjs";
import { describeWeight, outgrown, PHONE as WEIGHED_PHONE, weigh } from "./page-weight.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const STANDALONE = path.join(ROOT, ".next", "standalone");
const OUT = path.resolve(process.env.SMOKE_OUT || path.join(ROOT, "smoke-screenshots"));
const PASSWORD = "smoke-test-password";
// The admin's pages, as lib/admin-nav.ts lists them under its groups (#584),
// and where the admin opens: the Overview, at /admin itself (#591). A page
// added there is added here, so it is rendered and audited.
const ADMIN_PAGES = [
  "apps",
  "bookmarks",
  "boards",
  "checks",
  "integrations",
  "alerts",
  "announcements",
  "webhooks",
  "themes",
  "look",
  "people",
  "sign-in",
  "tokens",
  "general",
  "security",
  "backup",
];
const ADMIN_HOME = "/admin";
// A kiosk dims from 22:00 to 07:00 by the tablet's own clock, and says so
// at night (#819), for the eye alone, so a wall screen passes as well by
// night as by day. The wall pages are opened in the runner's own zone, UTC,
// whose days the stand-in calendar's and weather's are: a zone hours away
// moved an evening's events into the next day, and an ordinary week turned
// pages at some hours and not others. One pair is opened on purpose by day
// (DAY_ZONE) and by night (NIGHT_ZONE), wherever the run's hour falls. Only
// the tablet's hour moves: the instant is the server's, as page.clock
// would not keep it.
const zoneAt = (shift) => (shift === 0 ? "UTC" : `Etc/GMT${shift > 0 ? "-" : "+"}${Math.abs(shift)}`);
const utcHour = new Date().getUTCHours();
const DAY_ZONE = zoneAt(utcHour < 9 ? 9 - utcHour : utcHour > 19 ? 19 - utcHour : 0);
const NIGHT_ZONE = zoneAt(((23 - utcHour + 24) % 24) - ((23 - utcHour + 24) % 24 > 14 ? 24 : 0));
const BROWSER = process.env.SMOKE_BROWSER || "chromium";
if (!["chromium", "webkit", "firefox"].includes(BROWSER)) {
  console.error(`SMOKE_BROWSER=${BROWSER}: use chromium (the default), webkit or firefox.`);
  process.exit(2);
}
const ENGINE = { chromium: "Chromium", webkit: "WebKit", firefox: "Firefox" }[BROWSER];

// Sharding (#807). The Chromium run is a list of units (chromiumUnits); a
// shard runs its share of them, in their usual order, against a server of
// its own. `--shard 2/4` (or SMOKE_SHARD=2/4) runs one shard, as each CI
// job does. Without one, the run is split into SMOKE_SHARDS shards (by
// default one per four cores, up to four) run side by side, each its own
// process, and their reports come back prefixed with the shard.
const shardArg = (() => {
  const args = process.argv.slice(2);
  const i = args.findIndex((a) => a === "--shard" || a.startsWith("--shard="));
  if (i < 0) return process.env.SMOKE_SHARD || "";
  return args[i].includes("=") ? args[i].split("=")[1] : (args[i + 1] ?? "");
})();
const SHARD = (() => {
  if (!shardArg) return null;
  const m = /^(\d+)\/(\d+)$/.exec(shardArg);
  if (!m || +m[1] < 1 || +m[1] > +m[2]) {
    console.error(`--shard ${shardArg}: give it as N/M, with N from 1 to M.`);
    process.exit(2);
  }
  return { index: +m[1], count: +m[2] };
})();
const SHARDS = Math.max(1, Number(process.env.SMOKE_SHARDS) || Math.min(4, Math.floor(os.availableParallelism() / 4)));
// How long each unit takes, in seconds (each prints its time; these are from
// a 4-shard run on 2026-12-06, and ambient's from runs of 2026-12-10 set
// against the others', once it held the 4:3 tablet's checks, #892, and the
// slow calendar's, which waits for it and for a turn, #904, and then holds
// the screen past another, #905), so the
// shards come out even (shardOf): the longest first, each to the shard with
// the least so far. A unit not listed counts as a minute. By these figures
// four shards come to 196, 196, 200 and 202 seconds.
const UNIT_SECONDS = {
  "admin-light": 166,
  // With 36 palettes, three looks at a time (#835), and the type settings'
  // extremes (#824), icon styles (#832) and quiet text (#1273): an estimate
  // until a CI run times it.
  "theme-matrix": 140,
  "admin-dark": 108,
  // With the status cards (#1227), an estimate until a CI run times it.
  status: 80,
  phone: 47,
  accounts: 34,
  ambient: 100,
  // An estimate until a CI run times it.
  media: 30,
  services: 15,
  // And this one.
  calendar: 45,
  "public-light": 22,
  "public-dark": 15,
  "setup-upgrade": 7,
  reading: 30,
  // An estimate too.
  sections: 40,
  fonts: 12,
  backup: 6,
  files: 4,
  weight: 5,
};

if (!fs.existsSync(path.join(STANDALONE, "server.js"))) {
  console.error("No standalone build — run `npm run build` first.");
  process.exit(2);
}

// The standalone output must hold only the server and what it traced (#404):
// a computed file path once made Turbopack trace the whole project into it
// (app/, lib/, docs, a dev config/), which the Docker image then shipped.
// Caught by eye that time; caught here from now on.
const STANDALONE_ALLOWED = new Set(["server.js", "package.json", "node_modules", ".next", "public", "server-entry.mjs"]);
const stray = fs.readdirSync(STANDALONE).filter((name) => !STANDALONE_ALLOWED.has(name));
if (stray.length > 0) {
  console.error(
    `The standalone build holds more than the server: ${stray.join(", ")}. A dynamic file path ` +
      "made the build trace the whole project; mark it /* turbopackIgnore: true */ (see lib/config/store.ts)."
  );
  process.exit(2);
}

// Same assembly as the Dockerfile's runner stage (cp into an existing dir
// would nest static/static, hence the rm first). Once, by the run that
// starts the shards: they share the build.
if (!process.env.SMOKE_ASSEMBLED) {
  for (const [from, to] of [
    [path.join(ROOT, ".next", "static"), path.join(STANDALONE, ".next", "static")],
    [path.join(ROOT, "public"), path.join(STANDALONE, "public")],
  ]) {
    fs.rmSync(to, { recursive: true, force: true });
    fs.cpSync(from, to, { recursive: true });
  }
  // And the image's entry point beside server.js, so the smoke run serves
  // through the same wrapper production does.
  fs.copyFileSync(
    path.join(ROOT, "scripts", "server-entry.mjs"),
    path.join(STANDALONE, "server-entry.mjs")
  );
}

// A whole run starts from an empty folder of its browser's pictures (#821),
// so a page renamed or removed leaves no stale picture behind: the WebKit
// run's are named webkit-* (or *-webkit), Firefox's the same way, and each run
// clears only its own. A lone
// --shard run keeps what's there, since the other shards' pictures are
// still current (CI's shards each start from a fresh checkout).
if (!SHARD && fs.existsSync(OUT)) {
  for (const f of fs.readdirSync(OUT)) {
    const whose = ["webkit", "firefox"].find((b) => f.startsWith(`${b}-`) || f.endsWith(`-${b}.png`)) ?? "chromium";
    if (f.endsWith(".png") && whose === BROWSER) fs.rmSync(path.join(OUT, f), { force: true });
  }
}

if (BROWSER === "chromium" && !SHARD && SHARDS > 1) process.exit(await runShards(SHARDS));

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "ctrlcenter-smoke-"));
// The TLS check's certificate folder, when it made one. Both go when the run
// ends (#820), after a failure's server log has been printed.
let tlsDir = null;
const removeTemp = () => {
  for (const d of [dataDir, tlsDir]) if (d) fs.rmSync(d, { recursive: true, force: true });
};
const configPath = path.join(dataDir, "config.yaml");
fs.copyFileSync(path.join(ROOT, "config", "config.example.yaml"), configPath);
fs.mkdirSync(OUT, { recursive: true });

const port = await new Promise((resolve) => {
  const srv = net.createServer();
  srv.listen(0, "127.0.0.1", () => {
    const { port } = srv.address();
    srv.close(() => resolve(port));
  });
});
const base = `http://127.0.0.1:${port}`;

// The server's weather comes from a local stand-in for Open-Meteo, and every
// browser context answers the pages' third-party calls itself (#690): the run
// never waits on, or is rate-limited by, a service outside the machine.
const weatherStub = await startWeatherStub();

const logPath = path.join(dataDir, "server.log");
const log = fs.openSync(logPath, "w");
const server = spawn(process.execPath, [path.join(STANDALONE, "server-entry.mjs")], {
  env: {
    ...process.env,
    NODE_ENV: "production",
    PORT: String(port),
    HOSTNAME: "127.0.0.1",
    CONFIG_PATH: configPath,
    ADMIN_PASSWORD: PASSWORD,
    CTRLCENTER_WEATHER_API: weatherStub.base,
  },
  stdio: ["ignore", log, log],
});

const failures = [];
// The smoke integrations' URL (set by addBoards): it must never reach a
// signed-out page.
let integrationUrl = "";
let browser;
// The status phase's local TLS target (see startTlsServer).
let tlsServer;
// The sample data every live integration reads (#507), and its base URL,
// which must never reach a signed-out page either.
let fakeServices;
try {
  // Wait for /api/health.
  const deadline = Date.now() + 30_000;
  for (;;) {
    try {
      if ((await fetch(`${base}/api/health`)).ok) break;
    } catch {}
    if (server.exitCode !== null || Date.now() > deadline) {
      throw new Error("server never became healthy");
    }
    await new Promise((r) => setTimeout(r, 300));
  }

  browser = await launchBrowser(BROWSER);
  const newContext = browser.newContext.bind(browser);
  browser.newContext = async (options) => {
    const context = await newContext(options);
    await stubThirdParty(context);
    return context;
  };
  if (BROWSER !== "chromium") console.log(`ok    ${ENGINE} ${browser.version()}`);
  const run = async (context, pathname, shot, before) => {
    const result = await checkPage(context, base + pathname, {
      screenshot: path.join(OUT, `${shot}.png`),
      axe: true,
      before,
    });
    for (const w of result.warnings) console.log(`WARN  ${pathname}: ${w}`);
    for (const f of result.failures) failures.push(`${pathname}: ${f}`);
    console.log(`${result.failures.length ? "FAIL" : "ok  "}  ${pathname} (${shot})`);
    return result;
  };

  await addBoards();
  if (BROWSER === "webkit") {
    await engineSizedCells();
    await iconStyles();
    // The editor's keyboard contract in Safari's engine too (#585): focus
    // moves differently there (#430).
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await signIn(ctx);
    await inPlaceEditor(ctx);
    await ctx.close();
    await storyPlace((what) => failures.push(`reading: ${what}`));
    await storyPicture((what) => failures.push(`reading: ${what}`));
    console.log("ok    a story opens where it was left, its title in focus, and its picture over all of the screen");
  } else if (BROWSER === "firefox") await firefoxPhases();
  else await chromiumPhases(run);
} catch (e) {
  failures.push(`smoke run aborted: ${e instanceof Error ? e.message : e}`);
} finally {
  await browser?.close();
  server.kill();
  tlsServer?.close();
  await fakeServices?.close();
  await weatherStub.close();
}
// The image may run as a user who can write nowhere but /config (#1524).
if (fs.existsSync(path.join(STANDALONE, ".next", "cache"))) {
  failures.push("the server wrote a cache beside itself, in .next/cache, which an image run as another user can't");
}

// The Chromium run: the public pages signed out, every built-in look, the
// admin pages and editor flows signed in, then the status, setup and upgrade
// phases — each page audited with axe. Each unit stands alone after
// addBoards, so a shard can run any of them; they keep this order, since
// setup and upgrade swap the config out and come last (#807).
function chromiumUnits(run) {
  return [
    // First, on the boards as addBoards leaves them, whichever shard it's in.
    ["weight", () => weightPhase()],
    ["public-light", () => publicPages("light", run)],
    ["public-dark", () => publicPages("dark", run)],
    ["theme-matrix", () => themeMatrixPhase(run)],
    ["admin-light", () => adminPhase("light", run)],
    ["admin-dark", () => adminPhase("dark", run)],
    ["accounts", () => accountsPhase(run)],
    ["phone", () => phonePhase(run)],
    ["ambient", () => ambientPhase(run)],
    ["media", () => mediaPhase(run)],
    ["services", () => servicesPhase(run)],
    ["calendar", () => calendarPhase(run)],
    ["status", () => statusPhase(run)],
    ["reading", () => readingPhase(run)],
    ["sections", () => sectionsPhase(run)],
    ["fonts", () => fontsPhase(run)],
    ["backup", () => backupPhase()],
    ["files", () => filesPhase()],
    ["setup-upgrade", async () => {
      await setupPhase(run);
      await upgradePhase(run);
    }],
  ];
}

async function chromiumPhases(run) {
  const units = chromiumUnits(run);
  const mine = SHARD ? shardOf(units.map(([name]) => name), SHARD) : null;
  for (const [name, unit] of units) {
    if (mine && !mine.has(name)) continue;
    const started = Date.now();
    try {
      await unit();
    } catch (e) {
      failures.push(`${name}: aborted: ${e instanceof Error ? e.message.split("\n")[0] : e}`);
    }
    console.log(`time  ${name} ${Math.round((Date.now() - started) / 1000)}s`);
  }
}

// A theme dragged by its grip past two others, with the browser's own drag and
// drop, which each engine starts and ends in its own way.
async function tileDrag(ctx) {
  const page = await ctx.newPage();
  try {
    await page.goto(`${base}/admin/themes`);
    const tiles = () => page.locator("main [data-card] [data-row-open]").evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")));
    const grips = page.locator("main .cursor-grab");
    await grips.nth(2).waitFor({ timeout: 10_000 });
    await grips.nth(0).scrollIntoViewIfNeeded();
    const before = await tiles();
    const from = await grips.nth(0).boundingBox();
    const to = await grips.nth(2).boundingBox();
    await page.mouse.move(from.x + 4, from.y + 6);
    await page.mouse.down();
    await page.mouse.move(from.x + 20, from.y + 12, { steps: 4 });
    await page.mouse.move(to.x + 60, to.y - 30, { steps: 12 });
    await page.mouse.up();
    const moved = await eventually(page, tiles, (now) => now.join() !== before.join(), 5_000);
    if (!moved.ok || moved.state.indexOf(before[0]) < 1) throw new Error(`${before.slice(0, 3)} are now ${moved.state.slice(0, 3)}`);
    console.log("ok    /admin/themes: a theme is dragged past two others");
  } catch (e) {
    await page.screenshot({ path: path.join(OUT, `${BROWSER}-drag-failed.png`) }).catch(() => {});
    failures.push(`dragging a theme (${BROWSER}): ${e instanceof Error ? e.message.split("\n")[0] : e}`);
  } finally {
    await page.close();
    await ctx.request.put(`${base}/api/themes`, { headers: { Origin: base }, data: [] }).catch(() => {});
  }
}

// Firefox, each night (#1540): every page once at a desktop's width as the
// admin, and once at a phone's signed out, failing on what any page may not
// do, or on one wider than its window. Then what a browser could differ in:
// the keyboard on sized cards, icons' masks, an editor that saves by itself,
// dragging, and a story's place, picture and keys. The audit isn't repeated:
// it reads the same page in each.
async function firefoxPhases() {
  const open = async (ctx, address, name, width) => {
    const { failures: found } = await checkPage(ctx, base + address, {
      screenshot: path.join(OUT, `firefox-${name}.png`),
      before: async (page) => {
        const spill = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        if (spill > 0) failures.push(`${address} at ${width}px: the page scrolls ${spill}px sideways`);
      },
    });
    for (const f of found) failures.push(`${address} at ${width}px: ${f}`);
    console.log(`${found.length ? "FAIL" : "ok  "}  ${address} at ${width}px`);
  };
  // Four at a time.
  const openAll = async (ctx, addresses, name, width) => {
    const left = [...addresses];
    await Promise.all(Array.from({ length: 4 }, async () => {
      for (let address; (address = left.shift()); ) await open(ctx, address, name(address), width);
    }));
  };
  const named = (address) => address.slice(1).replace(/[^a-z0-9]+/gi, "-") || "home";
  const pages = ["/", "/b/media", "/b/hall", "/b/hall?kiosk", "/status", "/weather", "/calendar", "/reading", "/help", "/help/themes", "/login"];

  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, colorScheme: "dark" });
  await openAll(phone, pages, (p) => `phone-${named(p)}`, 390);
  await phone.close();

  const desk = await browser.newContext({ viewport: { width: 1280, height: 900 }, colorScheme: "light" });
  await signIn(desk);
  const signedIn = pages.filter((p) => p !== "/login");
  await openAll(desk, [...signedIn, "/account", "/?edit=1", "/admin/integrations/sonarr", "/admin/integrations/streams", ADMIN_HOME, ...ADMIN_PAGES.map((id) => `/admin/${id}`)], named, 1280);
  await inPlaceEditor(desk);
  await themesGallery(desk);
  await tileDrag(desk);
  await integrationsGrid(desk);
  await boardsPage(desk);
  await editorTray(desk);
  await desk.close();

  await engineSizedCells();
  await iconStyles();
  const say = (what) => failures.push(`reading: ${what}`);
  await storyPlace(say);
  await storyPicture(say);
  await storyByKeys(say);
}

// What a signed-out phone downloads for the pages people open most (#1440),
// against the baseline kept in scripts/page-weight.json.
async function weightPhase() {
  const baseline = JSON.parse(fs.readFileSync(path.join(ROOT, "scripts", "page-weight.json"), "utf8"));
  const now = {};
  for (const page of Object.keys(baseline)) {
    const phone = await browser.newContext(WEIGHED_PHONE);
    now[page] = await weigh(phone, base + page).finally(() => phone.close());
  }
  const found = outgrown(now, baseline);
  for (const f of found) failures.push(`page weight: ${f}`);
  for (const [page, kinds] of Object.entries(now)) console.log(`${found.length ? "note" : "ok  "}  ${page} takes a signed-out phone ${describeWeight(kinds)}`);
  if (found.length) console.log(`note  a change that's meant to weigh this puts it in scripts/page-weight.json, and its commit says why: ${JSON.stringify(now)}`);
}

// Signed out: the public pages, in one scheme.
async function publicPages(scheme, run) {
  {
    const ctx = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      colorScheme: scheme,
    });
    // The help center (#277): its front door, a topic, and a search.
    const pages = ["/", "/b/media", "/status", "/weather", "/calendar", "/help", "/help/search", "/help?q=passkey", "/account", "/login", "/admin/login"];
    for (const p of pages) {
      await run(ctx, p, `${p === "/" ? "home" : p.slice(1).replace(/[^a-z0-9]+/gi, "-")}-${scheme}`);
    }
    // A wall screen by day, whatever the hour the run is at, and by night
    // on purpose (#819): dimmed, it says so at the top, for the eye alone,
    // and passes the audit as by day (axe's region rule failed on the line,
    // outside every landmark, whenever the run was at night).
    for (const [zone, when] of [
      [DAY_ZONE, "day"],
      [NIGHT_ZONE, "night"],
    ]) {
      const wall = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: scheme, timezoneId: zone });
      try {
        await run(wall, "/b/hall?kiosk", `b-hall-kiosk-${when === "day" ? "" : "night-"}${scheme}`, async (page) => {
          // Measured first, so the audit waits out the foot's fade in: once
          // the view was marked after the wait for motion, the audit read
          // Hold part-way in, at 2.55:1.
          await page.locator(".ambient[data-ambient-ready]").waitFor({ timeout: 10_000 });
          const line = page.locator("[data-kiosk-night]");
          if (when === "day") {
            if (await line.count()) failures.push(`/b/hall?kiosk at ${zone}: by day, it says "${await line.textContent()}"`);
            return;
          }
          await line.waitFor({ timeout: 5_000 });
          const said = await line.evaluate((el) => ({
            text: el.textContent,
            hidden: el.getAttribute("aria-hidden"),
            marked: "night" in document.documentElement.dataset,
          }));
          if (said.text !== "Dimmed for the night" || said.hidden !== "true" || !said.marked)
            failures.push(`/b/hall?kiosk at ${zone}: at night it says ${JSON.stringify(said.text)}, aria-hidden ${said.hidden}, the page ${said.marked ? "" : "not "}marked for the night`);
        });
      } finally {
        await wall.close();
      }
    }
    // Someone who chose a 24-hour clock is never told a time by the other
    // (#1225), whichever page writes it.
    if (scheme === "light") {
      const theirs = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: scheme });
      await theirs.addInitScript(() => localStorage.setItem("ctrlcenter:prefs", JSON.stringify({ timeFormat: "24h" })));
      let told = 0;
      try {
        for (const p of ["/", "/b/media", "/b/hall?kiosk", "/status", "/weather", "/calendar"]) {
          const page = await theirs.newPage();
          await page.goto(base + p);
          const times = () =>
            page.evaluate(() => {
              const labels = [...document.querySelectorAll("[aria-label], [title]")].flatMap((el) => [el.getAttribute("aria-label"), el.getAttribute("title")]);
              const text = [document.body.innerText, ...labels].filter(Boolean).join("\n");
              return { twelve: text.match(/.*\d\s?[AP]M\b.*/g) ?? [], twentyFour: text.match(/\b\d\d:\d\d\b/g)?.length ?? 0 };
            });
          // Drawn by the site's clock first, then by theirs.
          await page.waitForLoadState("networkidle").catch(() => {});
          await page.waitForTimeout(500);
          const { twelve, twentyFour } = await times();
          told += twentyFour;
          if (twelve.length) failures.push(`${p}: on a 24-hour clock it says ${JSON.stringify(twelve.slice(0, 3))}`);
          await page.close();
        }
      } finally {
        await theirs.close();
      }
      if (told === 0) failures.push("on a 24-hour clock, no page said a time at all");
      else console.log(`ok    a 24-hour clock is kept to on every page (${told} times)`);
    }
    // Admin pages bounce a signed-out visitor to the login form, and a
    // private board is a plain 404 (#298).
    if (scheme === "light") {
      const media = await (await fetch(`${base}/b/media`)).text();
      if (!media.includes("Sonarr 4K")) failures.push("/b/media: the public integration tile is missing");
      const leaked = [integrationUrl, fakeServices?.base].filter((u) => u && media.includes(u.replace("http://", "")));
      if (leaked.length) failures.push("/b/media: an integration URL reached a signed-out page");
      else console.log("ok    /b/media shows the public tile and no integration URL");
      // With no calendar and no country chosen: the sun and the moon.
      if (!media.includes("Sunrise") || !media.includes("% lit") || !media.includes("Sun &amp; moon")) failures.push("/b/media: the card for the sun and the moon is missing");
      else console.log("ok    /b/media shows the sun and the moon");
      // It names no integration a visitor has no tile of (#1230).
      if (!media.includes("What needs a look")) failures.push("/b/media: the Needs a look card is missing");
      else if (media.includes("Radarr")) failures.push("/b/media: an integration with no public tile reached a signed-out page");
      else console.log("ok    /b/media shows what needs a look, and names no other integration");
      // The sensors picked, and nothing else of that Home Assistant's: not
      // another entity, nor the ids of these (#1233).
      if (!["Around the house", "Kitchen door", "Outside temperature"].every((t) => media.includes(t))) failures.push("/b/media: the card of sensors is missing");
      else if (["Living room thermostat", "Laundry leak", "lock.front_door", "sensor.outside_temperature"].some((t) => media.includes(t))) failures.push("/b/media: more of Home Assistant than the sensors picked reached a signed-out page");
      else console.log("ok    /b/media shows the sensors picked, and no other entity");
      if (!media.includes("App health")) failures.push("/b/media: the public API widget is missing");
      else if (media.includes("/api/health")) failures.push("/b/media: an API widget URL reached a signed-out page");
      else console.log("ok    /b/media shows the public API widget and not its URL");
      // A board set to ambient opens as its ambient view on a kiosk (#649).
      const hall = await (await fetch(`${base}/b/hall?kiosk`)).text();
      if (!hall.includes("Coming up") || !hall.includes("Certificate renewal")) failures.push("/b/hall?kiosk: the ambient view's coming up is missing");
      // How to pin favorites is the board's to say, not the wall's (#819;
      // #892: every kiosk was sent "Pin apps as favorites…").
      else if (/Pin (this board(&#x27;|')s )?apps as favorites/.test(hall)) failures.push("/b/hall?kiosk: the wall screen says to pin favorites");
      else console.log("ok    /b/hall?kiosk opens as its ambient view");
      const res = await fetch(`${base}/b/infra`);
      if (res.status !== 404) failures.push(`/b/infra: signed-out visitor got HTTP ${res.status}, not 404`);
      else console.log("ok    /b/infra is a 404 signed out");
      const r = await run(ctx, "/admin", "admin-signed-out");
      if (!new URL(r.finalUrl).pathname.startsWith("/admin/login")) {
        failures.push(`/admin: signed-out visitor landed on ${r.finalUrl}, not the login page`);
      }
      // Every admin page is gated, not just the address the old portal had
      // (#584); signing in then leads back to the page asked for.
      const gated = [...ADMIN_PAGES.map((id) => `/admin/${id}`), "/admin/integrations/sonarr-4k", "/admin/integrations/streams"];
      const open = [];
      for (const p of gated) {
        const res = await fetch(base + p, { redirect: "manual" });
        const to = res.headers.get("location") ?? "";
        if (res.status !== 307 || !to.includes(`/admin/login?next=${encodeURIComponent(p)}`)) open.push(`${p} (HTTP ${res.status})`);
      }
      if (open.length) failures.push(`signed-out admin pages not sent to the login form: ${open.join(", ")}`);
      else console.log(`ok    all ${gated.length} admin pages send a signed-out visitor to the login form`);
    }
    await ctx.close();
  }
}

// Sign in through the real form, then render the admin pages, in each
// scheme, since contrast regressions tend to be scheme-specific.
async function adminPhase(scheme, run) {
  {
    const ctx = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      colorScheme: scheme,
    });
    await signIn(ctx);
    console.log(`ok    signed in through /admin/login (${scheme})`);
    for (const [p, shot] of [
      // Every page in the admin's sidebar (#584), the Overview first (#591).
      [ADMIN_HOME, "admin-overview"],
      ...ADMIN_PAGES.map((id) => [`/admin/${id}`, `admin-${id}`]),
      ["/admin/integrations/sonarr-4k", "integration-detail"],
      // Every stream across Plex, Tautulli and Jellyfin (#721).
      ["/admin/integrations/streams", "integration-streams"],
      // Every integration's page with its sample data (#507).
      ...["sonarr", "radarr", "seerr", "plex", "tautulli", "jellyfin", "npm", "qbittorrent", "portainer", "docker", "truenas", "unraid", "proxmox", "homeassistant", "adguard", "unifi", "gluetun", "pihole", "gatus"].map((id) => [
        `/admin/integrations/${id}`,
        `integration-${id}`,
      ]),
      ["/b/infra", "board-private"],
      ["/?edit=1", "editor"],
      // The admin guide (#277): its front door, a topic, and a search.
      ["/help", "help-admin"],
      ["/help/alerts", "help-alerts"],
      ["/help?q=quiet+hours", "help-search-admin"],
    ]) {
      // The card behind the icon at an integration's head (#832): a layer
      // of its own, which was once a sliver beside the icon.
      const plated = async (page) => {
        const [plate, tile] = await page.locator("main .icon-plate, main .icon-tile-plated").evaluateAll((els) =>
          els.map((el) => {
            const { x, y, width, height } = el.getBoundingClientRect();
            return [x, y, width, height].map(Math.round).join();
          })
        );
        if (!plate || plate !== tile || !plate.endsWith(",56,56")) failures.push(`${p} (${scheme}): the card behind the icon is at ${plate}, the icon's tile at ${tile}`);
      };
      // The edge words set on the page have (.on-page) isn't for a button's,
      // which it smudged (#1367).
      const crisp = async (page) => {
        const edge = await page.locator("article header a.btn-accent").evaluate((a) => getComputedStyle(a).textShadow);
        if (edge !== "none") failures.push(`${p} (${scheme}): the button at a topic's head has the page's edge round its letters`);
      };
      await run(ctx, p, `${shot}-${scheme}`, /^\/admin\/integrations\/sonarr/.test(p) ? plated : p === "/help/alerts" ? crisp : undefined);
    }
    if (scheme === "light") await adminAddresses(ctx);
    // The in-place editor (#585), open on an app and on a bookmark, and a new
    // app's blank one, each audited.
    await run(ctx, "/admin/apps", `admin-apps-editor-${scheme}`, async (page) => {
      await page.locator("[data-row-open]").first().click();
      await page.locator("[data-inplace-editor]").waitFor({ timeout: 5_000 });
      await page.getByRole("tab", { name: /^Monitoring/ }).click();
    });
    await run(ctx, "/admin/apps", `admin-apps-new-${scheme}`, async (page) => {
      await page.getByRole("button", { name: "New app", exact: true }).click();
      await page.getByRole("region", { name: "New app" }).getByRole("tab", { name: /^Visibility/ }).click();
    });
    await run(ctx, "/admin/bookmarks", `admin-bookmarks-editor-${scheme}`, async (page) => {
      await page.locator("[data-row-open]").first().click();
      await page.locator("[data-inplace-editor]").waitFor({ timeout: 5_000 });
    });
    await run(ctx, "/admin/apps", `admin-apps-rowmenu-${scheme}`, async (page) => {
      await page.getByRole("button", { name: /^More for / }).first().click();
      await page.getByRole("menu").waitFor({ timeout: 5_000 });
    });
    // The Integrations page with a card's settings open (#586), and a new
    // service's blank ones.
    await run(ctx, "/admin/integrations", `admin-integrations-editor-${scheme}`, async (page) => {
      await page.getByRole("button", { name: "Configure TrueNAS", exact: true }).click();
      const editor = page.locator("[data-inplace-editor]");
      await editor.waitFor({ timeout: 5_000 });
      await editor.getByRole("tab", { name: /^Alerts/ }).click();
    });
    await run(ctx, "/admin/integrations", `admin-integrations-new-${scheme}`, async (page) => {
      await page.getByRole("button", { name: "Connect a service", exact: true }).click();
      await page.getByRole("listbox", { name: "Services" }).waitFor({ timeout: 5_000 });
    });
    // Its box (#1505), narrowed to one that Enter would take; with nothing
    // found; and with a service chosen.
    await run(ctx, "/admin/integrations?add=1", `admin-integrations-find-${scheme}`, async (page) => {
      await page.getByRole("combobox", { name: "Service" }).fill("media server");
      await page.getByRole("option", { name: /^Jellyfin/ }).waitFor({ timeout: 5_000 });
    });
    await run(ctx, "/admin/integrations?add=1", `admin-integrations-none-${scheme}`, async (page) => {
      await page.getByRole("combobox", { name: "Service" }).fill("Grocy");
      await page.getByRole("link", { name: /^Ask for it/ }).waitFor({ timeout: 5_000 });
    });
    await run(ctx, "/admin/integrations?add=jellyfin", `admin-integrations-chosen-${scheme}`, async (page) => {
      await page.getByRole("region", { name: "Connect a service" }).getByLabel("URL").waitFor({ timeout: 5_000 });
    });
    // The Themes gallery with a tile's editor open (#587), at two of its
    // sections, and a new theme's blank one.
    await run(ctx, "/admin/themes", `admin-themes-editor-${scheme}`, async (page) => {
      await page.getByRole("button", { name: "Edit Mariana", exact: true }).click();
      await page.locator("[data-inplace-editor]").waitFor({ timeout: 5_000 });
    });
    await run(ctx, "/admin/themes", `admin-themes-gallery-${scheme}`, async (page) => {
      await page.getByRole("button", { name: "Edit Outrun", exact: true }).click();
      await page.locator("[data-inplace-editor]").getByRole("tab", { name: /^Gallery/ }).click();
    });
    await run(ctx, "/admin/themes", `admin-themes-new-${scheme}`, async (page) => {
      await page.getByRole("button", { name: "New theme", exact: true }).click();
      await page.getByRole("region", { name: "New theme" }).getByRole("tab", { name: /^Fine-tune/ }).click();
    });
    // Its icons (#832), its own, which nothing keeps until it's added.
    await run(ctx, "/admin/themes", `admin-themes-icons-${scheme}`, async (page) => {
      await page.getByRole("button", { name: "New theme", exact: true }).click();
      const editor = page.getByRole("region", { name: "New theme" });
      await editor.getByRole("tab", { name: /^Icons/ }).click();
      await editor.getByRole("button", { name: "Its own", exact: true }).click();
      await editor.getByRole("img", { name: "Four icons as the light look draws them" }).waitFor({ timeout: 5_000 });
    });
    // Boards & widgets with a widget's editor open (#588), at each of its
    // sections; the board's settings; and the Add widget menu.
    await run(ctx, "/admin/boards?edit=apps", `admin-boards-editor-${scheme}`, async (page) => {
      await page.locator("[data-inplace-editor]").getByText("Card title").waitFor({ timeout: 5_000 });
    });
    await run(ctx, "/admin/boards", `admin-boards-placement-${scheme}`, async (page) => {
      await page.locator("[data-block]").first().click();
      await page.locator("[data-inplace-editor]").getByRole("tab", { name: /^Placement/ }).click();
    });
    await run(ctx, "/admin/boards?board=infra", `admin-boards-settings-${scheme}`, async (page) => {
      await page.getByRole("button", { name: "Board settings", exact: true }).click();
      await page.getByRole("region", { name: "Infra board settings" }).waitFor({ timeout: 5_000 });
    });
    await run(ctx, "/admin/boards", `admin-boards-add-${scheme}`, async (page) => {
      await page.getByRole("button", { name: "Add widget", exact: true }).click();
      await page.getByRole("menu").waitFor({ timeout: 5_000 });
    });
    if (scheme === "light") await inPlaceEditor(ctx);
    if (scheme === "light") await integrationsGrid(ctx);
    if (scheme === "light") await themesGallery(ctx);
    if (scheme === "light") await boardsPage(ctx);
    await adminNarrow(scheme, run);
    // Where setup ends (#687): the dashboard, with its note.
    await run(ctx, "/?setup=done", `setup-done-${scheme}`, async (page) => {
      await page.locator("[data-setup-done]").waitFor({ timeout: 5_000 });
    });
    // It stays until Got it (#761): back on the home page it's still there,
    // and once dismissed it's gone, here and for the pages after this.
    {
      const page = await ctx.newPage();
      await page.goto(base + "/");
      const note = page.locator("[data-setup-done]");
      if (!(await note.waitFor({ timeout: 5_000 }).then(() => true, () => false)))
        failures.push(`/ (${scheme}): the setup note went before its Got it`);
      else {
        await note.getByRole("button", { name: "Got it" }).click();
        await page.reload();
        await page.waitForLoadState("load");
        await page.waitForTimeout(500);
        if (await note.count()) failures.push(`/ (${scheme}): the setup note came back after its Got it`);
      }
      await page.close();
    }
    // The editor with a card selected (#313): its floating toolbar and
    // handles, audited too.
    await run(ctx, "/?edit=1", `editor-selected-${scheme}`, async (page) => {
      await page.locator("[data-widget-id]").nth(1).click();
      await page.getByRole("toolbar", { name: /controls$/ }).waitFor({ timeout: 5_000 });
    });
    // A phone's view of the board (#828), a card in it selected.
    await run(ctx, "/?edit=1", `editor-phone-${scheme}`, async (page) => {
      await page.getByRole("button", { name: "Phone", exact: true }).click();
      await page.locator("[data-phone-view] > [data-widget-id]").nth(1).click();
      await page.getByRole("button", { name: "Hide on phones" }).waitFor({ timeout: 5_000 });
    });
    // A widget's settings open beside the page (#303), straight from a link
    // that names it; and the add-widget palette.
    await run(ctx, "/?edit=1&configure=apps", `editor-panel-${scheme}`, async (page) => {
      await page.locator("[data-widget-panel]").getByText("Card title").waitFor({ timeout: 10_000 });
    });
    await run(ctx, "/?edit=1", `editor-palette-${scheme}`, async (page) => {
      await page.getByRole("button", { name: "Add widget" }).click();
      await page.getByRole("dialog", { name: "Add a widget" }).waitFor({ timeout: 5_000 });
    });
    // Removing a widget and changing or deleting a board from the editor
    // (#318): the panel's Remove confirmation and the open board menu, left
    // unconfirmed.
    await run(ctx, "/?edit=1&configure=apps", `editor-remove-${scheme}`, async (page) => {
      await page.locator("[data-widget-panel]").getByRole("button", { name: "Remove widget" }).click();
      await page.getByRole("alertdialog").waitFor({ timeout: 5_000 });
    });
    await run(ctx, "/?edit=1", `editor-boards-${scheme}`, async (page) => {
      await page.getByRole("button", { name: /^Board:/ }).click();
      const menu = page.getByRole("dialog", { name: "Boards" });
      await menu.getByLabel("Who can open this board").waitFor({ timeout: 5_000 });
      await menu.getByRole("button", { name: "Delete this board" }).waitFor({ timeout: 5_000 });
    });
    if (scheme === "light") {
      await apiWidgetTest(ctx);
      await sharedList(ctx);
      await embeddedPages();
      await editorTray(ctx);
      await editorScroll(ctx);
      await phoneLayout(ctx);
      await sizedCells(ctx);
      await lowCards(ctx);
      await monthCard(ctx);
    }
    await ctx.close();
  }
}

function shardOf(names, { index, count }) {
  const load = Array(count).fill(0);
  const mine = new Set();
  const order = names.map((name, i) => ({ name, i, s: UNIT_SECONDS[name] ?? 60 })).sort((a, b) => b.s - a.s || a.i - b.i);
  for (const u of order) {
    const to = load.indexOf(Math.min(...load));
    load[to] += u.s;
    if (to === index - 1) mine.add(u.name);
  }
  return mine;
}

// Runs the shards side by side, each its own process with its own server,
// and passes each line on with its shard in front. Its exit code: 0 when
// every shard passed.
async function runShards(count) {
  const started = Date.now();
  console.log(`Smoke test in ${count} shards (SMOKE_SHARDS=1 runs it in one)`);
  const codes = await Promise.all(
    Array.from({ length: count }, (_, i) => {
      const tag = `[${i + 1}/${count}]`;
      const child = spawn(process.execPath, [...process.execArgv, import.meta.filename], {
        env: { ...process.env, SMOKE_SHARD: `${i + 1}/${count}`, SMOKE_ASSEMBLED: "1" },
        stdio: ["ignore", "pipe", "pipe"],
      });
      for (const [stream, out] of [[child.stdout, process.stdout], [child.stderr, process.stderr]]) {
        let rest = "";
        stream.setEncoding("utf8");
        stream.on("data", (chunk) => {
          const lines = (rest + chunk).split("\n");
          rest = lines.pop();
          for (const line of lines) out.write(`${tag} ${line}\n`);
        });
        stream.on("end", () => rest && out.write(`${tag} ${rest}\n`));
      }
      return new Promise((resolve) => child.on("close", (code) => resolve(code ?? 1)));
    })
  );
  const failed = codes.map((c, i) => (c === 0 ? null : i + 1)).filter(Boolean);
  const took = `${Math.round((Date.now() - started) / 1000)}s`;
  if (failed.length) console.error(`\nSmoke test failed in shard${failed.length > 1 ? "s" : ""} ${failed.join(", ")} of ${count} (${took}); each shard's failures are listed above.`);
  else console.log(`\nSmoke test passed in ${count} shards (${took}); screenshots in ${path.relative(ROOT, OUT) || OUT}`);
  return failed.length ? 1 : 0;
}

// Every built-in theme and palette, in both schemes, on the home page (#322):
// the axe audit otherwise only ever sees the default colors, so a look whose
// secondary text or accent button fell under 4.5:1 shipped unseen. Each look
// is applied the way a visitor's choice is — through localStorage, read by the
// no-flash script — which also proves that script runs in the production
// build: it marks <html data-theme-boot>, and a serialization slip in
// lib/theme-paint.ts would otherwise die silently in its try/catch (#325).
// A pack's wallpaper and fonts are seeded the way applying the pack stores
// them, so a bundled background is fetched and audited and a pack's font is
// the one on the page (#348), its headings' too (#826). The designs no pack
// wears are audited on the stock colors (#834). Then every scene no
// pack showcases is rendered once, a few cards with a look of their own
// (#831) are audited over the busiest of them, the quietest text is read by
// its pixels where a scene glows behind it (#1273), and every canvas scene runs
// once at full motion, since the matrix stills everything and the animation
// loops would otherwise never run in CI. Last, the type settings at their
// extremes (#824): large text in the widest face, on a phone and a desktop,
// and small text, on a few pages.
// lib/theme.ts imports nothing, so Node loads it as-is (type stripping).
async function themeMatrixPhase(run) {
  const { THEME_PACKS, BASE_THEMES, SCENES, DESIGNS } = await import("../lib/theme.ts");
  const worn = new Set(THEME_PACKS.flatMap((p) => [p.design, p.designLight ?? p.design]));
  const looks = [
    ...THEME_PACKS.map((p) => ({ ...p, kind: "theme" })),
    // The designs no theme wears (#834), on the stock colors.
    ...DESIGNS.filter((d) => !worn.has(d.id)).map((d) => ({ ...THEME_PACKS[0], name: d.name, design: d.id, kind: "design" })),
    ...BASE_THEMES.map((p) => ({ ...p, design: "glass", scene: "aurora", kind: "palette" })),
  ];
  // One look on the home page (or `at` another), stored as a visitor's
  // choice of it would be, with whatever else `stored` holds. `picture`: what
  // an uploaded wallpaper's address answers with.
  const render = async (look, scheme, shot, { motion = "reduce", before, at = "/", device, stored, picture } = {}) => {
    const ctx = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      ...device,
      colorScheme: scheme,
      reducedMotion: motion,
    });
    const entries = {
      "ctrlcenter:theme": scheme,
      "ctrlcenter:activeTheme": JSON.stringify({ dark: look.dark, light: look.light }),
      "ctrlcenter:design": JSON.stringify({ dark: look.design, light: look.designLight ?? look.design }),
      "ctrlcenter:scene": JSON.stringify({ dark: look.scene, light: look.sceneLight ?? look.scene }),
    };
    if (look.wallpaper || look.wallpaperLight) {
      entries["ctrlcenter:wallpaper"] = JSON.stringify({
        dark: look.wallpaper ?? null,
        light: look.wallpaperLight ?? look.wallpaper ?? null,
      });
    }
    if (look.intensity !== undefined) {
      const fx = { intensity: look.intensity, motion: "normal" };
      entries["ctrlcenter:scene-fx"] = JSON.stringify({ dark: fx, light: fx });
    }
    if (look.font) entries["ctrlcenter:font"] = JSON.stringify({ dark: look.font, light: look.font });
    if (look.headingFont) entries["ctrlcenter:heading"] = JSON.stringify({ dark: look.headingFont, light: look.headingFont });
    if (look.density) entries["ctrlcenter:density"] = JSON.stringify({ dark: look.density, light: look.density });
    Object.assign(entries, stored);
    await ctx.addInitScript((entries) => {
      for (const [k, v] of Object.entries(entries)) localStorage.setItem(k, v);
    }, entries);
    if (picture) await ctx.route("**/uploads/smoke-wall.svg", (route) => route.fulfill({ contentType: "image/svg+xml", body: picture }));
    let booted = false;
    await run(ctx, at, shot, async (page) => {
      if (before) await before(page);
      booted = await page.evaluate(
        () => document.documentElement.getAttribute("data-theme-boot") === "1"
      );
    });
    if (!booted) failures.push(`${at} (${shot}): the no-flash theme script didn't run`);
    await ctx.close();
  };

  // Three at a time: each look is a browser context of its own, and a page
  // spends most of its time waiting for its requests to go quiet, so the 36
  // palettes (#835) take less than the 21 did one by one, checked as before.
  const queue = looks.flatMap((look) => {
    const slug = look.name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    return ["dark", "light"].map((scheme) => [look, scheme, `${look.kind}-${slug}-${scheme}`]);
  });
  // A look that can't be loaded stops its worker, and is named: with three at
  // once, the last line printed doesn't say which it was.
  const gaveUp = [];
  const worker = async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      try {
        await render(...next);
      } catch (err) {
        gaveUp.push(`${next[2]}: ${String(err?.message ?? err).split("\n")[0]}`);
        return;
      }
    }
  };
  // All three to their end, so none is still at work on the browser when the
  // next unit starts.
  await Promise.all([worker(), worker(), worker()]);
  if (gaveUp.length) throw new Error(gaveUp.join("; "));
  console.log(`ok    ${looks.length} built-in looks audited in both schemes`);

  // The scenes no theme showcases, once each on the stock look (dark), so a
  // scene that throws in its effect or breaks the page is seen by CI.
  const shown = new Set(THEME_PACKS.flatMap((p) => [p.scene, p.sceneLight ?? p.scene]));
  const unshown = SCENES.filter((s) => !shown.has(s.id));
  for (const s of unshown) {
    await render({ ...THEME_PACKS[0], scene: s.id }, "dark", `scene-${s.id}-dark`);
  }
  console.log(`ok    ${unshown.length} scenes no theme uses rendered`);

  // Cards with a look of their own (#831) over the busiest scene, Horizon's
  // striped sun, on a design whose cards are solid and one that draws the
  // accent on every card. A card with no fill has the scene behind it and
  // the page's color around what's in it, and the card next to it is as the
  // theme has it.
  const busy = ["Terminal", "Default"].map((name) => ({ ...THEME_PACKS.find((p) => p.name === name), scene: "horizon", sceneLight: "horizon" }));
  for (const [i, look] of busy.entries()) {
    const scheme = i ? "light" : "dark";
    const shot = `card-looks-${look.design}-${scheme}`;
    await render(look, scheme, shot, {
      at: "/b/looks",
      before: async (page) => {
        const wrong = await page.evaluate(() => {
          const card = (heading) => [...document.querySelectorAll("h2")].find((h) => h.textContent === heading)?.closest("section")?.querySelector(".glass-card");
          const [bare, plain] = [card("Bare"), card("Parking")];
          if (!bare || !plain) return ["the cards aren't there"];
          const accent = (el) => getComputedStyle(el).getPropertyValue("--accent-from").trim();
          const clear = (el) => /^rgba\(.*, 0\)$|\/ 0\)$/.test(getComputedStyle(el).backgroundColor);
          return [
            clear(bare) || `the card with no fill is ${getComputedStyle(bare).backgroundColor}`,
            getComputedStyle(bare).filter.includes("drop-shadow") || "nothing is behind the words of the card with no fill",
            getComputedStyle(plain).filter === "none" || "the card without a look has the backing of one with no fill",
            accent(plain) === accent(document.documentElement) || "a card's accent reached the card after it",
            accent(bare) !== accent(plain) || "the card with an accent has the page's",
            // Its contents start where its heading does, with no box to keep clear of.
            Math.abs(bare.querySelector(".card-scroll > div").getBoundingClientRect().left - bare.closest("section").getBoundingClientRect().left) < 2 || "the card with no fill and no border still keeps clear of its edges",
          ].filter((x) => x !== true);
        });
        for (const w of wrong) failures.push(`/b/looks (${shot}): ${w}`);
      },
    });
  }
  console.log("ok    cards with a look of their own audited over a busy scene");

  // Quiet text on a card, read off the screen (#1273): axe can't see what a
  // scene puts behind a see-through card, so "62% humidity" was 3.65:1 over
  // Aurora in Moss and the audits passed. Over the default scene in the look
  // with the least room for it, and in the designs that let the most through
  // over the two brightest scenes.
  const quiet = [
    ["Moss", "dark"],
    ["Moss", "light"],
    ["Default", "dark", { scene: "nebula" }],
    ["Frostbite", "dark", { scene: "horizon" }],
    ["Daybreak", "dark"],
    ["Default", "light", { design: "aero", scene: "horizon" }],
  ];
  for (const [name, scheme, over = {}] of quiet) {
    const own = [...THEME_PACKS, ...BASE_THEMES].find((p) => p.name === name);
    if (!own) throw new Error(`no theme or palette is called ${name} any more: have quiet text read in another`);
    const look = { design: "glass", scene: "aurora", ...own, ...over, ...(over.scene && { sceneLight: over.scene }), ...(over.design && { designLight: over.design }) };
    const shot = `quiet-${name.toLowerCase()}-${look.design}-${look.scene}-${scheme}`;
    await render(look, scheme, shot, {
      before: async (page) => {
        const { read, faint } = await quietText(page);
        if (read < 5) failures.push(`/ (${shot}): only ${read} pieces of quiet text on its cards, so their contrast wasn't read`);
        for (const f of faint) failures.push(`/ (${shot}): "${f.text}" is ${f.ratio.toFixed(2)}:1 on what's behind it, under 4.5:1`);
        // Words in a status's color (#1351), of which this board has none:
        // each color's put on every card, near its middle and its end.
        await page.evaluate(() => {
          for (const card of document.querySelectorAll("main .glass-card")) {
            // Its own words are read already, and would be behind these.
            for (const own of card.children) own.style.visibility = "hidden";
            for (const [i, k] of ["down", "up", "warning", "info"].entries()) {
              for (const x of [30, 70]) {
                const word = document.createElement("span");
                word.className = `text-status-${k} text-xs`;
                word.textContent = `${k} ${x}`;
                word.style.cssText = `position:absolute;left:${x}%;top:${4 + i * 16}px`;
                card.append(word);
              }
            }
          }
        });
        const words = await pageText(page, 3, '.glass-card > [class*="text-status-"]');
        if (words.read < 8) failures.push(`/ (${shot}): only ${words.read} status words read`);
        for (const f of words.faint) failures.push(`/ (${shot}): the status word "${f.text}" is ${f.ratio.toFixed(2)}:1 on what's around its letters, under 4.5:1`);
      },
    });
  }
  console.log(`ok    quiet text and status words read off the screen in ${quiet.length} looks`);

  // Words set straight on the page, with no card behind them (#1318, #1323):
  // a board's name and the headings, over a wallpaper of small patches of
  // black, white and strong colors, and a phone's over the two brightest
  // scenes, scrolled past what's bright in them.
  const PATCHES =
    ".wallpaper-layer{background:conic-gradient(#000 25%,#fff 0 50%,#e11 0 75%,#fd0 0) 0 0/36px 36px!important}";
  const bare = [
    ["wallpaper", "dark", { scene: "none", wallpaper: { src: "/backgrounds/linen.svg", blur: 0, dim: 0, fit: "cover" } }],
    ["wallpaper", "light", { scene: "none", wallpaper: { src: "/backgrounds/linen.svg", blur: 0, dim: 0, fit: "cover" } }],
    ["horizon-phone", "dark", { scene: "horizon" }, true],
    ["nebula-phone", "dark", { scene: "nebula" }, true],
  ];
  for (const [name, scheme, over, phone] of bare) {
    const shot = `on-page-${name}-${scheme}`;
    await render({ ...THEME_PACKS[0], ...over }, scheme, shot, {
      ...(phone && { device: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } }),
      before: async (page) => {
        if (over.wallpaper) await page.addStyleTag({ content: PATCHES });
        const { read, faint } = await pageText(page, phone ? 6 : 4);
        if (read < 3) failures.push(`/ (${shot}): only ${read} pieces of text set on the page, so their contrast wasn't read`);
        for (const f of faint) failures.push(`/ (${shot}): "${f.text}" is ${f.ratio.toFixed(2)}:1 on what's around its letters, under ${f.needs}:1`);
      },
    });
  }
  console.log(`ok    words set on the page read off the screen in ${bare.length} looks`);

  // A bright picture for a wallpaper (#1367), which the page looks at once and
  // dims behind its cards as far as reading asks: the quiet text on them, the
  // chips and buttons set on the page, and the words set there, in both
  // schemes, and in a design whose cards have no frost. The picture is large
  // blocks of black, white and strong colors with smaller ones over them.
  // Status and Media are read so where they have something on them.
  const pages = [
    ["/", "glass", "dark"],
    ["/", "glass", "light"],
    ["/", "minimal", "dark"],
    ["/calendar", "glass", "dark"],
    ["/calendar", "glass", "light"],
    ["/help", "glass", "dark"],
    ["/help", "sketch", "light"],
    ["/help/getting-around", "glass", "dark"],
    ["/help/getting-around", "glass", "light"],
  ];
  for (const [at, design, scheme] of pages) {
    const shot = `wall-${at.slice(1).replace("/", "-") || "home"}-${design}-${scheme}`;
    const topic = at.startsWith("/help/");
    await render({ ...THEME_PACKS[0], design, designLight: design, scene: "none", sceneLight: "none", wallpaper: wallpaper() }, scheme, shot, {
      at,
      picture: wallPicture(),
      before: (page) =>
        readOverWall(page, `${at} (${shot})`, {
          ...(topic && { quiet: '.page-sheet [class*="text-ink-"]' }),
          controls: at === "/calendar" ? 4 : 0,
          words: at === "/" ? 0 : 2,
        }),
    });
  }
  console.log(`ok    words over a bright wallpaper read off the screen on ${pages.length} pages`);

  // Every canvas scene at full motion on the stock look, each left to draw
  // for a moment, so a throw inside its requestAnimationFrame loop surfaces
  // as a page error — the renders above still every scene, so this is the
  // only place those loops run in CI. The list comes from the components
  // themselves: every scene file that calls requestAnimationFrame, named
  // after its id, so a new canvas scene is covered without being listed
  // anywhere (about two seconds each). A scene's unit test sits beside it
  // and may stub requestAnimationFrame; it isn't a scene.
  const scenesDir = path.join(ROOT, "components", "scenes");
  const canvas = fs
    .readdirSync(scenesDir)
    .filter((f) => f.endsWith(".tsx") && !f.endsWith(".test.tsx"))
    .filter((f) => fs.readFileSync(path.join(scenesDir, f), "utf8").includes("requestAnimationFrame"))
    .map((f) => ({ file: f, id: f.slice(0, -".tsx".length).toLowerCase() }));
  const ids = new Set(SCENES.map((s) => s.id));
  let moved = 0;
  for (const { file, id } of canvas) {
    if (!ids.has(id)) {
      failures.push(`components/scenes/${file}: calls requestAnimationFrame but is not named after a scene id, so its loop can't be rendered at full motion`);
      continue;
    }
    await render({ ...THEME_PACKS[0], scene: id }, "dark", `motion-${id}-dark`, {
      motion: "no-preference",
      before: (page) => page.waitForTimeout(400),
    });
    moved++;
  }
  if (moved === 0) failures.push("no canvas scene was rendered at full motion");
  console.log(`ok    ${moved} canvas scenes rendered at full motion`);

  // The type settings at their extremes (#824), on the stock look in both
  // schemes. Large text in the widest face there is (Orbitron, made for
  // headings) for the text, the headings and the numbers, the headings
  // bold, set wide and in small capitals: on a phone, where it must not
  // scroll sideways, and on a desktop. And small text, where less of the
  // page counts as large text for its contrast. A few pages each, audited
  // as every page is; the settings are a visitor's stored choice, so this
  // is also the no-flash script reading them in the production build.
  const wide = { textSize: "large", headingWeight: "bold", headingSpacing: "wide", headingCase: "smallcaps", numberFont: "orbitron" };
  const typeOf = (type, font) => ({
    "ctrlcenter:typography": JSON.stringify({ dark: type, light: type }),
    ...(font ? { "ctrlcenter:font": JSON.stringify({ dark: font, light: font }), "ctrlcenter:heading": JSON.stringify({ dark: font, light: font }) } : {}),
  });
  const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
  const set = (shot, at, size, phone) => async (page) => {
    const on = await page.evaluate(() => document.documentElement.style.getPropertyValue("--text-size"));
    if (on !== size) failures.push(`${at} (${shot}): the text size on the page is "${on}", not ${size}`);
    if (!phone) return;
    const spill = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    if (spill > 0) failures.push(`${at} (${shot}): at ${phone}px, with large text in a wide face, the page scrolls ${spill}px sideways`);
    // The two places sized to what fits, which hold at large text: the
    // header card's weather and clock stay inside it, and the bar's labels
    // on one line (a second lifts the bar over the page's last row).
    const fit = await page.evaluate(() => {
      const out = [];
      const row = document.querySelector(".type-fit");
      const card = row?.closest(".glass-card")?.getBoundingClientRect();
      for (const el of row?.querySelectorAll("p, span") ?? []) {
        if (el.children.length || !el.textContent.trim()) continue;
        const range = document.createRange();
        range.selectNodeContents(el);
        const r = range.getBoundingClientRect();
        if (r.width && (r.right > card.right + 1 || r.left < card.left - 1)) out.push(`"${el.textContent.trim()}" runs past the header card`);
      }
      // No card is wider than the page's column. Its edge can pass the
      // others' and still stop at the screen's, where nothing scrolls: the
      // calendar's top cards did, by a few pixels more or less of a font.
      const main = document.querySelector("main");
      const edge = main.getBoundingClientRect().right - parseFloat(getComputedStyle(main).paddingRight);
      const scrolls = (el) => {
        for (let up = el.parentElement; up && up !== main; up = up.parentElement) if (getComputedStyle(up).overflowX !== "visible") return true;
        return false;
      };
      for (const el of main.querySelectorAll(".glass-card")) {
        const over = Math.round(el.getBoundingClientRect().right - edge);
        if (over > 1 && !scrolls(el)) out.push(`a card is ${over}px wider than the page's column ("${el.innerText.trim().replace(/\s+/g, " ").slice(0, 40)}")`);
      }
      const tabs = [...document.querySelectorAll("[data-bottom-bar] a, [data-bottom-bar] button")].map((el) => el.getBoundingClientRect().height);
      if (tabs.some((h) => h > 57)) out.push(`the bar's tabs are ${Math.round(Math.max(...tabs))}px tall, a label on two lines`);
      return { out, row: Boolean(row), tabs: tabs.length };
    });
    for (const f of fit.out) failures.push(`${at} (${shot}): at ${phone}px, with large text in a wide face, ${f}`);
    if (at === "/" && !fit.row) failures.push(`${at} (${shot}): the header card's row wasn't found, so nothing checked that it fits`);
    if (!fit.tabs) failures.push(`${at} (${shot}): the phone's bar wasn't found, so nothing checked its labels`);
  };
  const stock = THEME_PACKS[0];
  let typed = 0;
  for (const scheme of ["dark", "light"]) {
    for (const [at, name] of [["/", "home"], ["/weather", "weather"], ["/calendar", "calendar"]]) {
      const shot = `type-large-phone-${name}-${scheme}`;
      await render(stock, scheme, shot, { at, device: PHONE, stored: typeOf(wide, "orbitron"), before: set(shot, at, "1.15", 390) });
      typed++;
    }
    if (scheme === "dark") {
      // A wider phone: the header card's figures step up to their full
      // size at 22rem, a 402px phone's card, and large text had no room
      // there, so the clock was cut from 402 to about 430px. It holds until
      // the card is 28rem, and the gap by the divider gives for the widest
      // font we ship, a monospaced one, which was cut there at any size.
      const wider = "type-large-phone402-home-dark";
      await render(stock, scheme, wider, {
        at: "/",
        device: { viewport: { width: 402, height: 874 }, isMobile: true, hasTouch: true },
        stored: typeOf(wide, "spacemono"),
        before: set(wider, "/", "1.15", 402),
      });
      typed++;
      // The reader's own text size, kept beside Motion's: it's used in
      // place of the theme's, and the no-flash script reads it.
      const own = "type-own-small-home-dark";
      await render(stock, scheme, own, { stored: { ...typeOf(wide, "orbitron"), "ctrlcenter:text-size": "small" }, before: set(own, "/", "0.9", false) });
      typed++;
    }
    for (const [at, name] of [["/", "home"], ["/calendar", "calendar"]]) {
      const shot = `type-large-${name}-${scheme}`;
      await render(stock, scheme, shot, { at, stored: typeOf(wide, "orbitron"), before: set(shot, at, "1.15", false) });
      typed++;
    }
    const shot = `type-small-home-${scheme}`;
    await render(stock, scheme, shot, { stored: typeOf({ textSize: "small", headingWeight: "light", headingCase: "normal" }), before: set(shot, "/", "0.9", false) });
    typed++;
  }
  console.log(`ok    ${typed} pages audited with the type settings at their extremes`);

  // Icon styles (#832) at their largest, in a shape, and with nothing behind
  // them: audited, and on a phone without a sideways scroll.
  let drawn = 0;
  const styled = (icons) => ({ "ctrlcenter:icons": JSON.stringify({ dark: icons, light: icons }) });
  const spill = (at, shot) => async (page) => {
    const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    if (over > 0) failures.push(`${at} (${shot}): with its icons large, the page scrolls ${over}px sideways`);
  };
  for (const scheme of ["dark", "light"]) {
    for (const [at, name, device, icons] of [
      ["/", "large-phone-home", PHONE, { color: "accent", shape: "squircle", size: "large" }],
      ["/", "bare-home", undefined, { color: "mono", shape: "none" }],
    ]) {
      const shot = `icons-${name}-${scheme}`;
      await render(stock, scheme, shot, { at, ...(device ? { device } : {}), stored: styled(icons), before: spill(at, shot) });
      drawn++;
    }
  }
  console.log(`ok    ${drawn} pages audited with their icons restyled`);
  await iconStyles();
}

// An icon drawn in a theme's two tones (#832) is an SVG filter over an
// image, whose colors come from custom properties: the part of the feature
// a browser is likeliest to do its own way, so it's looked at as pixels, in
// Chromium and in WebKit. An icon half white and half black stands in for
// an app's: on a dark page its white half takes the strong tone and its
// black half the soft one, and on a light page the other way about. Then the
// tones change on the page, as they do when a theme is put on, and the icon
// follows without a reload. Last, it's put in a card with an accent of its
// own (#831), whose tones it takes.
async function iconStyles() {
  const HALVES = "data:image/svg+xml," + encodeURIComponent("<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 20 20' width='20' height='20'><path fill='#fff' d='M0 0h10v20H0z'/><path fill='#000' d='M10 0h10v20H10z'/></svg>");
  for (const scheme of ["dark", "light"]) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, colorScheme: scheme, reducedMotion: "reduce", deviceScaleFactor: 2 });
    await ctx.addInitScript(() => {
      const icons = { color: "accent", shape: "circle" };
      localStorage.setItem("ctrlcenter:icons", JSON.stringify({ dark: icons, light: icons }));
    });
    const page = await ctx.newPage();
    try {
      await page.goto(`${base}/`);
      await page.locator("main .glass-card .icon-tile > .app-icon, main .glass-card .icon-tile > .app-letter").first().waitFor({ timeout: 10_000 });
      // A tile of its own, beside the page's: React keeps those.
      await page.evaluate(async (src) => {
        const img = Object.assign(new Image(), { src, className: "app-icon" });
        await img.decode();
        const tile = Object.assign(document.createElement("span"), { id: "halves", className: "icon-tile" });
        tile.style.cssText = "position: fixed; top: 200px; left: 200px; z-index: 99; --tile: 96px; --glyph: 48px";
        tile.append(img);
        document.body.append(tile);
      }, HALVES);
      const tile = page.locator("#halves");
      // The pixel in the middle of each half, and the tones it should be in.
      const read = async () => {
        const png = (await pictureOf(tile.locator("img"), { animations: "disabled" })).toString("base64");
        return page.evaluate(async (png) => {
          const img = new Image();
          img.src = `data:image/png;base64,${png}`;
          await img.decode();
          const c = Object.assign(document.createElement("canvas"), { width: img.width, height: img.height }).getContext("2d");
          c.drawImage(img, 0, 0);
          const at = (x) => [...c.getImageData(Math.round(img.width * x), Math.round(img.height / 2), 1, 1).data].slice(0, 3);
          const root = getComputedStyle(document.documentElement);
          const rgb = (name) => [1, 3, 5].map((i) => parseInt(root.getPropertyValue(name).trim().slice(i, i + 2), 16));
          return { white: at(0.25), black: at(0.75), strong: rgb("--icon-tone"), soft: rgb("--icon-tone-soft") };
        }, png);
      };
      const near = (a, b) => a.every((v, i) => Math.abs(v - b[i]) <= 6);
      const right = (s) => (scheme === "dark" ? near(s.white, s.strong) && near(s.black, s.soft) : near(s.black, s.strong) && near(s.white, s.soft));
      const first = await read();
      if (!right(first)) throw new Error(`the icon isn't in the theme's two tones: ${JSON.stringify(first)}`);
      // A large icon is half a pixel wide of whole ones: its last row of a
      // sharp screen's is there in its tones, as it is in its own colors.
      const lastRow = async (filter) => {
        await tile.evaluate((el, filter) => {
          // In a tile that starts it on a whole pixel.
          el.style.setProperty("--glyph", "32.5px");
          el.style.setProperty("--tile", "64.5px");
          el.firstChild.style.filter = filter;
        }, filter);
        const box = await tile.locator("img").boundingBox();
        const png = (await pictureOf(page, { animations: "disabled", clip: { x: box.x + 4, y: box.y, width: 4, height: 40 } })).toString("base64");
        return page.evaluate(async (png) => {
          const img = new Image();
          img.src = `data:image/png;base64,${png}`;
          await img.decode();
          const c = Object.assign(document.createElement("canvas"), { width: img.width, height: img.height }).getContext("2d");
          c.drawImage(img, 0, 0);
          const row = (y) => [...c.getImageData(4, y, 1, 1).data];
          const under = row(img.height - 1);
          let y = img.height - 1;
          while (y > 0 && row(y).every((v, i) => Math.abs(v - under[i]) <= 12)) y--;
          return y;
        }, png);
      };
      const [plain, toned] = [await lastRow("none"), await lastRow("")];
      if (toned !== plain) throw new Error(`a large icon is cut off in its tones: its last row is ${toned}, and ${plain} in its own colors`);
      await tile.evaluate((el) => {
        el.style.setProperty("--glyph", "48px");
        el.style.setProperty("--tile", "96px");
      });
      await page.evaluate(() => {
        document.documentElement.style.setProperty("--icon-tone", "#d02020");
        document.documentElement.style.setProperty("--icon-tone-soft", "#2060c0");
      });
      const then = await eventually(page, read, (s) => near(s.strong, [208, 32, 32]) && right(s), 5_000);
      if (!then.ok) throw new Error(`the icon kept its old tones when the page's changed: ${JSON.stringify(then.state)}`);
      await tile.evaluate((el) => {
        const card = Object.assign(document.createElement("div"), { className: "card-look look-accent-rose" });
        el.replaceWith(card);
        card.append(el);
      });
      const rose = await page.evaluate(() => {
        // As rgb(…), or as color(srgb …) where it's a mix.
        const flood = (part) => {
          const said = getComputedStyle(document.querySelector(`#icon-rose .tone-${part}`)).floodColor;
          const parts = said.match(/[\d.]+/g).slice(0, 3).map(Number);
          return said.startsWith("color(") ? parts.map((v) => v * 255) : parts;
        };
        return { white: flood("light"), black: flood("dark") };
      });
      const own = await eventually(page, read, (s) => near(s.white, rose.white) && near(s.black, rose.black), 5_000);
      if (!own.ok) throw new Error(`in a card with a rose accent, the icon isn't in its tones, ${JSON.stringify(rose)}: ${JSON.stringify(own.state)}`);
      console.log(`ok    / (icon tones, ${scheme}, ${BROWSER})`);
    } catch (e) {
      await page.screenshot({ path: path.join(OUT, `${BROWSER === "chromium" ? "" : `${BROWSER}-`}icon-tones-${scheme}.png`) }).catch(() => {});
      failures.push(`/ (icon tones, ${scheme}, ${BROWSER}): ${e instanceof Error ? e.message.split("\n")[0] : e}`);
    } finally {
      await ctx.close();
    }
  }
}

// The addresses the admin had before each subject got a page of its own
// (#584): the tabs and Settings sections of the one /admin page, and the
// Monitor. Old bookmarks, sent alerts and saved help pages still hold them,
// so each must lead to the page that took its place, a card's anchor included.
async function adminAddresses(ctx) {
  const page = await ctx.newPage();
  try {
    const wrong = [];
    for (const [from, to] of [
      ["/admin", ADMIN_HOME],
      ["/admin?tab=apps", "/admin/apps"],
      ["/admin?tab=nonsense", "/admin?tab=nonsense"],
      ["/admin?tab=bookmarks", "/admin/bookmarks"],
      ["/admin?tab=themes", "/admin/themes"],
      ["/admin?tab=settings", "/admin/general"],
      ["/admin?tab=settings&section=layout", "/admin/boards"],
      ["/admin?tab=settings&section=widgets", "/admin/boards"],
      ["/admin?tab=settings&section=monitoring", "/admin/checks"],
      ["/admin?tab=settings&section=announcements", "/admin/announcements"],
      ["/admin?tab=settings&section=security", "/admin/security"],
      ["/admin?tab=settings&section=users", "/admin/people"],
      ["/admin?tab=settings&section=integrations", "/admin/integrations"],
      ["/admin/monitor", "/admin/integrations"],
      ["/admin/monitor/sonarr-4k", "/admin/integrations/sonarr-4k"],
    ]) {
      await page.goto(base + from);
      const at = new URL(page.url());
      if (at.pathname + at.search + at.hash !== to) wrong.push(`${from} led to ${at.pathname + at.search + at.hash}, not ${to}`);
    }
    if (wrong.length) failures.push(`old admin addresses: ${wrong.join("; ")}`);
    else console.log("ok    the old admin addresses lead to the pages that replaced them");
    // A link from before the cards opened their own settings named a card by
    // its title: it lands on the page with that integration's settings open,
    // the anchor carried across the redirect (#586).
    await page.goto(`${base}/admin?tab=settings&section=integrations#settings-card-sonarr-4k`);
    await page.getByRole("region", { name: "Configure Sonarr 4K", exact: true }).waitFor({ timeout: 10_000 });
    if (new URL(page.url()).searchParams.get("edit") !== "sonarr-4k") wrong.push("an old card link didn't open that integration's settings");
    else console.log("ok    an old link to an integration's card opens its settings");
  } catch (e) {
    failures.push(`admin addresses: ${e instanceof Error ? e.message.split("\n")[0] : e}`);
  } finally {
    await page.close();
  }
}

// Opens a row's menu (RowMenu) and gives what in it can't be seen or clicked:
// lines behind something else (#845), under a phone's bars or off the screen
// (#846). Lines its own scrolling hides don't count.
async function menuOutOfReach(page, trigger) {
  await trigger.click();
  const menu = page.locator("[data-row-menu]");
  await menu.waitFor({ timeout: 5_000 });
  return menu.evaluate((el) => {
    const box = el.getBoundingClientRect();
    return [...el.querySelectorAll('[role="menuitem"]')]
      .filter((item) => {
        const b = item.getBoundingClientRect();
        const y = (b.top + b.bottom) / 2;
        if (y < box.top || y > box.bottom) return false;
        return [b.left + 6, (b.left + b.right) / 2, b.right - 6].some((x) => !el.contains(document.elementFromPoint(x, y)));
      })
      .map((item) => item.textContent);
  });
}

// The admin below 768px (#584): the sidebar gives way to a bar with a menu
// button, never stacking above the page, and nothing spills sideways. On an
// upright iPad the sidebar stays, so the site bar is the one bar over the
// page (#1085). Checked at a tablet's width and a phone's. Every
// page is laid out at both widths (#591); the dark scheme, whose colours the
// wide pass has already audited page for page, repeats the busiest few.
async function adminNarrow(scheme, run) {
  const every = [
    [ADMIN_HOME, "overview"],
    ...ADMIN_PAGES.map((id) => [`/admin/${id}`, id]),
  ];
  const pages = scheme === "light" ? every : every.filter(([, id]) => ["overview", "apps", "boards", "integrations"].includes(id));
  for (const [width, height, name, sidebar] of [
    [820, 1180, "tablet", true],
    [390, 844, "phone", false],
  ]) {
    const ctx = await browser.newContext({ viewport: { width, height }, colorScheme: scheme });
    await signIn(ctx);
    for (const [address, id] of pages) {
      await run(ctx, address, `admin-${id}-${name}-${scheme}`, async (page) => {
        const problems = await page.evaluate((sidebar) => {
          const out = [];
          const shown = (el) => !!el && getComputedStyle(el).display !== "none";
          if (sidebar) {
            if (!shown(document.querySelector("aside"))) out.push("the sidebar is missing");
            if (shown(document.querySelector("[data-admin-bar]"))) out.push("a second bar stacks under the site bar");
          } else {
            if (shown(document.querySelector("aside"))) out.push("the sidebar is showing");
            if (!shown(document.querySelector("[data-admin-bar]"))) out.push("the menu bar is missing");
          }
          const heading = document.querySelector("main h1")?.getBoundingClientRect();
          if (!heading || heading.top > window.innerHeight / 2) out.push("the page's heading isn't near the top");
          const spill = document.documentElement.scrollWidth - window.innerWidth;
          if (spill > 0) out.push(`the page is ${spill}px wider than the screen`);
          return out;
        }, sidebar);
        for (const p of problems) failures.push(`${address} at ${width}px: ${p}`);
      });
    }
    // On a phone the open editor is the page; wider, it sits in the list with
    // its sections across the top once it is narrow.
    await run(ctx, "/admin/apps", `admin-apps-editor-${name}-${scheme}`, async (page) => {
      await page.locator("[data-row-open]").first().click();
      const editor = page.locator("[data-inplace-editor]");
      await editor.waitFor({ timeout: 5_000 });
      const seen = await page.evaluate(() => {
        // On show: laid out, and more than the one pixel a heading kept
        // for screen readers alone takes.
        const shown = (el) => !!el && getComputedStyle(el).display !== "none" && el.getBoundingClientRect().height > 1;
        return {
          rows: [...document.querySelectorAll("[data-row]")].filter(shown).length,
          // The block the page's heading is in: on a phone it is clipped to
          // a pixel while an editor is open, the h1 kept for screen readers.
          heading: shown(document.querySelector("main h1")?.closest("[data-steps-aside]")),
          h1: !!document.querySelector("main h1"),
          spill: document.documentElement.scrollWidth - window.innerWidth,
        };
      });
      if (seen.spill > 0) failures.push(`/admin/apps editor at ${width}px: the page is ${seen.spill}px wider than the screen`);
      if (width < 640 && (seen.rows > 0 || seen.heading)) failures.push(`/admin/apps editor at ${width}px: the list still shows behind the editor`);
      if (width >= 640 && seen.rows === 0) failures.push(`/admin/apps editor at ${width}px: the other rows are gone`);
      if (!seen.h1) failures.push(`/admin/apps editor at ${width}px: the page has lost its heading`);
    });
    if (!sidebar) await run(ctx, "/admin/apps", `admin-menu-${name}-${scheme}`, async (page) => {
      await page.getByRole("button", { name: "Admin pages", exact: true }).click();
      const menu = page.getByRole("navigation", { name: "Admin" });
      await menu.getByRole("link", { name: "Backup" }).waitFor({ timeout: 5_000 });
      const box = await menu.boundingBox();
      if (!box || box.x < 0 || box.x + box.width > width) failures.push(`/admin/apps at ${width}px: the menu runs off the screen`);
    });
    // A menu opened from the last row, or from a button at the left, stays
    // where it can be tapped (#846).
    for (const [address, id, button] of [
      ["/admin/apps", "apps", /^More for /],
      ["/admin/boards", "boards", "Add widget"],
      ["/admin/themes", "themes", /^More for /],
    ]) {
      await run(ctx, address, `admin-${id}-rowmenu-${name}-${scheme}`, async (page) => {
        const lost = await menuOutOfReach(page, page.locator("main").getByRole("button", { name: button }).last());
        if (lost.length) failures.push(`${address} at ${width}px: its menu's ${lost.join(", ")} can't be reached`);
      });
    }
    // The site's search finds the admin's pages and settings (#669): "/"
    // puts the keyboard in the site bar's field on a tablet; on a phone the
    // bottom bar's Search opens it.
    await run(ctx, "/admin/apps", `admin-jump-${name}-${scheme}`, async (page) => {
      await page.locator("main h1").click();
      let field;
      if (width >= 768) {
        await page.keyboard.press("/");
        field = page.locator("[data-site-bar]").getByRole("combobox", { name: "Search apps, bookmarks, boards and pages" });
      } else {
        await page.getByRole("navigation", { name: "Main" }).getByRole("button", { name: "Search", exact: true }).click();
        field = page.getByRole("dialog", { name: "Search" }).getByRole("combobox", { name: "Search apps, bookmarks, boards and pages" });
      }
      await field.waitFor({ timeout: 5_000 });
      if (!(await field.evaluate((el) => el === document.activeElement))) failures.push(`/admin/apps at ${width}px: the keyboard isn't in the search field`);
      await page.keyboard.type("pass");
      await page.getByRole("option", { name: /^Passkeys/ }).waitFor({ timeout: 5_000 });
    });
    await ctx.close();
  }
  console.log(`ok    the admin folds its sidebar into a menu below 768px, on ${pages.length} page${pages.length === 1 ? "" : "s"} (${scheme})`);
}

// The in-place editor on /admin/apps, end to end (#585): a row opens into an
// editor with the keyboard in it and the address naming it; an edit saves by
// itself and is stored; Esc closes it, hands the focus back to the row and
// clears the address; and a new app is added at the end, the rows above it
// unmoved. Run in Chromium and in WebKit. The app it adds is deleted again.
async function inPlaceEditor(ctx) {
  const page = await ctx.newPage();
  const say = (what) => {
    throw new Error(what);
  };
  const rows = () => page.locator("[data-row-open]").evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")));
  const focusLabel = () => page.evaluate(() => document.activeElement?.getAttribute("aria-label") ?? null);
  try {
    await page.goto(`${base}/admin/apps`);
    const before = await rows();
    const row = before[0];
    if (!row) say("the apps list is empty");
    await page.getByRole("button", { name: row, exact: true }).click();
    const editor = page.getByRole("region", { name: row, exact: true });
    await editor.waitFor({ timeout: 5_000 });
    if (!(await editor.evaluate((el) => el.contains(document.activeElement)))) say("opening a row didn't move the focus into its editor");
    const id = new URL(page.url()).searchParams.get("edit");
    if (!id) say("the address doesn't name the open app");

    const stamp = `smoke ${Date.now() % 100000}`;
    await editor.getByRole("textbox", { name: "Subtitle", exact: true }).fill(stamp);
    await editor.getByRole("status").filter({ hasText: /^Saved$/ }).waitFor({ timeout: 10_000 });
    const stored = await (await ctx.request.get(`${base}/api/apps`)).json();
    if (stored.find((a) => a.id === id)?.subtitle !== stamp) say("the edit wasn't stored");

    // A reload reopens it (rule 9).
    await page.reload();
    await page.getByRole("region", { name: row, exact: true }).waitFor({ timeout: 10_000 });

    await page.keyboard.press("Escape");
    await page.getByRole("region", { name: row, exact: true }).waitFor({ state: "detached", timeout: 5_000 });
    if ((await focusLabel()) !== row) say(`closing left the focus on ${await focusLabel()}, not the row`);
    if (new URL(page.url()).searchParams.has("edit")) say("the address still names the app after closing");

    await page.getByRole("button", { name: "New app", exact: true }).click();
    const blank = page.getByRole("region", { name: "New app" });
    await blank.getByRole("textbox", { name: "Name", exact: true }).fill("Smoke added");
    await blank.getByRole("textbox", { name: "URL", exact: true }).fill("smoke-added.example.com");
    await blank.getByRole("button", { name: "Add app", exact: true }).click();
    await blank.waitFor({ state: "detached", timeout: 10_000 });
    const after = await rows();
    if (after.at(-1) !== "Edit Smoke added") say(`the new app is at ${after.indexOf("Edit Smoke added")}, not last`);
    if (after.slice(0, -1).join("|") !== before.join("|")) say("adding an app moved the rows above it");
    console.log(`ok    /admin/apps: a row edits in place, saves by itself, and a new app lands last (${BROWSER})`);
  } catch (e) {
    await page.screenshot({ path: path.join(OUT, `editor-failed-${BROWSER}.png`), fullPage: true }).catch(() => {});
    failures.push(`in-place editor (${BROWSER}): ${e instanceof Error ? e.message.split("\n")[0] : e}`);
  } finally {
    // Leave the list as the later phases expect it.
    try {
      const apps = await (await ctx.request.get(`${base}/api/apps`)).json();
      for (const a of apps.filter((x) => x.name === "Smoke added"))
        await ctx.request.delete(`${base}/api/apps/${a.id}`, { headers: { Origin: base } });
    } catch {}
    await page.close();
  }
}

// The Integrations grid (#586). A card's settings open under the row the card
// is in, across the whole grid, and the other cards keep their order: checked
// at one, two and three columns, which is as many as the admin's width holds.
// Then a change made there is stored.
async function integrationsGrid(ctx) {
  const columns = [];
  for (const width of [660, 1000, 1500]) {
    const page = await ctx.newPage();
    try {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`${base}/admin/integrations`);
      const before = await page.locator("[data-card]").evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")));
      if (before.length < 9) throw new Error(`only ${before.length} cards`);
      // The second card: with more than one column, it has a neighbour on
      // each side of its row.
      await page.locator("[data-card]").nth(1).getByRole("button", { name: /^Configure / }).click();
      await page.locator("[data-inplace-editor]").waitFor({ timeout: 5_000 });
      const seen = await page.evaluate(() => {
        const box = (el) => el.getBoundingClientRect();
        const cards = [...document.querySelectorAll("[data-card]")];
        const editor = box(document.querySelector("[data-inplace-editor]"));
        const grid = box(document.querySelector("[data-inplace-editor]").parentElement.parentElement);
        const opened = box(cards[1]);
        const tops = [...new Set(cards.map((c) => Math.round(box(c).top)))];
        // Reading order: by row, then left to right.
        const visual = [...cards]
          .sort((a, b) => Math.round(box(a).top) - Math.round(box(b).top) || box(a).left - box(b).left)
          .map((c) => c.getAttribute("aria-label"));
        return {
          columns: cards.filter((c) => Math.round(box(c).top) === tops[0]).length,
          order: visual,
          // Straight under the opened card's row, before any later row.
          under: editor.top >= opened.bottom - 1 && cards.every((c) => Math.round(box(c).top) === Math.round(opened.top) || box(c).bottom <= opened.top + 1 || box(c).top >= editor.bottom - 1),
          rowFull: cards.filter((c) => Math.round(box(c).top) === Math.round(opened.top)).length,
          wide: Math.abs(editor.width - grid.width) < 2,
        };
      });
      columns.push(seen.columns);
      const at = `/admin/integrations at ${width}px (${seen.columns} across)`;
      if (seen.order.join("|") !== before.join("|")) failures.push(`${at}: opening a card's settings changed the cards' order`);
      if (!seen.under) failures.push(`${at}: the settings aren't directly under the opened card's row`);
      if (seen.rowFull !== Math.min(seen.columns, before.length)) failures.push(`${at}: the opened card's row has ${seen.rowFull} cards, not ${seen.columns}`);
      if (!seen.wide) failures.push(`${at}: the settings don't span the grid`);
    } catch (e) {
      failures.push(`integrations grid at ${width}px: ${e instanceof Error ? e.message.split("\n")[0] : e}`);
    } finally {
      await page.close();
    }
  }
  if (new Set(columns).size < 3) failures.push(`integrations grid: only tried ${[...new Set(columns)].join(", ")} columns`);
  else console.log(`ok    a card's settings open under its own row at ${[...new Set(columns)].join(", ")} columns`);

  // Configure, change, close, and see the change stored. Undone at the end.
  const page = await ctx.newPage();
  try {
    await page.goto(`${base}/admin/integrations`);
    await page.getByRole("button", { name: "Configure Radarr", exact: true }).click();
    const editor = page.getByRole("region", { name: "Configure Radarr", exact: true });
    await editor.getByRole("textbox", { name: "Name", exact: true }).fill("Radarr HD");
    // The key is stored, and shown blank.
    const key = editor.getByRole("textbox", { name: /^API key/ });
    if ((await key.inputValue()) !== "") throw new Error("a stored key is shown in its field");
    await page.getByRole("region", { name: "Configure Radarr HD", exact: true }).getByRole("status").filter({ hasText: /^Saved$/ }).waitFor({ timeout: 10_000 });
    await page.keyboard.press("Escape");
    await page.locator("[data-inplace-editor]").waitFor({ state: "detached", timeout: 5_000 });
    await page.locator('[data-card][aria-label="Radarr HD"]').waitFor({ timeout: 10_000 });
    const config = await (await ctx.request.get(`${base}/api/config`)).json();
    if (config.integrations?.find((i) => i.id === "radarr")?.name !== "Radarr HD") throw new Error("the rename wasn't stored");
    // Saving a card's settings must leave its stored key alone: it still
    // answers.
    const live = await (await ctx.request.get(`${base}/api/monitor`)).json();
    const radarr = live.find((e) => e.id === "radarr");
    if (!radarr?.data || radarr.error) throw new Error(`Radarr stopped answering after its settings were saved: ${radarr?.error ?? "no data"}`);
    console.log("ok    /admin/integrations: a card's settings save by themselves and the card follows");
  } catch (e) {
    await page.screenshot({ path: path.join(OUT, "integrations-failed.png"), fullPage: true }).catch(() => {});
    failures.push(`integrations settings: ${e instanceof Error ? e.message.split("\n")[0] : e}`);
  } finally {
    await page.close();
    // Put the name back for the phases after this one. The export leaves a
    // key out, so the placeholder the admin's forms send goes in its place:
    // a blank would clear the stored key.
    try {
      const config = await (await ctx.request.get(`${base}/api/config`)).json();
      const radarr = config.integrations?.find((i) => i.id === "radarr");
      if (radarr && radarr.name !== "")
        await ctx.request.put(`${base}/api/integrations`, {
          headers: { Origin: base },
          data: { upsert: [{ ...radarr, name: "", apiKey: "\u2022".repeat(8) }] },
        });
    } catch {}
  }
}

// The Themes gallery (#587). A tile in each row opens its editor under that
// row, the tiles keeping their order; then a colour changed there is stored,
// and the gallery is put back as it was.
async function themesGallery(ctx) {
  const page = await ctx.newPage();
  try {
    await page.goto(`${base}/admin/themes`);
    const names = await page.locator("[data-card] [data-row-open]").evaluateAll((els) => els.map((e) => e.textContent));
    if (names.length < 12) throw new Error(`only ${names.length} themes`);
    const rows = await page.evaluate(() => {
      const tops = [...document.querySelectorAll("[data-card]")].map((c) => Math.round(c.getBoundingClientRect().top));
      // The index of the first tile in each row.
      return [...new Set(tops)].map((t) => tops.indexOf(t));
    });
    // The first tile's menu is over the tiles below it, not behind (#845).
    const lost = await menuOutOfReach(page, page.locator("[data-card]").first().locator('[aria-haspopup="menu"]'));
    if (lost.length) failures.push(`/admin/themes: the first tile's menu has ${lost.join(", ")} behind the other tiles`);
    else console.log("ok    /admin/themes: a tile's menu opens over the other tiles");
    await page.keyboard.press("Escape");

    for (const first of rows) {
      // The second tile of the row where there is one: it has a neighbour on
      // each side.
      const at = Math.min(first + 1, names.length - 1);
      await page.locator("[data-card]").nth(at).locator("[data-row-open]").click();
      await page.locator("[data-inplace-editor]").waitFor({ timeout: 5_000 });
      const seen = await page.evaluate((at) => {
        const box = (el) => el.getBoundingClientRect();
        const cards = [...document.querySelectorAll("[data-card]")];
        const editor = box(document.querySelector("[data-inplace-editor]"));
        const opened = box(cards[at]);
        const order = [...cards]
          .sort((a, b) => Math.round(box(a).top) - Math.round(box(b).top) || box(a).left - box(b).left)
          .map((c) => c.querySelector("[data-row-open]").textContent);
        return {
          order,
          under: editor.top >= opened.bottom - 1 && cards.every((c) => Math.round(box(c).top) === Math.round(opened.top) || box(c).bottom <= opened.top + 1 || box(c).top >= editor.bottom - 1),
        };
      }, at);
      if (seen.order.join("|") !== names.join("|")) failures.push(`/admin/themes: opening ${names[at]} changed the tiles' order`);
      if (!seen.under) failures.push(`/admin/themes: ${names[at]}'s editor isn't directly under its row`);
      await page.keyboard.press("Escape");
      await page.locator("[data-inplace-editor]").waitFor({ state: "detached", timeout: 5_000 });
    }
    console.log(`ok    /admin/themes: a tile in each of ${rows.length} rows opens its editor under that row`);

    await page.getByRole("button", { name: "Edit Mariana", exact: true }).click();
    const editor = page.getByRole("region", { name: "Edit Mariana", exact: true });
    // It opens on the look the page has (#1371).
    await editor.getByRole("group", { name: "Look being edited" }).getByRole("button", { name: "Dark", exact: false }).click();
    await editor.locator('input[type="color"]').first().fill("#123456");
    await editor.getByRole("status").filter({ hasText: /^Saved$/ }).waitFor({ timeout: 10_000 });
    await page.keyboard.press("Escape");
    await page.locator("[data-inplace-editor]").waitFor({ state: "detached", timeout: 5_000 });
    const config = await (await ctx.request.get(`${base}/api/config`)).json();
    const stored = config.themes?.find((t) => t.builtin === "Mariana");
    if (stored?.dark?.background !== "#123456") throw new Error("the colour wasn't stored");
    console.log("ok    /admin/themes: a colour changed in a tile's editor is stored");
  } catch (e) {
    await page.screenshot({ path: path.join(OUT, "themes-failed.png"), fullPage: true }).catch(() => {});
    failures.push(`themes gallery: ${e instanceof Error ? e.message.split("\n")[0] : e}`);
  } finally {
    await page.close();
    // The gallery as it shipped, for the phases after this one.
    await ctx.request.put(`${base}/api/themes`, { headers: { Origin: base }, data: [] }).catch(() => {});
  }
}

// Boards & widgets (#588). The picture of a board opens a widget's editor in
// its row; a width set there moves the picture and is stored with the board;
// a title typed there is stored as that one widget, and survives leaving for
// another board without waiting. Everything is put back at the end.
async function boardsPage(ctx) {
  const page = await ctx.newPage();
  const say = (what) => {
    throw new Error(what);
  };
  const config = async () => (await ctx.request.get(`${base}/api/config`)).json();
  const before = await config();
  const home = before.boards[0];
  try {
    await page.goto(`${base}/admin/boards`);
    const shown = home.layout.sections.filter((r) => !r.hidden).map((r) => r.widget);
    const blocks = await page.locator("[data-block]").evaluateAll((els) => els.map((e) => e.getAttribute("data-block")));
    if (blocks.join("|") !== shown.join("|")) say(`the picture shows ${blocks.join(", ")}, the board ${shown.join(", ")}`);
    const rows = await page.locator("[data-row]").evaluateAll((els) => els.map((e) => e.getAttribute("data-row")));
    if (rows.slice(0, shown.length).join("|") !== shown.join("|")) say("the rows aren't in the board's order");
    if (rows.length !== before.widgets.length) say(`${rows.length} rows for ${before.widgets.length} widgets`);

    // The picture opens the widget's editor, in its own row.
    await page.locator('[data-block="apps"]').click();
    const editor = page.locator("[data-inplace-editor]");
    await editor.waitFor({ timeout: 5_000 });
    if (new URL(page.url()).searchParams.get("edit") !== "apps") say("the address doesn't name the open widget");
    const placed = await page.evaluate((order) => {
      const at = order.indexOf("apps");
      const top = (sel) => document.querySelector(sel)?.getBoundingClientRect().top ?? null;
      const editorTop = top("[data-inplace-editor]");
      const prev = at > 0 ? top(`[data-row="${order[at - 1]}"]`) : -Infinity;
      const next = at < order.length - 1 ? top(`[data-row="${order[at + 1]}"]`) : Infinity;
      return prev < editorTop && editorTop < next;
    }, shown);
    if (!placed) say("the editor isn't where the widget's row was");

    // Its width: the picture follows at once, and the board stores it.
    const row = home.layout.sections.find((r) => r.widget === "apps");
    const to = (row?.span ?? 24) === 12 ? 24 : 12;
    await editor.getByRole("tab", { name: /^Placement/ }).click();
    await editor.getByRole("button", { name: to === 12 ? "Half" : "Full", exact: true }).click();
    const span = () => page.locator('[data-block="apps"]').evaluate((el) => el.style.gridColumn);
    if ((await span()) !== `span ${to} / span ${to}`) say(`the picture shows ${await span()} after the width changed`);
    const width = await eventually(
      page,
      async () => (await config()).boards[0].layout.sections.find((r) => r.widget === "apps")?.span,
      (stored) => stored === to,
      15_000
    );
    if (!width.ok) say(`the width wasn't stored (the board still has ${width.state})`);

    // Its title: stored as this one widget, and not lost by leaving for
    // another board before the pause is up.
    await editor.getByRole("tab", { name: /^Settings/ }).click();
    const stamp = `Smoke ${Date.now() % 100000}`;
    await editor.getByRole("textbox", { name: "Card title", exact: true }).fill(stamp);
    await page.getByRole("tab", { name: "Media", exact: true }).click();
    await page.locator("[data-inplace-editor]").waitFor({ state: "detached", timeout: 10_000 });
    if ((await page.getByRole("tab", { name: "Media", exact: true }).getAttribute("aria-selected")) !== "true") say("the page stayed on the board it was leaving");
    const after = await config();
    if (after.widgets.find((w) => w.id === "apps")?.title !== stamp) say("the title typed before leaving wasn't stored");
    if (after.widgets.length !== before.widgets.length) say("saving one widget changed how many there are");
    const media = before.boards.find((b) => b.id === "media").layout.sections.filter((r) => !r.hidden).map((r) => r.widget);
    const mediaBlocks = await page.locator("[data-block]").evaluateAll((els) => els.map((e) => e.getAttribute("data-block")));
    if (mediaBlocks.join("|") !== media.join("|")) say("the Media board shows another board's arrangement");
    console.log("ok    /admin/boards: a widget opens from the picture, its width and title are stored, and leaving saves first");
  } catch (e) {
    await page.screenshot({ path: path.join(OUT, "boards-failed.png"), fullPage: true }).catch(() => {});
    failures.push(`boards & widgets: ${e instanceof Error ? e.message.split("\n")[0] : e}`);
  } finally {
    await page.close();
    // The board and the widget as they were, for the phases after this one.
    await ctx.request
      .put(`${base}/api/boards/${home.id}/layout`, { headers: { Origin: base }, data: { sections: home.layout.sections } })
      .catch(() => {});
    const apps = before.widgets.find((w) => w.id === "apps");
    if (apps) await ctx.request.put(`${base}/api/widgets/apps`, { headers: { Origin: base }, data: apps }).catch(() => {});
  }
}

// The first-run setup (#304): with a fresh install's config swapped in, /admin
// leads to the setup (audited), and skipping it lands on the admin page for
// good. Signed in first, while the config still has apps.
async function setupPhase(run) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await signIn(ctx);
  fs.writeFileSync(configPath, "schemaVersion: 3\n", "utf8");
  await run(ctx, "/admin", "setup", async (page) => {
    await page.getByRole("heading", { name: "Set up CtrlCenter" }).waitFor({ timeout: 10_000 });
  });
  const page = await ctx.newPage();
  try {
    await page.goto(`${base}/admin`);
    await page.getByRole("button", { name: "Skip setup" }).click();
    await page.waitForURL((u) => u.pathname === ADMIN_HOME, { timeout: 10_000 });
    await page.goto(`${base}/admin`);
    if (new URL(page.url()).pathname !== ADMIN_HOME) throw new Error("the setup showed again after Skip");
    console.log("ok    a fresh install starts with the setup, and Skip ends it for good");
    await newInstallCalendar(run, ctx);
  } catch (e) {
    failures.push(`setup: ${e instanceof Error ? e.message.split("\n")[0] : e}`);
  } finally {
    await page.close();
    await ctx.close();
  }
}

// A new install's calendar page (#839): no calendar and no events, and
// still a page for a visitor, with today's date, the sun and the moon, on a
// wide screen and a phone. Its admin is offered a field to paste a
// calendar's address into, which puts the calendar on the page. `ctx` is
// the signed-in admin's, on the install setupPhase has just skipped the
// setup of. Each state is audited.
async function newInstallCalendar(run, ctx) {
  const found = failures.length;
  const bare = async (page, where) => {
    const main = page.locator("main");
    await main.locator("time[datetime]").first().waitFor({ timeout: 10_000 });
    const text = await main.innerText();
    for (const needed of ["Nothing on today.", "Sunrise", "Sunset", "lit"]) if (!text.includes(needed)) failures.push(`${where}: a new install's page doesn't say "${needed}"`);
    return text;
  };
  for (const scheme of ["light", "dark"]) {
    const guest = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: scheme });
    await run(guest, "/calendar", `calendar-new-visitor-${scheme}`, async (page) => {
      const text = await bare(page, "/calendar");
      if (text.includes("Add a calendar")) failures.push("/calendar: a visitor is offered to add a calendar");
      // The month, to look through, with nothing on it.
      await page.getByRole("group", { name: "Calendar view" }).getByRole("button", { name: "Month", exact: true, pressed: true }).waitFor({ timeout: 10_000 });
      if ((await page.locator("#calendar-views [data-calendar-day]:not([disabled])").count()) < 28) failures.push("/calendar: a new install's month isn't there");
    });
    await guest.close();
    const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, colorScheme: scheme });
    await run(phone, "/calendar", `phone-calendar-new-visitor-${scheme}`, async (page) => {
      await bare(page, "/calendar at 390px");
      await page.getByRole("group", { name: "Calendar view" }).getByRole("button", { name: "Agenda", exact: true, pressed: true }).waitFor({ timeout: 10_000 });
      const spill = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      if (spill > 0) failures.push(`/calendar at 390px, a new install: the page scrolls ${spill}px sideways`);
    });
    await phone.close();
  }
  // The admin adds a calendar on the page, by its address.
  const feed = fakeSources(fakeServices.base).calendar.ordinary;
  await run(ctx, "/calendar", "calendar-new-admin", async (page) => {
    await bare(page, "/calendar, the admin's");
    await page.getByRole("heading", { name: "Add a calendar" }).waitFor({ timeout: 5_000 });
  });
  await run(ctx, "/calendar", "calendar-new-admin-added", async (page) => {
    try {
      // Before it's added: the board it goes on, and who can open that.
      const card = page.locator("section", { has: page.getByRole("heading", { name: "Add a calendar" }) });
      const offered = await card.innerText();
      if (!offered.includes("It goes on Home, which everyone can open")) failures.push(`/calendar: the add card doesn't say the board a calendar goes on, and who can open it ("${offered.replace(/\s+/g, " ").slice(0, 200)}")`);
      await page.getByRole("textbox", { name: "Calendar address" }).fill(feed);
      await page.getByRole("button", { name: "Add calendar", exact: true }).click();
      await page.getByText("Added, as a Calendar card on").waitFor({ timeout: 15_000 });
      // The page is drawn again with the calendar's events on it.
      await page.locator("main").getByText("Bin day").first().waitFor({ timeout: 15_000 });
      const html = await page.content();
      if (html.includes(feed.replace("http://", ""))) failures.push("/calendar: the calendar's address reached the page");
    } catch (e) {
      const said = await page.getByRole("alert").allInnerTexts().catch(() => []);
      failures.push(`/calendar: adding a calendar from the page didn't work${said.length ? ` ("${said.join(" ")}")` : ""}: ${String(e?.message ?? e).split("\n")[0]}`);
    }
  });
  const stored = YAML.load(fs.readFileSync(configPath, "utf8"));
  if (!stored?.widgets?.some((w) => w.type === "calendar" && w.url)) failures.push("/calendar: the calendar added from the page isn't in config.yaml");
  if (failures.length === found) console.log("ok    a new install's calendar page: today, the sun and the moon with nothing on, on a wide screen and a phone; and its admin adds a calendar there by its address");
}

// The 2.x → 3.0 upgrade (#306): swap a 2.13 config in under the running
// server, as if a 2.13 install had just started 3.0. The first read migrates
// it: the pages render from the upgraded file, the 2.x file is kept as
// config.v2.bak.yaml, the file on disk is stamped 3, and the admin sees the
// upgrade banner (audited too).
async function upgradePhase(run) {
  // Without its own (fake) admin credential, so ADMIN_PASSWORD still signs in.
  const fixture = fs
    .readFileSync(path.join(ROOT, "lib", "__fixtures__", "config-2.13.yaml"), "utf8")
    .replace(/^auth:\n(?:[ \t].*\n?)*/m, "");
  fs.writeFileSync(configPath, fixture, "utf8");
  const guest = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await run(guest, "/", "upgraded-home");
  await guest.close();
  const backup = path.join(dataDir, "config.v2.bak.yaml");
  if (!fs.existsSync(backup) || fs.readFileSync(backup, "utf8") !== fixture)
    failures.push("upgrade: config.v2.bak.yaml is missing or isn't the 2.x file");
  const upgraded = YAML.load(fs.readFileSync(configPath, "utf8"));
  if (upgraded?.schemaVersion !== 3 || !Array.isArray(upgraded.boards) || !Array.isArray(upgraded.widgets))
    failures.push("upgrade: config.yaml wasn't saved in the 3.0 shape");
  else console.log("ok    a 2.13 config upgraded on first read, with its backup");
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await signIn(ctx);
  const r = await run(ctx, "/admin", "upgraded-admin", async (page) => {
    await page.getByRole("heading", { name: "Welcome to CtrlCenter 3.0" }).waitFor({ timeout: 5_000 });
  });
  if (!r.failures.length) console.log("ok    /admin shows the upgrade banner");
  await ctx.close();
}

// The status surfaces (#311): the example config has checks off (they'd reach
// the example apps' real hosts), so switch them on against local targets
// only, wait for each state to show up, and render where it surfaces, plus
// the monitoring settings with alerts set up.
async function statusPhase(run) {
  const closedPort = await freePort();
  const apps = [
    {
      id: "smoke-up",
      name: "Smoke Up",
      url: `${base}/api/health`,
      checkType: "json",
      jsonQuery: '$.status == "ok"',
    },
    { id: "smoke-down", name: "Smoke Down", url: `http://127.0.0.1:${closedPort}/`, checkType: "tcp" },
    // Down too, but inside a maintenance window (#293).
    { id: "smoke-maint", name: "Smoke Maint", url: `http://127.0.0.1:${closedPort}/`, checkType: "tcp" },
  ];
  const tlsPort = await startTlsServer();
  if (tlsPort) {
    apps.push({
      id: "smoke-warn",
      name: "Smoke Cert",
      url: `https://localhost:${tlsPort}/`,
      checkType: "tls",
    });
  } else {
    console.log("skip  certificate warning state (no openssl to mint a test certificate)");
  }
  const config = YAML.load(fs.readFileSync(configPath, "utf8"));
  config.settings.statusChecks = true;
  config.apps = [...config.apps.map((a) => ({ ...a, monitor: false })), ...apps];
  config.settings.statusAnnouncements = [
    {
      id: "smoke-window",
      kind: "maintenance",
      title: "Smoke maintenance",
      body: "Planned work on **Smoke Maint**.",
      apps: ["smoke-maint"],
    },
  ];
  // A board with the status card's list (#1227), wide with its history and
  // narrow without, and its line about one app that's up.
  config.widgets.push(
    { id: "smoke-list", type: "status", title: "Uptime", view: "list", range: "d7" },
    { id: "smoke-short", type: "status", view: "list", filter: { apps: ["smoke-up"] } },
    { id: "smoke-line", type: "status", title: "Health", filter: { apps: ["smoke-up"] } }
  );
  config.boards.push({
    id: "smoke-uptime",
    name: "Smoke uptime",
    visibility: "public",
    layout: { sections: [{ widget: "smoke-list", span: 12 }, { widget: "smoke-short", span: 6 }, { widget: "smoke-line", span: 6 }] },
  });
  // Alerts with every part of their settings card on show (#291), none able
  // to send: one channel is switched off, the other is missing its chat ID.
  config.settings.alerts = {
    ...config.settings.alerts,
    enabled: true,
    channels: [
      { id: "smoke-webhook", type: "webhook", enabled: false, url: `http://127.0.0.1:${closedPort}/` },
      // With quiet hours on, so the editor's third section shows them (#541).
      { id: "smoke-telegram", type: "telegram", name: "Phone", token: "smoke", apps: ["smoke-down"], quiet: { enabled: true } },
      // Switched off, for members' email to go through (#635).
      {
        id: "smoke-mail",
        type: "email",
        name: "Mail",
        enabled: false,
        smtp: { host: "127.0.0.1", port: closedPort, from: "home@example.com", to: "admin@example.com" },
      },
    ],
  };
  // Inbound webhooks with a service on, so the card shows its report
  // options and the open email preview (#347) for the audit in both schemes.
  config.settings.webhooks = { enabled: true, sonarr: { enabled: true, token: "smoke" } };
  // Members' notifications on (#635), and the admin's feed with one of each
  // kind in it, for the bell, the feed and the account section's audit.
  config.settings.alerts.members = { enabled: true, emailChannel: "smoke-mail" };
  const feedDir = path.join(path.dirname(configPath), "notifications");
  fs.mkdirSync(feedDir, { recursive: true });
  const feedAt = Date.now();
  fs.writeFileSync(
    path.join(feedDir, "admin.json"),
    JSON.stringify({
      version: 1,
      values: {
        apps: ["smoke-down"],
        announcements: true,
        readAt: 0,
        // A confirmed address with email off, and quiet hours on, so the
        // section shows all its controls and nothing is sent.
        email: { on: false, address: "admin@example.com", confirmed: true },
        quiet: { enabled: true, start: "22:00", end: "07:00" },
        feed: [
          { id: "s1", at: feedAt - 60_000, kind: "down", title: "Smoke Down is down", app: "smoke-down" },
          { id: "s2", at: feedAt - 3_600_000, kind: "up", title: "Smoke Down is back up", detail: "Down for about 12 min", app: "smoke-down" },
          { id: "s3", at: feedAt - 7_200_000, kind: "maintenance", title: "Maintenance: Smoke maintenance", detail: "Planned work", until: feedAt + 3_600_000 },
          { id: "s4", at: feedAt - 86_400_000, kind: "announcement", title: "Movie night at 8" },
        ],
      },
    })
  );
  fs.writeFileSync(configPath, YAML.dump(config));

  // Each state as /api/status reports it.
  const expected = {
    "smoke-up": "up",
    "smoke-down": "down",
    "smoke-maint": "maintenance",
    "smoke-warn": "warning",
  };
  const deadline = Date.now() + 30_000;
  for (;;) {
    const { results } = await (await fetch(`${base}/api/status`)).json();
    const seen = Object.fromEntries(
      results.map((r) => [
        r.id,
        r.up ? (r.warning ? "warning" : "up") : r.maintenance ? "maintenance" : "down",
      ])
    );
    const pending = apps.filter((a) => seen[a.id] !== expected[a.id]);
    if (pending.length === 0) break;
    if (Date.now() > deadline) {
      failures.push(
        `status states never settled: ${pending.map((a) => `${a.id}=${seen[a.id] ?? "none"}`).join(", ")}`
      );
      return;
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  console.log(`ok    status states: ${apps.map((a) => `${a.id}=${expected[a.id]}`).join(", ")}`);
  // With status checks on, the hallway's kiosk has its ring.
  await ambientRing();

  for (const scheme of ["light", "dark"]) {
    const ctx = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      colorScheme: scheme,
    });
    for (const [p, shot] of [
      ["/", "status-home"],
      ["/status", "status-states"],
      ...apps.map((a) => [`/status/${a.id}`, `status-${a.id}`]),
    ]) {
      await run(ctx, p, `${shot}-${scheme}`);
    }
    await signIn(ctx);
    // Checks, Alerts, Announcements and Inbound webhooks with status checks
    // switched on, and something on each to list (#589).
    for (const id of ["checks", "alerts", "announcements", "webhooks"]) await run(ctx, `/admin/${id}`, `admin-${id}-on-${scheme}`);
    // The bell's feed and what it follows (#635), the feed before it's read
    // in the light scheme.
    await run(ctx, "/account?section=notifications", `account-notifications-${scheme}`, async (page) => {
      await page.getByRole("switch", { name: "Follow Smoke Down" }).waitFor({ timeout: 5_000 });
      await page.getByRole("switch", { name: "Email me these too" }).waitFor({ timeout: 5_000 });
    });
    await run(ctx, "/notifications", `notifications-${scheme}`, async (page) => {
      await page.getByText("Smoke Down is down").waitFor({ timeout: 5_000 });
    });
    // The Overview with an app down, a window running and a certificate
    // near its end to list (#591).
    await run(ctx, ADMIN_HOME, `admin-overview-on-${scheme}`, async (page) => {
      await page.locator('[data-attention="app:smoke-down"]').waitFor({ timeout: 10_000 });
    });
    // A channel's editor at its second and third sections (quiet hours on,
    // #541), and a new channel's blank one; an announcement's editor, and
    // the banner's.
    await run(ctx, "/admin/alerts?edit=smoke-telegram", `admin-alerts-editor-${scheme}`, async (page) => {
      await page.locator("[data-inplace-editor]").getByRole("tab", { name: /^What it hears/ }).click();
    });
    await run(ctx, "/admin/alerts?edit=smoke-telegram", `admin-alerts-quiet-${scheme}`, async (page) => {
      const editor = page.locator("[data-inplace-editor]");
      await editor.getByRole("tab", { name: /^Quiet hours/ }).click();
      await editor.getByLabel("From").waitFor({ timeout: 5_000 });
    });
    await run(ctx, "/admin/alerts", `admin-alerts-new-${scheme}`, async (page) => {
      await page.getByRole("button", { name: "New channel", exact: true }).click();
      await page.getByRole("region", { name: "New channel" }).waitFor({ timeout: 5_000 });
    });
    await run(ctx, "/admin/announcements?edit=smoke-window", `admin-announcements-editor-${scheme}`, async (page) => {
      await page.locator("[data-inplace-editor]").getByRole("tab", { name: /^Schedule/ }).click();
    });
    await run(ctx, "/admin/announcements?edit=banner", `admin-announcements-banner-${scheme}`, async (page) => {
      await page.locator("[data-inplace-editor]").getByRole("tab", { name: /^Display/ }).click();
    });
    if (scheme === "light") await monitoringPages(ctx);
    if (scheme === "light") await overviewPage(ctx, !!tlsPort);
    await ctx.close();
  }
  await statusCards(run, apps);
  await statusStyles(run, apps);
}

// How a status shows (#833): each style on the home page's tiles, the Status
// page's own on its rows, audited in both schemes with an app in each state.
// Anything but up has its word, clear of the app's name and on the page, and
// a border is heavier the worse things are, so neither needs the color.
async function statusStyles(run, apps) {
  const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
  const down = apps.filter((a) => a.id !== "smoke-up").length;
  const set = (style) => {
    const config = YAML.load(fs.readFileSync(configPath, "utf8"));
    config.settings.statusStyle = style;
    fs.writeFileSync(configPath, YAML.dump(config));
  };
  let looked = 0;
  for (const style of ["border", "ring", "pill", "bar", "glow"]) {
    set({ boards: style, page: style === "bar" ? "bar" : "pill" });
    for (const [scheme, device] of [["light", undefined], ["dark", PHONE]]) {
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, ...device, colorScheme: scheme, reducedMotion: "reduce" });
      const shot = `status-style-${style}-${scheme}`;
      await run(ctx, "/", shot, async (page) => {
        const tile = page.locator(".glass-card").filter({ has: page.getByRole("link", { name: "Smoke Down", exact: true }) }).first();
        await tile.locator(".state-word").waitFor({ timeout: 10_000 });
        const seen = await page.evaluate(() => {
          const line = (name) => {
            const card = [...document.querySelectorAll(".widget-tiles .glass-card")].find((c) => c.querySelector("a")?.textContent.trim() === name);
            if (!card) return null;
            // The border, and as much again inside it as makes its weight.
            const css = getComputedStyle(card);
            const inset = Math.max(0, ...[...css.boxShadow.matchAll(/0px 0px 0px ([\d.]+)px inset/g)].map((m) => Number(m[1])));
            return parseFloat(css.borderTopWidth) + inset;
          };
          const words = [...document.querySelectorAll(".widget-tiles .state-word")].map((w) => {
            const box = w.getBoundingClientRect();
            const text = document.createRange();
            text.selectNodeContents(w.closest(".glass-card").querySelector("a"));
            const covers = [...text.getClientRects()].some((r) => r.left < box.right - 1 && r.right > box.left + 1 && r.top + 4 < box.bottom && r.bottom > box.top);
            return { word: w.textContent, off: box.left < 0 || box.right > innerWidth, covers };
          });
          // What the other styles draw, by the state it's drawn for.
          const drawn = (state) => {
            const at = document.querySelector(`.widget-tiles .state-is-${state}:not(.state-word)`);
            if (!at) return 0;
            const css = getComputedStyle(at);
            if (at.matches(".state-ring")) return css.outlineStyle === "solid" ? parseFloat(css.outlineWidth) : 0;
            if (at.matches(".state-bar")) return parseFloat(getComputedStyle(at, "::before").width);
            if (at.matches(".state-glow")) return Math.max(0, ...[...css.boxShadow.matchAll(/ 0px 0px ([\d.]+)px/g)].map((m) => Number(m[1])));
            return 0;
          };
          return { words, up: line("Smoke Up"), down: line("Smoke Down"), drew: [drawn("up"), drawn("down")], dots: document.querySelectorAll(".app-dot").length, over: document.documentElement.scrollWidth - document.documentElement.clientWidth };
        });
        const states = new Set(seen.words.map((w) => w.word));
        if (states.size !== down + (style === "pill" ? 1 : 0)) throw new Error(`the tiles say ${[...states].join(", ") || "nothing"}`);
        const bad = seen.words.filter((w) => w.off || w.covers);
        if (bad.length > 0) throw new Error(`a word is off the page or over the app's name: ${JSON.stringify(bad)}`);
        if (style === "border" && !(seen.down >= seen.up + 1.5)) throw new Error(`down's border isn't heavier than up's: ${seen.down} and ${seen.up}`);
        const [up, worst] = seen.drew;
        if (["ring", "bar", "glow"].includes(style) && !(up > 0 && worst > up)) throw new Error(`the ${style} is ${up}px for up and ${worst}px for down`);
        if (seen.dots > 0) throw new Error(`${seen.dots} tiles still have their dot`);
        if (seen.over > 0) throw new Error(`the page scrolls ${seen.over}px sideways`);
      });
      looked++;
      if (style === "pill" || style === "bar") {
        // The status cards on a board, whose rows are narrower than any, the
        // Status page, and an app's own page. A name with room for all of it
        // isn't cut, or broken in the middle of a word, for the pill.
        for (const at of ["/b/smoke-uptime", "/status", "/status/smoke-down"]) {
          await run(ctx, at, `${shot}-${at.split("/").pop()}`, async (page) => {
            await page.locator(".state-is-down:visible").first().waitFor({ timeout: 10_000 });
            const cut = await page.evaluate(() => {
              const out = [];
              for (const row of document.querySelectorAll('main a[href^="/status/smoke-"]')) {
                const name = [...row.querySelectorAll("*")].find((e) => e.children.length === 0 && /^Smoke \w+$/.test(e.textContent) && e.getClientRects().length > 0);
                if (!name) continue;
                const range = document.createRange();
                range.selectNodeContents(name);
                if (name.scrollWidth > name.clientWidth + 1 || new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size > 1) out.push(name.textContent);
              }
              return { names: out, over: document.documentElement.scrollWidth - document.documentElement.clientWidth };
            });
            if (cut.names.length > 0) throw new Error(`names cut or broken beside their status: ${cut.names.join(", ")}`);
            if (cut.over > 0) throw new Error(`the page scrolls ${cut.over}px sideways`);
          });
          looked++;
        }
      }
      await ctx.close();
    }
  }
  set(undefined);
  // In a contrast theme of the system's, what's only a color keeps it: an up
  // app's dot was the page's own, and a weather icon had a box (#1371).
  const contrast = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: "light", forcedColors: "active", reducedMotion: "reduce" });
  try {
    const page = await contrast.newPage();
    await page.goto(`${base}/`);
    const dot = page.locator(".app-dot > .bg-status-up").last();
    await dot.waitFor({ timeout: 10_000 });
    const [mark, behind] = await dot.evaluate((el) => [getComputedStyle(el).backgroundColor, getComputedStyle(document.body).backgroundColor]);
    if (mark === behind) failures.push(`/ (high contrast): an up app's dot is ${mark}, as the page behind it is`);
    const icon = await page.evaluate(() => Object.assign(document.body.appendChild(document.createElement("i")), { className: "wx-icon" }) && getComputedStyle(document.querySelector("body > i.wx-icon")).filter);
    if (icon !== "none") failures.push(`/ (high contrast): a weather icon has the filter ${icon}`);
    // And the page you're on, told by a shade alone, has the system's own
    // color for that, over a wallpaper too (#1496).
    await page.goto(`${base}/help/getting-around`);
    const here = page.locator('.marks-chosen[aria-current="page"]:visible').first();
    await here.waitFor({ timeout: 10_000 });
    const [shade, wanted] = await here.evaluate((el) => {
      const own = document.body.appendChild(document.createElement("i"));
      own.style.cssText = "forced-color-adjust: none; background-color: Highlight";
      return [getComputedStyle(el).backgroundColor, getComputedStyle(own).backgroundColor];
    });
    if (shade !== wanted) failures.push(`/help/getting-around (high contrast): the topic you're on is ${shade}, not the system's ${wanted}`);
  } catch (e) {
    failures.push(`/ (high contrast): ${e.message.split("\n")[0]}`);
  }
  await contrast.close();
  console.log(`ok    ${looked} pages audited with a status style chosen`);
}

// The status cards (#1227) on their own board: a list's order, its history
// where it's wide and none where it's narrow, and at a phone's width no row
// too small to press. Last in the status phase, as the history is written by
// the background checks, up to a minute after the statuses are known.
async function statusCards(run, apps) {
  const deadline = Date.now() + 90_000;
  for (;;) {
    const { apps: known } = await (await fetch(`${base}/api/status/uptime?range=d7`)).json();
    if (known.some((a) => a.id === "smoke-up" && a.uptime !== null)) break;
    if (Date.now() > deadline) return void failures.push("the status cards: no uptime was recorded in 90 seconds");
    await new Promise((r) => setTimeout(r, 1_000));
  }
  const wanted = ["smoke-down", "smoke-maint", "smoke-warn", "smoke-up"].filter((id) => apps.some((a) => a.id === id));
  for (const scheme of ["light", "dark"]) {
    const read = async (page) => {
      const lists = page.locator("[data-status-list]");
      await lists.first().getByText(/^Down/).waitFor({ timeout: 10_000 });
      await lists.first().getByText("%").first().waitFor({ timeout: 10_000 });
      await page.getByText("Smoke Up is up").waitFor({ timeout: 5_000 });
      const order = await lists.first().getByRole("listitem").evaluateAll((els) => els.map((e) => new URL(e.querySelector("a").href).pathname.split("/").pop()));
      if (order.join() !== wanted.join()) failures.push(`/b/smoke-uptime (${scheme}): the status list is in the order ${order.join(", ")}, not ${wanted.join(", ")}`);
      return lists.evaluateAll((els) => els.map((el) => [...el.querySelectorAll("[data-uptime-strip] > *")].filter((s) => s.getClientRects().length > 0).length));
    };
    const desk = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: scheme });
    await run(desk, "/b/smoke-uptime", `status-cards-${scheme}`, async (page) => {
      const bars = await read(page);
      if (bars[0] !== 24 * wanted.length || bars[1] !== 0) failures.push(`/b/smoke-uptime (${scheme}): the wide list has ${bars[0]} bars, the narrow one ${bars[1]}`);
    });
    await desk.close();
    const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, colorScheme: scheme });
    await run(phone, "/b/smoke-uptime", `phone-status-cards-${scheme}`, async (page) => {
      await read(page);
      const spill = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      if (spill > 0) failures.push(`/b/smoke-uptime at 390px: it scrolls ${spill}px sideways`);
      const low = await page.locator("[data-status-list] a").evaluateAll((els) => els.filter((e) => e.getBoundingClientRect().height < 43.5).map((e) => e.textContent));
      if (low.length) failures.push(`/b/smoke-uptime at 390px: links under 44px tall: ${low.join(", ")}`);
    });
    // The status page's ranges and Refresh on a phone (#979, #1042), here
    // where status checks are on: the phone unit's page says they're off,
    // so its measure of them found nothing to measure, and "1h" was 31px
    // across (#824).
    await run(phone, "/status", `phone-status-page-${scheme}`, async (page) => {
      const targets = page.locator('[role="group"][aria-label="Uptime range"] > button, button:text-is("Refresh")');
      if ((await targets.count()) < 5) failures.push(`/status at 390px (${scheme}): the ranges and Refresh aren't all there to measure`);
      const tiny = await targets.evaluateAll((els) =>
        els
          .map((el) => ({ name: el.textContent.trim(), box: el.getBoundingClientRect() }))
          .filter(({ box }) => box.width < 43.5 || box.height < 43.5)
          .map(({ name, box }) => `"${name}" ${Math.round(box.width)}x${Math.round(box.height)}`)
      );
      if (tiny.length) failures.push(`/status at 390px (${scheme}): tap targets under 44px: ${tiny.join(", ")}`);
      const spill = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      if (spill > 0) failures.push(`/status at 390px (${scheme}): it scrolls ${spill}px sideways`);
      // The days picked stay (#1256): on an app opened from it, there and
      // back, and through a reload.
      const ranges = page.getByRole("group", { name: "Uptime range" });
      const on = async (at) => {
        const picked = await ranges.getByRole("button", { pressed: true }).textContent();
        if (picked !== "7d") failures.push(`/status at 390px (${scheme}): 7d was picked, and ${at} is over ${picked}`);
      };
      await ranges.getByRole("button", { name: "7d", exact: true }).click();
      await page.waitForURL((u) => u.pathname === "/status" && u.searchParams.get("range") === "d7");
      await page.getByRole("link", { name: /Smoke Up/ }).filter({ visible: true }).click();
      await page.waitForURL((u) => u.pathname === "/status/smoke-up");
      await page.getByRole("heading", { level: 1, name: "Smoke Up" }).waitFor();
      await on("the app's page");
      await page.goBack();
      await page.getByRole("heading", { level: 1, name: "Status", exact: true }).waitFor();
      await on("the page gone Back to");
      await page.reload();
      await on("the page reloaded");
    });
    // And over a bright wallpaper (#1367): its cards, its ranges and its headings.
    const walled = await overWall(browser, scheme, { viewport: { width: 1280, height: 800 } });
    await run(walled, "/status", `wall-status-${scheme}`, (page) => readOverWall(page, `/status over a wallpaper (${scheme})`, { controls: 4, words: 1 }));
    await walled.close();
    // Icons restyled (#832), large and on a circle, in both places Status has
    // them: the wide page's cards, as a phone's rows have none, and the top
    // of an app's own page. On a compact page, whose tiles are 34px and not
    // 40px before they're a quarter larger.
    for (const [device, at, shot] of [
      [{ viewport: { width: 1440, height: 900 } }, "/status", "status-icons"],
      [{ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }, "/status/smoke-down", "phone-status-app-icons"],
    ]) {
      const styled = await browser.newContext({ ...device, colorScheme: scheme });
      await styled.addInitScript(() => {
        const icons = { color: "accent", shape: "circle", size: "large" };
        localStorage.setItem("ctrlcenter:icons", JSON.stringify({ dark: icons, light: icons }));
        localStorage.setItem("ctrlcenter:density", JSON.stringify({ dark: "compact", light: "compact" }));
      });
      await run(styled, at, `${shot}-${scheme}`, async (page) => {
        const tile = page.locator("main .icon-tile").first();
        await tile.waitFor({ timeout: 5_000 });
        const { width } = await tile.boundingBox();
        if (Math.abs(width - 42.5) > 0.5) failures.push(`${at} (${shot}, ${scheme}): a large icon's tile is ${width}px on a compact page, not 42.5px`);
        const spill = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        if (spill > 0) failures.push(`${at} (${shot}, ${scheme}): with its icons large, it scrolls ${spill}px sideways`);
      });
      await styled.close();
    }
    await phone.close();
  }
}

// The Overview (#591), with the status phase's apps and the integrations
// added earlier: what is wrong is listed, worst first, with a link to where
// it is fixed, and what isn't is left out; the sidebar's items carry the same
// counts; and the site bar's search takes the keyboard on "/", finds a
// setting by name and lands on its card (#591, #669).
async function overviewPage(ctx, hasWarning) {
  const page = await ctx.newPage();
  const say = (what) => {
    throw new Error(what);
  };
  try {
    await page.goto(base + ADMIN_HOME);
    const listed = async () => page.locator("[data-attention]").evaluateAll((els) => els.map((e) => e.getAttribute("data-attention")));
    await page.locator('[data-attention="app:smoke-down"]').waitFor({ timeout: 10_000 });
    const ids = await listed();
    if (!ids.includes("integration:sonarr-4k")) say("the unreachable integration isn't listed");
    for (const quiet of ["app:smoke-up", "app:smoke-maint", "app:smoke-warn", "integration:sonarr"])
      if (ids.includes(quiet)) say(`${quiet} is listed with nothing wrong with it`);
    // Worst first: nothing amber above something red.
    const levels = await page.locator("[data-attention] > span[aria-hidden]").evaluateAll((els) => els.map((e) => (e.className.includes("status-down") ? 0 : 1)));
    if (levels.some((l, i) => i > 0 && l < levels[i - 1])) say("the list isn't worst first");
    if (await page.locator("[data-all-clear]").count()) say("it says all clear with an app down");

    // The same counts beside the sidebar's items.
    const badge = async (id) => (await page.locator(`aside [data-nav-badge="${id}"]`).textContent().catch(() => null))?.trim();
    if ((await badge("checks")) !== "1 down") say(`Monitors is marked "${await badge("checks")}", not "1 down"`);
    // The unreachable one and every red tile (#743), as the Integrations
    // page's Problems filter counts them.
    if (!/^\d+ problems$/.test((await badge("integrations")) ?? ""))
      say(`Integrations is marked "${await badge("integrations")}", not "N problems"`);
    if (!/^\d+ to look at$/.test((await badge("overview")) ?? "")) say("the Overview's own item carries no count");
    // A long run folds (#603), and the folded rows are listed once opened:
    // the count is every row, the folded ones too.
    const closed = page.getByRole("button", { name: "Show them" });
    while (await closed.count()) await closed.first().click();
    const every = (await listed()).filter((id) => !id.endsWith(":more"));
    if (parseInt((await badge("overview")) ?? "0", 10) !== every.length) say("the Overview's count isn't the number of things it lists");
    // One that answers with a red tile (#743): the fake proxy manager's
    // expired certificate.
    if (!every.includes("integration:npm")) say("an integration with a red tile isn't listed");

    // What is coming up: the window running, and the certificate near its end.
    const main = page.getByRole("main");
    await main.getByText("Smoke maintenance", { exact: true }).waitFor({ timeout: 5_000 });
    if (hasWarning && !(await main.getByText(/^Certificate expires/).count())) say("the certificate near its end isn't under Coming up");

    // An item leads to where it is fixed: the app's check, open in its editor.
    await page.locator('[data-attention="app:smoke-down"]').getByRole("link", { name: /^Open its check/ }).click();
    await page.waitForURL((u) => u.pathname === "/admin/apps" && u.searchParams.get("edit") === "smoke-down", { timeout: 10_000 });
    const editor = page.getByRole("region", { name: "Edit Smoke Down", exact: true });
    await editor.getByRole("tab", { name: /^Monitoring/, selected: true }).waitFor({ timeout: 5_000 });
    await page.keyboard.press("Escape");
    console.log("ok    the Overview lists what is wrong, worst first, with the same counts in the sidebar");

    // The site bar's search, in place of "Jump to a setting" (#669): "/"
    // from anywhere that isn't typing, then a setting's name, first among
    // what it finds.
    await page.goto(base + ADMIN_HOME);
    await page.locator("main h1").click();
    await page.keyboard.press("/");
    const field = page.locator("[data-site-bar]").getByRole("combobox", { name: "Search apps, bookmarks, boards and pages" });
    if (!(await field.evaluate((el) => el === document.activeElement))) say('"/" didn\'t put the keyboard in the site bar\'s search');
    if (await page.locator("aside").getByRole("combobox").count()) say("the sidebar still has a field of its own under the site bar");
    await page.keyboard.type("time zone");
    const first = page.locator("[data-site-bar]").getByRole("option").first();
    if ((await first.getAttribute("aria-selected")) !== "true" || !/Default time zone/.test((await first.textContent()) ?? "")) say("typing a setting's name didn't find it first");
    await page.keyboard.press("Enter");
    await page.waitForURL((u) => u.pathname === "/admin/general", { timeout: 10_000 });
    await page.locator("#settings-card-site[data-jump-landed]").waitFor({ timeout: 5_000 });
    if (!(await page.evaluate(() => document.activeElement?.id === "settings-card-site"))) say("the keyboard didn't follow to the card");
    if ((await field.inputValue()) !== "") say("the field kept what was typed after going there");
    // A page by name; Escape clears first.
    await page.keyboard.press("/");
    await page.keyboard.type("zzzz");
    await page.keyboard.press("Escape");
    if ((await field.inputValue()) !== "") say("Escape didn't clear the field");
    await page.keyboard.type("backup");
    await page.keyboard.press("Enter");
    await page.waitForURL((u) => u.pathname === "/admin/backup", { timeout: 10_000 });
    // From outside the admin, a setting is found too, and its card landed on.
    await page.goto(base + "/");
    await field.waitFor({ timeout: 10_000 });
    await field.click();
    await page.keyboard.type("time zone");
    await page.locator("[data-site-bar]").getByRole("option", { name: /Default time zone/ }).click();
    await page.waitForURL((u) => u.pathname === "/admin/general", { timeout: 10_000 });
    await page.locator("#settings-card-site[data-jump-landed]").waitFor({ timeout: 5_000 });
    console.log("ok    the site bar's search finds an admin setting by name and lands on its card, from the admin and from a board");
  } catch (e) {
    failures.push(`overview: ${e instanceof Error ? e.message.split("\n")[0] : e}`);
  } finally {
    await page.close();
  }
}

// The monitoring pages (#589), with the status phase's apps, channels and
// maintenance window. The Checks table lists every app and leads to its
// editor on Monitoring; a channel and the banner are stored from their own
// editor and row; and Save now sends a settings change at once.
async function monitoringPages(ctx) {
  const page = await ctx.newPage();
  const say = (what) => {
    throw new Error(what);
  };
  const settings = async () => (await (await ctx.request.get(`${base}/api/config`)).json()).settings;
  try {
    await page.goto(`${base}/admin/checks`);
    const apps = await (await ctx.request.get(`${base}/api/apps`)).json();
    // Each state as the status phase set it up: an up app's time follows its
    // word, and a check on a closed port says why it got no answer (#666).
    const now = (id, word) => page.locator(`[data-check="${id}"] td`).last().filter({ hasText: word }).waitFor({ timeout: 15_000 });
    await now("smoke-down", /^Down\s*Connection refused$/);
    await now("smoke-up", /^Up/);
    await now("smoke-maint", /^Maintenance\s*Connection refused$/);
    // Every app, what's wrong first and the rest in the site's order (#1479):
    // so once the states are there, as they come after the rows.
    const wrong = ["smoke-down", "smoke-maint", "smoke-warn"];
    const ids = apps.map((a) => a.id);
    const wanted = [...wrong.filter((id) => ids.includes(id)), ...ids.filter((id) => !wrong.includes(id))];
    const listed = () => page.locator("[data-check]").evaluateAll((els) => els.map((e) => e.getAttribute("data-check")).join(", "));
    const rows = await eventually(page, listed, (v) => v === wanted.join(", "), 15_000);
    if (!rows.ok) say(`the Monitors table lists ${rows.state}, not ${wanted.join(", ")}`);
    // The state's detail wraps under its word instead of running past the
    // table (#748).
    const overflow = await page.locator("table:has([data-check])").evaluate((t) => t.scrollWidth - t.parentElement.clientWidth);
    if (overflow > 1) say(`the Monitors table runs ${overflow}px past its card`);

    // Save now sends a change at once, without waiting out the pause.
    const before = (await settings()).statusDefaultRange;
    const other = before === "d30" ? "d90" : "d30";
    const saveNow = page.getByRole("main").getByRole("button", { name: "Save now", exact: true });
    if (!(await saveNow.isDisabled())) say("Save now is offered with nothing to save");
    await page.getByRole("group", { name: "Default status range" }).getByRole("button", { name: other.slice(1) + "d", exact: true }).click();
    await saveNow.click();
    const stored = await eventually(page, async () => (await settings()).statusDefaultRange, (v) => v === other, 5_000);
    if (!stored.ok) say("Save now didn't store the change");
    await ctx.request.put(`${base}/api/settings`, { headers: { Origin: base }, data: { statusDefaultRange: before } });

    // A row leads to the app's editor, open on Monitoring.
    await page.locator('[data-check="smoke-down"]').getByRole("link", { name: "Smoke Down", exact: true }).click();
    await page.waitForURL((u) => u.pathname === "/admin/apps" && u.searchParams.get("edit") === "smoke-down");
    const tab = page.locator("[data-inplace-editor]").getByRole("tab", { name: /^Monitoring/ });
    await tab.waitFor({ timeout: 10_000 });
    if ((await tab.getAttribute("aria-selected")) !== "true") say("the app's editor didn't open on Monitoring");
    console.log("ok    /admin/checks: lists every app's check, Save now stores at once, and a row opens the app on Monitoring");

    // A channel is stored from its own editor.
    await page.goto(`${base}/admin/alerts`);
    await page.getByRole("button", { name: "Edit Phone", exact: true }).click();
    const editor = page.locator("[data-inplace-editor]");
    await editor.getByRole("textbox", { name: "Name", exact: true }).fill("Pager");
    await editor.getByRole("status").filter({ hasText: /^Saved$/ }).waitFor({ timeout: 10_000 });
    const channels = (await settings()).alerts.channels;
    if (channels.find((c) => c.id === "smoke-telegram")?.name !== "Pager") say("the channel's name wasn't stored");
    if (channels.length !== 3) say("saving one channel changed how many there are");
    await page.keyboard.press("Escape");
    await editor.waitFor({ state: "detached", timeout: 5_000 });
    if ((await page.locator("[data-row-open]").evaluateAll((els) => els.map((e) => e.textContent))).join("|") !== "Webhook|Pager|Mail")
      say("the channel list doesn't show the stored names");

    // The banner is switched on from its row.
    await page.goto(`${base}/admin/announcements`);
    const was = (await settings()).announcement.enabled;
    // Pressed by its own click(), which waits for nothing: until React has the
    // switch (signIn), as a busy machine is slow to, a press does nothing.
    const banner = page.getByRole("switch", { name: "Show the site banner" });
    const live = (el) => typeof el[Object.keys(el).find((k) => k.startsWith("__reactProps$"))]?.onChange === "function";
    if (!(await eventually(page, () => banner.evaluate(live), Boolean, 30_000)).ok) say("the banner's switch never answered a press");
    await banner.evaluate((el) => el.click());
    const flipped = await eventually(page, async () => (await settings()).announcement.enabled, (v) => v === !was, 5_000);
    if (!flipped.ok) say("the banner's switch wasn't stored");
    await ctx.request.put(`${base}/api/settings`, { headers: { Origin: base }, data: { announcement: { ...(await settings()).announcement, enabled: was } } });
    console.log("ok    /admin/alerts and /admin/announcements: a channel and the banner are stored from their own editor and row");
  } catch (e) {
    await page.screenshot({ path: path.join(OUT, "monitoring-failed.png"), fullPage: true }).catch(() => {});
    failures.push(`monitoring pages: ${e instanceof Error ? e.message.split("\n")[0] : e}`);
  } finally {
    await page.close();
  }
}

// Two boards beside the example's home board (#298): a public one, and a
// private one only the admin can open. Then two integrations of one type. Saved through the admin API, the way
// Boards & widgets saves them; the home board keeps its stored rows.
async function addBoards() {
  const ctx = await browser.newContext();
  await signIn(ctx);
  const res = await ctx.request.put(`${base}/api/boards`, {
    headers: { Origin: base },
    data: [
      { id: "home", name: "Home", visibility: "public" },
      {
        id: "media",
        name: "Media",
        visibility: "public",
        // A board icon in the menus (#316).
        icon: "jellyfin",
        layout: { sections: [{ widget: "favorites" }, { widget: "bookmarks" }] },
      },
      { id: "infra", name: "Infra", visibility: "private", layout: { sections: [{ widget: "apps" }] } },
      // A board set to open as an ambient kiosk (#649), last, so the
      // others keep their places.
      { id: "hall", name: "Hallway", visibility: "public", kiosk: "ambient" },
      // And the other weeks its view can meet (#847): a quiet one with the
      // weather, a quiet one without, and a calendar that can't be read.
      { id: "hall-quiet", name: "Hallway, quiet", visibility: "public", kiosk: "ambient" },
      { id: "hall-bare", name: "Hallway, bare", visibility: "public", kiosk: "ambient" },
      { id: "hall-down", name: "Hallway, down", visibility: "public", kiosk: "ambient" },
      // And one of an API card's texts (#1416).
      { id: "hall-text", name: "Hallway, texts", visibility: "public", kiosk: "ambient" },
      // And one whose feed answers seconds late (#883).
      { id: "hall-slow", name: "Hallway, slow", visibility: "public", kiosk: "ambient" },
      // And one for a calendar that does (#904), over a feed and a note.
      { id: "hall-late", name: "Hallway, late", visibility: "public", kiosk: "ambient" },
      // Cards with a look of their own (#831), for the theme matrix.
      { id: "looks", name: "Looks", visibility: "public" },
      { id: "frames", name: "Frames", visibility: "public" },
    ],
  });
  if (!res.ok()) throw new Error(`adding boards failed: HTTP ${res.status()}`);
  // Group icons and colors (#316) on the example's bookmark groups, so their
  // headings are audited in both schemes: one of each palette color.
  const groups = await (await ctx.request.get(`${base}/api/groups`)).json();
  const colors = ["violet", "sky", "emerald", "amber", "rose"];
  const styled = await ctx.request.put(`${base}/api/groups`, {
    headers: { Origin: base },
    data: groups.map((g, i) => ({ ...g, color: colors[i % colors.length], ...(i === 0 ? { icon: "amazon" } : {}) })),
  });
  if (!styled.ok()) throw new Error(`styling groups failed: HTTP ${styled.status()}`);
  // One integration of every type reading the sample data (#507), so the
  // Monitor and each integration's page render populated; and a second
  // Sonarr (#300) pointed at a closed local port, for an offline tile and
  // page, without reaching anything real.
  // Its household calendar written in this site's days: UTC's, the
  // default time zone the smoke's site keeps.
  fakeServices = await startFakeServices(0, "127.0.0.1", { zone: "UTC" });
  const dead = `http://127.0.0.1:${await freePort()}`;
  integrationUrl = dead;
  const ints = await ctx.request.put(`${base}/api/integrations`, {
    headers: { Origin: base },
    data: [
      ...fakeIntegrations(fakeServices.base),
      { id: "sonarr-4k", type: "sonarr", name: "Sonarr 4K", enabled: true, url: dead, username: "", password: "", apiKey: "${SMOKE_KEY}", allowInsecureTls: false, allowActions: false },
    ],
  });
  if (!ints.ok()) throw new Error(`adding integrations failed: HTTP ${ints.status()}`);
  // A public integration tile on the public board (#301): its offline tile,
  // public view, renders for signed-out visitors.
  const config = await (await ctx.request.get(`${base}/api/config`)).json();
  // The sample household's calendar and news, each as it comes: with a
  // week of events, with none, and broken.
  const sources = fakeSources(fakeServices.base);
  const calendar = (id, url) => ({ id, type: "calendar", url, count: 5, homeView: "agenda", hideWhenEmpty: false, username: "", password: "" });
  const widgets = await ctx.request.put(`${base}/api/widgets`, {
    headers: { Origin: base },
    data: [
      ...config.widgets,
      { id: "sonarr-tile", type: "integration", integration: "sonarr-4k", view: "glance", visibility: "public" },
      // A public API widget (#302) reading the app's own health endpoint: a
      // word, and the whole answer, a text longer than the card is wide.
      {
        id: "health-api",
        type: "api",
        title: "App health",
        url: `${base}/api/health`,
        method: "GET",
        headers: [],
        body: "",
        display: "kv",
        fields: [
          { label: "Status", path: "$.status", unit: "" },
          { label: "Answer", path: "$", unit: "" },
        ],
        max: 100,
        list: { path: "", label: "", value: "" },
        refresh: 60,
        visibility: "public",
        thresholds: { warn: null, critical: null, direction: "above" },
      },
      // On a wall screen: its word alone, as the whole answer is a text, which
      // has a panel of its own there (#1416); and a card with a text and a
      // figure, and one with a list of texts.
      ...[
        { id: "hall-health", title: "App health", url: `${base}/api/health`, display: "kv", fields: [{ label: "Status", path: "$.status", unit: "" }], list: { path: "", label: "", value: "" } },
        { id: "backup-said", title: "Backup", display: "kv", fields: [{ label: "Last run", path: "$.said", unit: "" }, { label: "Done", path: "$.done_pct", unit: "%" }], list: { path: "", label: "", value: "" } },
        { id: "backup-jobs", title: "Backup jobs", display: "list", fields: [], list: { path: "$.jobs", label: "$.name", value: "$.said" } },
      ].map((card) => ({ type: "api", url: sources.backup, method: "GET", headers: [], body: "", max: 100, refresh: 60, visibility: "public", thresholds: { warn: null, critical: null, direction: "above" }, ...card })),
      // A second notes card with content, for the sized cells below (#353);
      // the stock one stays empty for the tray check. Long enough to overflow
      // its 200px cell, so the card has to become a Tab stop (#355) — axe
      // flags an overflowing scroller nothing can focus.
      {
        id: "rules",
        type: "notes",
        title: "House rules",
        content: [
          "- Renew the TLS certificates before the 20th.",
          "- Back up the photo library to the second pool.",
          "- Rotate the offsite drive on the first Friday.",
          "- Patch the hypervisor after the backup completes.",
          "- Check the UPS battery every quarter.",
          "- Keep the spare NVMe in the drawer labelled.",
        ].join("\n"),
      },
      // And a short one, set taller than its content: the card has to fill
      // the height, not sit at its content's height with a gap below.
      { id: "parking", type: "notes", title: "Parking", content: "- Bay 3 is ours." },
      // The ambient kiosk's coming up (#649): a date three days out.
      {
        id: "hall-dates",
        type: "countdown",
        title: "Dates",
        items: [{ label: "Certificate renewal", date: new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10) }],
      },
      // Its week, its news and its world clocks (#847).
      calendar("hall-week", sources.calendar.ordinary),
      calendar("hall-quiet-week", sources.calendar.empty),
      calendar("hall-down-week", sources.calendar.broken),
      { id: "hall-news", type: "feed", title: "", urls: [sources.news.ordinary], count: 6, summaries: false, reading: "shown" },
      // A feed that answers with no entries, and one that answers late
      // (#883). A feed, not a calendar: /calendar reads every calendar, and
      // would wait on it and have it read before its board is opened.
      { id: "hall-empty-news", type: "feed", title: "Village news", urls: [sources.news.empty], count: 6, summaries: false, reading: "shown" },
      { id: "hall-slow-news", type: "feed", title: "Late news", urls: [sources.news.slow], count: 6, summaries: false, reading: "shown" },
      // The calendar that answers late (#904) is the ordinary one until its
      // own check gives it the slow address, and again after.
      calendar("hall-late-week", sources.calendar.ordinary),
      {
        id: "hall-zones",
        type: "worldClocks",
        title: "Elsewhere",
        items: [
          { label: "London", timeZone: "Europe/London" },
          { label: "", timeZone: "Asia/Tokyo" },
        ],
      },
      // A weather card with what's ahead (#1226), wide enough for both.
      { id: "ahead", type: "weather", show: "hours", hours: 6, days: 5 },
      // The sky and the days (#1229), beside it.
      { id: "skies", type: "sky", title: "", parts: ["sun", "moon", "holidays"] },
      // What needs a look (#1230), for everyone.
      { id: "looks", type: "attention", title: "What needs a look", visibility: "public" },
      { id: "errands", type: "todo", title: "Errands" },
      // Other pages in a frame (#1439): one shown, one that refuses to be, one
      // that sends its reader elsewhere, and one that doesn't answer.
      { id: "graph", type: "embed", title: "Solar panels", url: sources.page, allow: ["scripts"] },
      { id: "graph-refuses", type: "embed", title: "Refusing page", url: sources.pageRefuses, allow: ["scripts"] },
      { id: "graph-moves", type: "embed", title: "Moving page", url: sources.pageMoves, allow: ["scripts"] },
      { id: "graph-down", type: "embed", title: "Page that's down", url: "http://127.0.0.1:9/", allow: ["scripts"] },
      // A few of Home Assistant's sensors (#1233), for everyone.
      {
        id: "house",
        type: "sensors",
        title: "Around the house",
        integration: "homeassistant",
        entities: [
          { id: "lock.front_door", name: "" },
          { id: "binary_sensor.back_door", name: "Kitchen door" },
          { id: "sensor.outside_temperature", name: "" },
          { id: "sensor.next_bin_day", name: "" },
        ],
        visibility: "public",
      },
      // A tile only the admin sees: a kiosk is signed out, and never
      // carries it.
      { id: "hall-private", type: "integration", integration: "radarr", view: "glance", visibility: "admin" },
      // Cards with a look of their own (#831): two on the page itself, and
      // each other part of a look on one more. Not a clock: the editor's tray
      // check looks for the only one.
      { id: "look-weather", type: "weather", look: { fill: "none", accent: "sky" } },
      { id: "look-notes", type: "notes", title: "Bare", content: "- Bay 3 is ours.\n- [The rota](https://example.com)", look: { fill: "none", border: "none", accent: "rose", title: "large" } },
      { id: "look-server", type: "systemStats", title: "Server", parts: ["cpu", "load", "temperature", "memory", "disks", "network", "uptime"], disks: [], look: { fill: "solid", border: "none", accent: "amber", title: "small" } },
      { id: "look-sky", type: "sky", title: "", parts: ["sun", "moon", "holidays"], look: { fill: "glass", accent: "emerald" } },
    ],
  });
  if (!widgets.ok()) throw new Error(`adding the board widgets failed: HTTP ${widgets.status()} ${await widgets.text()}`);
  const media = await ctx.request.put(`${base}/api/boards/media/layout`, {
    headers: { Origin: base },
    data: { sections: [{ widget: "favorites" }, { widget: "sonarr-tile", span: 8 }, { widget: "health-api", span: 8 }, { widget: "bookmarks" }, { widget: "ahead", span: 16 }, { widget: "skies", span: 8 }, { widget: "looks", span: 8 }, { widget: "house", span: 16 }, { widget: "errands", span: 8 }] },
  });
  if (!media.ok()) throw new Error(`placing the integration tile failed: HTTP ${media.status()}`);
  // The hallway board holds one of everything the ambient view draws, and
  // what it leaves out (#847).
  const halls = {
    hall: ["headerCard", "hall-week", "hall-news", "hall-dates", "rules", "hall-zones", "sonarr-tile", "hall-health", "hall-private", "apps", "favorites"],
    "hall-quiet": ["headerCard", "hall-quiet-week", "hall-empty-news"],
    "hall-bare": ["clock", "hall-quiet-week"],
    "hall-down": ["headerCard", "hall-down-week"],
    "hall-text": ["clock", "backup-said", "backup-jobs"],
    "hall-slow": ["clock", "hall-slow-news", "rules"],
    "hall-late": ["headerCard", "hall-late-week", "hall-news", "rules", "favorites"],
  };
  for (const [id, rows] of Object.entries(halls)) {
    const hall = await ctx.request.put(`${base}/api/boards/${id}/layout`, {
      headers: { Origin: base },
      data: { sections: rows.map((widget) => ({ widget, span: 8 })) },
    });
    if (!hall.ok()) throw new Error(`placing the ${id} board failed: HTTP ${hall.status()}`);
  }
  const looks = await ctx.request.put(`${base}/api/boards/looks/layout`, {
    headers: { Origin: base },
    data: { sections: ["look-weather", "look-notes", "look-server", "look-sky", "parking", "ahead"].map((widget) => ({ widget, span: 8 })) },
  });
  if (!looks.ok()) throw new Error(`placing the cards with a look failed: HTTP ${looks.status()}`);
  const frames = await ctx.request.put(`${base}/api/boards/frames/layout`, {
    headers: { Origin: base },
    data: { sections: [{ widget: "graph", span: 12, height: 360 }, { widget: "graph-refuses", span: 6 }, { widget: "graph-moves", span: 6 }, { widget: "graph-down", span: 6 }] },
  });
  if (!frames.ok()) throw new Error(`placing the embed cards failed: HTTP ${frames.status()}`);
  // Widgets at explicit heights on the private board (#353): a centered one,
  // a single card and a tile grid, each cut short of its content, and a
  // single card made taller than its content.
  const infra = await ctx.request.put(`${base}/api/boards/infra/layout`, {
    headers: { Origin: base },
    data: {
      sections: [
        { widget: "headerCard", span: 8, height: 160 },
        { widget: "rules", span: 16, height: 200 },
        { widget: "apps", span: 24, height: 220 },
        { widget: "parking", span: 12, height: 300 },
      ],
    },
  });
  if (!infra.ok()) throw new Error(`sizing the infra board's widgets failed: HTTP ${infra.status()}`);
  await ctx.close();
}

// A kiosk's ambient view (#847), at the three sizes it was found wanting at
// (two tablets on their side, one upright), in both schemes: a busy week on
// a board with a feed and one of everything else, a quiet week with the
// weather and one without, and a calendar that can't be read. The three
// rules it's held to: what the board shows is on the screen, no box is
// empty, and the screen is full. Then that more than fit take turns, a tap
// holds them, a kiosk carries nothing a visitor couldn't see, and the
// board's settings say what it shows. And what its try-out found (#883): a
// panel's text is never small, the Hold button is a finger's size and clear
// of the favorites, nothing moves when the status ring arrives, a feed with
// no entries isn't said to be unreadable, and a slow calendar doesn't hold
// the page. And what its second try-out called broken (#892), on a 4:3
// tablet either way round: with every app pinned the favorites keep to one
// row and take turns, leaving the week and the panels their room; and an
// overfull week turns pages through each day's events. And what the try-out
// before its release said would read as broken (#904): a slow calendar
// keeps the room an ordinary week takes, so nothing moves when its events
// arrive or at the turn after, and the foot's room is there from the first
// the screen shows; and a board with little on it fills the screen. And
// what the try-out after that said would read as broken (#905): the stage
// and the foot are first shown as they'll stay (a full week was drawn
// squeezed, then took the screen), a hold keeps what's on show, Skip to
// content lies clear of the clock, and the Hold button is one to press
// from a step away.
// The reading page (#841): with no feed, with feeds, and as a visitor with
// a feed on a private board, which reaches them neither in the page nor in
// a picture. The hallway's feeds are left without their addresses for the
// first, and put back; the private board and its feed are this phase's own,
// and taken away after.
async function readingPhase(run) {
  const admin = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await signIn(admin);
  const api = (method, pathname, data) => admin.request[method](`${base}${pathname}`, { headers: { Origin: base }, ...(data ? { data } : {}) });
  const sources = fakeSources(fakeServices.base);
  const say = (what) => failures.push(`reading: ${what}`);
  const page = async (ctx) => (await ctx.request.get(`${base}/reading`)).text();
  // Whether the menu offers the page: its entry in the bar's places, on a
  // page that isn't the reading page itself.
  const offered = async (ctx) => /Reading\\?",\\?"href\\?":\\?"\/reading/.test(await (await ctx.request.get(`${base}/help`)).text());
  const HALL_FEEDS = ["hall-news", "hall-empty-news", "hall-slow-news"];
  try {
    // No feed.
    const stored = [];
    for (const id of HALL_FEEDS) stored.push((await (await api("get", `/api/widgets/${id}`)).json()).widget);
    try {
      for (const w of stored) {
        const blank = await api("put", `/api/widgets/${w.id}`, { ...w, urls: [] });
        if (!blank.ok()) throw new Error(`taking ${w.id}'s address away failed: HTTP ${blank.status()}`);
      }
      const visitor = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      for (const [who, ctx] of [["a visitor", visitor], ["the admin", admin]]) {
        const html = await page(ctx);
        if (!/nothing to read here yet/.test(html)) say(`with no feed, ${who} isn't told there's nothing to read`);
        if (await offered(ctx)) say(`with no feed, the menu offers ${who} the reading page`);
      }
      await run(visitor, "/reading", "reading-none-light");
      await visitor.close();
    } finally {
      for (const w of stored) {
        const back = await api("put", `/api/widgets/${w.id}`, w);
        if (!back.ok()) say(`putting ${w.id}'s address back failed: HTTP ${back.status()}`);
      }
    }

    // A private board with feeds of its own: release notes, and the news
    // by an address nothing has read, which answers late.
    for (const w of [
      { id: "reading-lab", type: "feed", title: "Lab notes", urls: [sources.releases], count: 6, summaries: true, reading: "shown" },
      { id: "reading-late", type: "feed", title: "Late lab news", urls: [`${sources.news.slow}?reading=${Date.now()}`], count: 6, summaries: false, reading: "shown" },
    ]) {
      const made = await api("put", `/api/widgets/${w.id}`, w);
      if (!made.ok()) throw new Error(`adding the private feed ${w.id} failed: HTTP ${made.status()}`);
    }
    const board = await api("put", "/api/boards", { upsert: [{ id: "reading-lab", name: "Reading lab", visibility: "private" }] });
    if (!board.ok()) throw new Error(`adding the private board failed: HTTP ${board.status()}`);
    const rows = await api("put", "/api/boards/reading-lab/layout", { sections: [{ widget: "reading-lab", span: 12 }, { widget: "reading-late", span: 12 }] });
    if (!rows.ok()) throw new Error(`placing the private feed failed: HTTP ${rows.status()}`);
    const labPicture = `/api/feed/picture?feed=reading-lab&p=`;

    for (const scheme of ["light", "dark"]) {
      const visitor = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: scheme });
      await run(visitor, "/reading", `reading-visitor-${scheme}`);
      if (scheme === "light") {
        const html = await page(visitor);
        if (!html.includes("Riverside park reopens")) say("a visitor doesn't see the hallway's news");
        if (!(await offered(visitor))) say("the menu doesn't offer a visitor the reading page");
        for (const secret of ["Lab notes", "Late lab news", "Photo library 2.4", "feed=reading-l"]) if (html.includes(secret)) say(`the private board's feed reached a visitor: "${secret}"`);
        const ids = [...html.matchAll(/\/api\/feed\/picture\?feed=hall-news&amp;p=([\w-]+)/g)].map((m) => m[1]);
        if (ids.length === 0) say("a visitor sees no pictures");
        else {
          const ok = await visitor.request.get(`${base}/api/feed/picture?feed=hall-news&p=${ids[0]}`);
          if (ok.status() !== 200 || ok.headers()["content-type"] !== "image/png") say(`a picture came back HTTP ${ok.status()} ${ok.headers()["content-type"]}`);
          // A picture by the private board's feed: missing for a visitor.
          const hidden = await visitor.request.get(`${base}${labPicture}${ids[0]}`);
          if (hidden.status() !== 404) say(`a visitor asking the private feed for a picture got HTTP ${hidden.status()}, not 404`);
        }
        // The admin's first read of the late feed doesn't wait for it.
        const mine = await page(admin);
        if (!mine.includes("Lab notes") || !mine.includes("Photo library 2.4")) say("the admin doesn't see the private board's feed");
        if (!/Late lab news is slow to answer/.test(mine)) say("the late feed isn't said to be slow");
      }
      await visitor.close();
      // The admin: every feed, a chip picked, and its stories read.
      const own = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: scheme });
      await signIn(own);
      await run(own, "/reading", `reading-admin-${scheme}`, async (p) => {
        const chips = p.getByRole("group", { name: "Show only these feeds" });
        await chips.getByRole("button", { name: "Lab notes" }).click();
        // Each story left is one Lab notes carries (some the hallway's news
        // carries too, by the same link).
        const stories = await p.locator("main li").allTextContents();
        if (stories.length === 0 || stories.some((t) => !t.includes("Lab notes"))) say("picking the Lab notes chip still shows other feeds' stories");
        await p.getByRole("button", { name: "Mark all as read" }).click();
        await p.getByRole("button", { name: "Undo" }).waitFor({ timeout: 5_000 });
        if (scheme === "light") {
          await p.reload();
          await p.locator("main li[data-read]").first().waitFor({ timeout: 5_000 });
          // The chip picked is remembered on the device (#1147). Taken off,
          // the other feeds' stories are back, and unread.
          const lab = chips.getByRole("button", { name: "Lab notes" });
          if ((await lab.getAttribute("aria-pressed")) === "true") await lab.click();
          else say("the chip picked wasn't remembered over a reload");
          const unread = await p.locator("main li:not([data-read])").count();
          if (unread === 0) say("marking one feed's stories read marked every feed's");
          await lab.click();
        }
      });
      await own.close();
    }
    await storyPages(run, say);
    await storyTaps(say);
    await storyPlace(say);
    await storyPicture(say);
    await storyByKeys(say);
    console.log("ok    the reading page: with no feed, with feeds, and a feed on a private board kept from a visitor, in the page and its pictures, and a story's own page");
  } catch (e) {
    say(e instanceof Error ? e.message.split("\n")[0] : String(e));
  } finally {
    for (const id of ["reading-lab", "reading-late"]) await api("delete", `/api/widgets/${id}`).catch(() => {});
    await api("put", "/api/boards", { remove: ["reading-lab"] }).catch(() => {});
    await admin.close();
  }
}

// A story's page, by its feed card and its own address.
function storyAt(card, url) {
  return `/reading/${card}/${createHash("sha256").update(url).digest("base64url").slice(0, 22)}`;
}

// A story read in the app (#1430): the hallway's news as a visitor reads it,
// whole and with only a summary, one that's gone, and one of the private
// board's (readingPhase's). At a phone's width nothing scrolls sideways but a
// wide table and code, each in its own place, and a picture has its room
// before it's here.
async function storyPages(run, say) {
  const at = storyAt;
  const park = at("hall-news", "https://example.com/news/0");
  const snow = at("hall-news", "https://example.com/news/1");
  for (const scheme of ["light", "dark"]) {
    const visitor = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: scheme });
    await run(visitor, park, `story-${scheme}`, async (p) => {
      const text = await p.locator("article").innerText();
      for (const said of ["Two years after the river came over its banks", "What's there now", "Opening hours", "opening-hours-and-the-boathouse.ics"]) if (!text.includes(said)) say(`a story's page doesn't have "${said}"`);
      if (await p.evaluate(() => window.storyScript !== undefined || document.querySelector("article script") !== null)) say("a story's script reached the page");
      const letters = await p.evaluate(() => {
        // The first line of its first paragraph, a link and all.
        const range = document.createRange();
        const walk = document.createTreeWalker(document.querySelector("article p"), NodeFilter.SHOW_TEXT);
        let first = null;
        let count = 0;
        while (walk.nextNode()) {
          for (let n = 0; n < walk.currentNode.length; n++, count++) {
            range.setStart(walk.currentNode, n);
            range.setEnd(walk.currentNode, n + 1);
            const { bottom } = range.getBoundingClientRect();
            first ??= bottom;
            if (bottom - first > 5) return count;
          }
        }
        return count;
      });
      if (letters > 85 || letters < 55) say(`a line of a story is ${letters} letters long`);
      // The feed's other stories beside it from 1280px, in sight at its end too
      // and whole in a low window, and none under that.
      const more = p.getByRole("navigation", { name: /^More from / });
      for (const [width, height, on] of [[1280, 600, true], [1279, 600, false], [1440, 900, true]]) {
        await p.setViewportSize({ width, height });
        await p.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
        await p.waitForTimeout(200);
        const box = (await more.isVisible()) ? await more.boundingBox() : null;
        if ((box !== null) !== on) say(`at ${width}px a story ${on ? "has none of" : "has"} its feed's others beside it`);
        else if (box && (box.y < 0 || box.y + box.height > height)) say(`at ${width}x${height} the stories beside one go from ${box.y}px to ${box.y + box.height}px`);
      }
    });
    if (scheme === "light") {
      await run(visitor, snow, "story-summary", async (p) => {
        await p.getByRole("link", { name: "Read it on example.com" }).waitFor({ timeout: 5_000 });
      });
      await run(visitor, `/reading/hall-news/${"A".repeat(22)}`, "story-gone", async (p) => {
        await p.getByRole("heading", { level: 1, name: "This story isn't in its feed any more" }).waitFor({ timeout: 5_000 });
      });
      const hidden = await visitor.request.get(`${base}${at("reading-lab", "https://example.com/releases/0")}`);
      if (hidden.status() !== 404 || (await hidden.text()).includes("Photo library 2.4")) say(`a visitor opening the private board's story got HTTP ${hidden.status()}, not 404`);
    }
    await visitor.close();
    const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, colorScheme: scheme });
    await run(phone, park, `story-phone-${scheme}`, async (p) => {
      const wide = await p.evaluate(() => {
        const over = (e) => e.scrollWidth - e.clientWidth;
        return { page: document.documentElement.scrollWidth - window.innerWidth, table: over(document.querySelector("article [data-wide]")), code: over(document.querySelector("article pre")) };
      });
      if (wide.page > 0) say(`a story's page scrolls ${wide.page}px sideways on a phone`);
      if (wide.table <= 0 || wide.code <= 0) say(`the story's wide table and code aren't wider than a phone, so nothing's tested: ${JSON.stringify(wide)}`);
      // Each fades where it's cut off, so it doesn't look like all of it.
      const faded = await p.evaluate(() => [...document.querySelectorAll("article [data-wide], article pre")].filter((e) => e.scrollWidth > e.clientWidth + 1 && !getComputedStyle(e).maskImage.includes("gradient")).length);
      if (faded > 0) say(`${faded} of the wide things in a story don't show there's more`);
      // Its text follows the reader's own Text size.
      const sizes = await p.evaluate(() => {
        const size = () => parseFloat(getComputedStyle(document.querySelector("article")).fontSize);
        const usual = size();
        document.documentElement.style.setProperty("--text-size", "1.15");
        const large = size();
        document.documentElement.style.removeProperty("--text-size");
        return [usual, large];
      });
      if (!(sizes[1] > sizes[0])) say(`a story's text is ${sizes[0]}px, and ${sizes[1]}px in large text`);
    });
    if (scheme === "light") {
      const p = await phone.newPage();
      let give;
      const given = new Promise((resolve) => (give = resolve));
      await p.route(/\/api\/feed\/picture/, async (route) => (await given, route.continue()));
      await p.goto(`${base}${park}`, { waitUntil: "domcontentloaded" });
      const places = () => p.evaluate(() => [document.querySelector("article h2").getBoundingClientRect().top + window.scrollY, Math.min(...[...document.querySelectorAll("article img")].map((i) => i.getBoundingClientRect().height))]);
      const [before, least] = await places();
      if (least < 100) say(`a story's picture has ${least}px of room before it's here`);
      give();
      await p.locator("article figure img").scrollIntoViewIfNeeded();
      await p.waitForFunction(() => document.querySelector("article figure img").naturalWidth > 0, null, { timeout: 10_000 });
      const [after] = await places();
      if (Math.abs(after - before) > 1) say(`the words under a story's picture moved ${after - before}px as it came`);
      await p.close();
    }
    await phone.close();
  }
}

// Where a tap on a story goes (#1431), on a phone: its page here when its feed
// carries its text, from Reading and from a feed card, and Back to where the
// list was, with the story read; the site of one that's only a summary; and
// every story's site for who chose that, or on a kiosk. No story is asked for
// before it's pressed.
async function storyTaps(say) {
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const p = await phone.newPage();
  const asked = [];
  p.on("request", (r) => /\/reading\/hall-news\//.test(r.url()) && asked.push(r.url()));
  const library = p.getByRole("link", { name: /^Library extends/ });
  const opens = async (link) => `${await link.getAttribute("target")} ${await link.getAttribute("href")}`;
  for (const from of ["/reading", "/b/hall"]) {
    await p.goto(`${base}${from}`, { waitUntil: "networkidle" });
    const snow = await opens(p.getByRole("link", { name: /^Snow expected/ }));
    if (snow !== "_blank https://example.com/news/1") say(`on ${from}, a story that's only a summary opens ${snow}`);
    await library.scrollIntoViewIfNeeded();
    await p.waitForTimeout(500);
    if (asked.length > 0) say(`${from} asked for ${asked.length} stories before one was pressed`);
    // Where the story is on the screen as it's pressed: a tap can move the page
    // first, from under the bar at a phone's foot, and a list drawn afresh has a
    // story that's been read further down: near enough its foot, by the hour
    // this runs at, that the page can't scroll as far as that place.
    const where = (el) => ({ top: Math.round(el.getBoundingClientRect().top), atEnd: document.documentElement.scrollHeight - window.innerHeight - window.scrollY < 2 });
    await p.evaluate(() => document.addEventListener("click", (e) => (window.pressedAt = e.target.closest("[data-story]")?.getBoundingClientRect().top ?? window.pressedAt), true));
    // Back, and the page's own way back, from the story and from the one after it.
    for (const way of ["Back", "its link", "its link, a story on and reloaded"]) {
      await library.tap();
      await p.getByRole("heading", { level: 1, name: /^Library extends/ }).waitFor({ timeout: 10_000 });
      const at = await p.evaluate(() => Math.round(window.pressedAt));
      if (way === "Back") await p.goBack();
      else {
        if (way.endsWith("reloaded")) {
          await p.getByRole("navigation", { name: "Next and previous stories" }).getByRole("link").first().tap();
          await p.getByRole("heading", { level: 1, name: /^Library extends/ }).waitFor({ state: "detached", timeout: 10_000 });
          // As a phone does with a page that was put away.
          await p.reload({ waitUntil: "networkidle" });
        }
        await p.locator("main header").getByRole("link", { name: from === "/reading" ? "Reading" : "Hallway", exact: true }).tap();
      }
      await library.waitFor({ timeout: 10_000 });
      await p.waitForTimeout(500);
      const back = await library.evaluate(where);
      const asNear = back.atEnd && back.top > at && back.top < 844;
      if (Math.abs(back.top - at) > 9 && !asNear) say(`back from a story by ${way}, ${from} has it ${back.top}px down the screen, and it was ${at}px`);
      if (new URL(p.url()).pathname !== from) say(`back from a story by ${way} is ${p.url()}, not ${from}`);
    }
    const dimmed = from === "/reading" ? p.locator("main li[data-read], main [data-read]").filter({ hasText: "Library extends" }) : p.getByRole("link", { name: /^Library extends.*, read/ });
    if ((await dimmed.count()) === 0) say(`a story opened from ${from} isn't read there afterwards`);
    asked.length = 0;
  }
  await p.goto(`${base}/b/hall?kiosk`, { waitUntil: "networkidle" });
  const wall = library.first();
  if ((await wall.count()) > 0 && !(await opens(wall)).startsWith("_blank https://")) say(`a story on a kiosk opens ${await opens(wall)}`);
  await p.goto(`${base}/account?section=preferences`, { waitUntil: "networkidle" });
  await p.getByRole("group", { name: "Open stories" }).getByRole("button", { name: "On their sites" }).tap();
  await p.goto(`${base}/reading`, { waitUntil: "networkidle" });
  if ((await opens(library)) !== "_blank https://example.com/news/2") say(`with stories opening on their sites, one opens ${await opens(library)}`);
  await phone.close();
}

// Where a reader got to in a story (#1433), on a phone, in each engine: left
// with a heading at the line being read, it's back there when the story is
// opened again, by its address and by the browser's Back, with pictures over it
// that come late; the focus is on the title; and there's a way to the top. Its
// picture and its table say what they are to a screen reader. And a picture
// that can't be had is told from one that isn't asked for yet.
async function storyPlace(say) {
  const park = storyAt("hall-news", "https://example.com/news/0");
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  const p = await phone.newPage();
  await p.route(/\/api\/feed\/picture/, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 700));
    await route.continue().catch(() => {});
  });
  const heading = () => p.evaluate(() => Math.round(document.querySelector("article h2").getBoundingClientRect().top));
  const near = (what, at) => Math.abs(at - 96) > 8 && say(`${what}, a story's heading is ${at}px down, and was left at 96`);
  const title = () => p.evaluate(() => document.activeElement?.tagName === "H1");
  await p.goto(`${base}${park}`, { waitUntil: "networkidle" });
  if (!(await title())) say("the focus isn't on a story's title as it opens");
  for (const [role, name] of [["figure", /^The new playground on Friday/], ["columnheader", "Weekdays"]]) if ((await p.getByRole(role, { name }).count()) !== 1) say(`a story has no ${role} called ${name}`);
  await p.evaluate(() => window.scrollBy({ top: document.querySelector("article h2").getBoundingClientRect().top - 96, behavior: "instant" }));
  await p.waitForTimeout(600);
  near("as it's left", await heading());
  await p.goto(`${base}/reading`, { waitUntil: "networkidle" });
  await p.goto(`${base}${park}`, { waitUntil: "networkidle" });
  await p.waitForTimeout(500);
  near("opened again", await heading());
  if (!(await title())) say("the focus isn't on the title of a story that opens where it was left");
  await p.locator("header").getByRole("link", { name: /^Next story/ }).click();
  await p.getByRole("heading", { level: 1, name: /^Snow expected/ }).waitFor({ timeout: 10_000 });
  if (!(await title())) say("the focus isn't on the next story's title");
  await p.goBack();
  await p.locator("article h2").waitFor({ timeout: 10_000 });
  await p.waitForTimeout(1_200);
  near("after Back", await heading());
  await p.goto(`${base}/reading`, { waitUntil: "networkidle" });
  await p.goto(`${base}${park}`, { waitUntil: "networkidle" });
  await p.getByRole("button", { name: "Start from the top" }).click();
  await p.waitForTimeout(600);
  if ((await p.evaluate(() => window.scrollY)) !== 0) say("Start from the top doesn't go there");
  await p.reload({ waitUntil: "networkidle" });
  if ((await p.evaluate(() => window.scrollY)) !== 0) say("a story read from its top again opens further down");
  await p.close();

  // A long story opened at its top: the picture that can't be had is said in
  // words, and those further down, not asked for yet, aren't taken for lost.
  const long = await phone.newPage();
  let refused;
  await long.route(/\/api\/feed\/picture/, (route) => ((refused ??= route.request().url()) === route.request().url() ? route.fulfill({ status: 404 }) : route.continue()));
  await long.goto(`${base}${storyAt("hall-news", "https://example.com/news/2")}`, { waitUntil: "networkidle" });
  const pictures = () => long.evaluate(() => ({ lost: document.querySelectorAll("article [data-lost]").length, here: [...document.querySelectorAll("article img")].map((i) => i.naturalWidth > 0) }));
  const atTop = await pictures();
  if (atTop.here.at(-1) !== false) say("a long story's last picture is here at its top, so nothing's tested");
  if (atTop.lost !== 1) say(`a long story at its top says ${atTop.lost} pictures couldn't be had, and one couldn't`);
  for (let n = 0; n < atTop.here.length; n++) {
    await long.locator("article img").nth(n).scrollIntoViewIfNeeded();
    await long.waitForTimeout(100);
  }
  await long.waitForLoadState("networkidle");
  const atEnd = await pictures();
  if (atEnd.lost !== 1 || atEnd.here.length !== atTop.here.length || atEnd.here.includes(false)) say(`a long story's pictures, once scrolled past, are ${JSON.stringify(atEnd)}`);
  await phone.close();
}

// A story's picture as large as the screen allows (#1523), on a phone, in each
// engine: from edge to edge, larger still once the phone is turned, with its
// caption and Close on the screen, passing the audit; and closed by Back, the
// same story is where it was.
async function storyPicture(say) {
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  const p = await phone.newPage();
  await p.goto(`${base}${storyAt("hall-news", "https://example.com/news/0")}`, { waitUntil: "networkidle" });
  const inStory = p.locator("article figure img");
  await inStory.scrollIntoViewIfNeeded();
  await p.getByRole("button", { name: /^See the picture larger/ }).waitFor({ timeout: 10_000 });
  const at = () => inStory.evaluate((img) => Math.round(img.getBoundingClientRect().top));
  const was = await at();
  await inStory.tap();
  const open = p.getByRole("dialog", { name: /^The new playground/ });
  await open.waitFor({ timeout: 5_000 });
  const parts = async () => ({ picture: await open.getByRole("img").boundingBox(), caption: await open.locator("[data-caption]").boundingBox(), close: await open.getByRole("button", { name: "Close" }).boundingBox() });
  const upright = await parts();
  if (Math.round(upright.picture.width) !== 390) say(`a story's picture opened on a phone is ${upright.picture.width}px wide, not the screen's 390`);
  if (upright.caption.y < upright.picture.y + upright.picture.height || upright.close.y + upright.close.height > 844) say(`its caption or Close is out of place: ${JSON.stringify(upright)}`);
  await p.addScriptTag({ content: axeScript() });
  const wrong = await p.evaluate(async () => (await window.axe.run(document.querySelector("[role=dialog]"), { resultTypes: ["violations"] })).violations.map((v) => v.id));
  if (wrong.length > 0) say(`a story's picture, opened: ${wrong.join(", ")}`);
  await p.setViewportSize({ width: 844, height: 390 });
  await p.waitForTimeout(300);
  const turned = await parts();
  if (turned.picture.width <= upright.picture.width || turned.picture.y < 0 || turned.close.y + turned.close.height > 390) say(`with the phone turned, a story's picture is ${JSON.stringify(turned)}`);
  await p.setViewportSize({ width: 390, height: 844 });
  await p.waitForTimeout(300);
  await p.goBack();
  await open.waitFor({ state: "detached", timeout: 5_000 });
  await p.waitForTimeout(300);
  if (!p.url().endsWith(storyAt("hall-news", "https://example.com/news/0"))) say(`Back from a story's picture left the story, for ${p.url()}`);
  if (Math.abs((await at()) - was) > 2) say(`back from its picture, a story is ${(await at()) - was}px from where it was`);
  await phone.close();
}

// A story by the keyboard alone (#1433), at a phone's width, where its table is
// wider than the page: from its title through all there is to press, each with
// a ring around it, the table and the code moved by the arrows, and on to the
// next story, which begins at its own title.
async function storyByKeys(say) {
  const park = storyAt("hall-news", "https://example.com/news/0");
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const p = await ctx.newPage();
  await p.goto(`${base}${park}`, { waitUntil: "networkidle" });
  const met = [];
  for (const [n, meant] of ["Open the original", "Mark as unread", "Riverside park", "See the picture larger: The new playground", "Table", "https://example.com/parks", "Read it on example.com", "NextSnow expected"].entries()) {
    await p.keyboard.press("Tab");
    const at = await p.evaluate(() => {
      const e = document.activeElement;
      const s = getComputedStyle(e);
      return { name: (e.getAttribute("aria-label") ?? e.textContent).trim(), ring: (s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0) || s.boxShadow !== "none", on: e.getBoundingClientRect().bottom > 0 && e.getBoundingClientRect().top < window.innerHeight };
    });
    met.push(at.name.slice(0, 30));
    if (!at.name.startsWith(meant)) say(`Tab ${n + 1} in a story is on "${at.name.slice(0, 40)}", not "${meant}"`);
    if (!at.ring) say(`"${meant}" in a story shows no focus`);
    if (!at.on) say(`"${meant}" in a story is in focus and out of sight`);
    if (meant === "Mark as unread") {
      await p.keyboard.press("Enter");
      await p.getByRole("button", { name: "Mark as read" }).waitFor({ timeout: 5_000 });
    }
    if (meant === "Table" || meant.startsWith("https")) {
      for (let i = 0; i < 3; i++) await p.keyboard.press("ArrowRight");
      await p.waitForTimeout(400);
      if ((await p.evaluate(() => document.activeElement.scrollLeft)) === 0) say(`the arrows don't move "${meant}" in a story`);
    }
  }
  await p.keyboard.press("Enter");
  await p.getByRole("heading", { level: 1, name: /^Snow expected/ }).waitFor({ timeout: 10_000 });
  await p.waitForTimeout(300);
  await p.keyboard.press("Tab");
  const first = await p.evaluate(() => document.activeElement.textContent);
  await p.keyboard.press("k");
  await p.getByRole("heading", { level: 1, name: /^Riverside park/ }).waitFor({ timeout: 10_000 }).catch(() => say("K doesn't go to the story before"));
  if (first !== "Mark as unread") say(`after the next story by the keyboard, Tab is on "${first}"; it met ${met.join(", ")}`);
  await ctx.close();
}

// A board's sections (#829), made by the editor's own controls: two cards put
// under a title, and a third dragged in. A visitor then gets the section
// closed, as it's set to start, opens it, and has it open from the first
// paint after a reload, with no card over another.
async function sectionsPhase(run) {
  const admin = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await signIn(admin);
  const api = (method, path, data) => admin.request[method](`${base}${path}`, { headers: { Origin: base }, ...(data ? { data } : {}) });
  const say = (what) => failures.push(`sections: ${what}`);
  const ids = ["sec-a", "sec-b", "sec-c", "sec-d", "sec-e"];
  const saved = async (p) => {
    await p.waitForTimeout(1_500);
    await p.getByText("Saved").first().waitFor({ timeout: 10_000 });
  };
  const stored = async () => (await (await api("get", "/api/config")).json()).boards.find((b) => b.id === "smoke-sections").layout;
  try {
    for (const [i, id] of ids.entries()) {
      const made = await api("put", `/api/widgets/${id}`, { id, type: "notes", title: `Card ${id.at(-1).toUpperCase()}`, content: Array.from({ length: 1 + ((i * 2) % 5) }, (_, n) => `Line ${n + 1} of it.`).join("\n\n") });
      if (!made.ok()) throw new Error(`adding ${id} failed: HTTP ${made.status()}`);
    }
    const board = await api("put", "/api/boards", { upsert: [{ id: "smoke-sections", name: "In sections", visibility: "public" }] });
    if (!board.ok()) throw new Error(`adding the board failed: HTTP ${board.status()}`);
    const rows = await api("put", "/api/boards/smoke-sections/layout", {
      // The last is a card only an admin sees, alone in a section.
      sections: [...ids.map((widget) => ({ widget, span: 8 })), { widget: "hall-private", span: 8, area: "own" }],
      areas: [{ id: "own", title: "Only for admins" }],
    });
    if (!rows.ok()) throw new Error(`placing its cards failed: HTTP ${rows.status()}`);

    const page = await admin.newPage();
    await page.goto(`${base}/b/smoke-sections?edit=1`);
    const card = (id) => page.locator(`main .grid > [data-widget-id="${id}"]`);
    await card("sec-b").click();
    await card("sec-c").click({ modifiers: ["Shift"] });
    await page.getByRole("toolbar", { name: /controls$/ }).locator("summary", { hasText: "More" }).click();
    await page.getByRole("button", { name: "New section" }).click();
    // Its title takes the keyboard, ready to be typed over.
    await page.waitForFunction(() => document.activeElement?.tagName === "INPUT", null, { timeout: 5_000 });
    await page.keyboard.type("Films");
    await page.keyboard.press("Enter");
    const frame = page.getByRole("group", { name: "Films, section" });
    await frame.waitFor({ timeout: 5_000 });
    // The fourth card, by a mouse, to the end of the section's row, past its
    // second. The page has settled where the new title was brought into sight,
    // and is scrolled until the card is clear of the editor's bar.
    await page.waitForTimeout(700);
    await page.evaluate(() => window.scrollBy({ top: 200, behavior: "instant" }));
    const from = await card("sec-d").boundingBox();
    const to = await card("sec-c").boundingBox();
    const row = await frame.boundingBox();
    await page.mouse.move(from.x + 40, from.y + 30);
    await page.mouse.down();
    await page.mouse.move(from.x + 40, from.y + 10, { steps: 4 });
    await page.mouse.move(row.x + row.width - 20, to.y + 30, { steps: 15 });
    await page.waitForTimeout(300);
    if ((await frame.locator('[data-widget-id="sec-d"]').count()) !== 1) say("a card held over a section isn't shown in it");
    await page.mouse.up();
    await frame.getByRole("button", { name: "Starts closed" }).first().click();
    await saved(page);
    const layout = await stored();
    const films = layout.areas?.find((a) => a.title === "Films");
    const inIt = layout.sections.filter((r) => films && r.area === films.id).map((r) => r.widget);
    if (inIt.join() !== "sec-b,sec-c,sec-d" || layout.areas.length !== 2 || !films.collapsed)
      throw new Error(`stored as ${JSON.stringify({ areas: layout.areas, sections: layout.sections.filter((r) => !r.hidden) })}`);
    await page.close();
    // The title of a section with nothing for them says what they can't see.
    const guest = await browser.newContext();
    if ((await (await guest.request.get(`${base}/b/smoke-sections`)).text()).includes("Only for admins")) say("a visitor's page has the title of a section with no card for them");
    await guest.close();

    for (const scheme of ["light", "dark"]) {
      const theirs = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: scheme });
      const button = (p) => p.getByRole("button", { name: /^Films/ });
      await run(theirs, "/b/smoke-sections", `sections-closed-${scheme}`, async (p) => {
        if ((await button(p).getAttribute("aria-expanded")) !== "false") say("a section that starts closed is open");
        if (await p.getByText("Card B").isVisible()) say("a closed section's cards show");
      });
      await run(theirs, "/b/smoke-sections", `sections-open-${scheme}`, async (p) => {
        await button(p).click();
        await p.getByText("Card B").waitFor({ timeout: 5_000 });
        await p.waitForTimeout(300);
        const over = await p.evaluate(() => {
          const boxes = (grid) => [...grid.children].map((e) => e.getBoundingClientRect()).filter((r) => r.height > 0);
          const clash = (list) => list.some((a, i) => list.slice(i + 1).some((b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1));
          const inner = document.querySelector("[data-area-grid]");
          return [clash(boxes(document.querySelector("main .grid"))), clash(boxes(inner)), boxes(inner).length];
        });
        if (over[0] || over[1] || over[2] !== 3) say(`its cards aren't clear of each other, or aren't three: ${over}`);
      });
      if (scheme === "light") {
        // With none of the page's own scripts: what's painted first.
        const p = await theirs.newPage();
        await p.route(/\/_next\/static\/.*\.js/, (route) => route.abort());
        await p.goto(`${base}/b/smoke-sections`, { waitUntil: "domcontentloaded" });
        const first = await p.locator("[data-area-id]").getAttribute("data-open");
        if (first !== "true") say("a section opened on this device is closed in the page's first paint");
        await p.close();
      }
      await theirs.close();

      const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, colorScheme: scheme });
      await run(phone, "/b/smoke-sections", `sections-phone-${scheme}`, async (p) => {
        const box = await button(p).boundingBox();
        if (box.height < 44) say(`its title is ${box.height}px tall on a phone, under 44`);
        await button(p).tap();
        await p.getByText("Card B").waitFor({ timeout: 5_000 });
        const spill = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        if (spill > 0) say(`the phone's page scrolls ${spill}px sideways`);
      });
      await phone.close();

      const own = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: scheme });
      await signIn(own);
      await run(own, "/b/smoke-sections?edit=1", `sections-editor-${scheme}`, async (p) => {
        await p.locator('[data-area-id] [data-widget-id="sec-c"]').click();
        // Its controls, in the section's first row, are clear of the section's.
        const covered = await p.evaluate(() => {
          const [bar, title] = ['[role="toolbar"][aria-label$=" controls"]', '[data-area-id]:has([data-widget-id="sec-c"]) [data-area-header]'].map((q) => document.querySelector(q).getBoundingClientRect());
          return bar.top < title.bottom && title.top < bar.bottom;
        });
        if (covered) say("a card's controls cover its section's bar");
        await p.getByRole("toolbar", { name: /controls$/ }).locator("summary", { hasText: "More" }).click();
        await p.getByRole("button", { name: "New section" }).waitFor({ timeout: 5_000 });
        // The whole menu is there to press, over the editor's bar.
        const hidden = await p.evaluate(() => {
          const menu = document.querySelector("[data-editor-more][open] > div").getBoundingClientRect();
          return menu.bottom > document.querySelector("[data-editor-bar]").getBoundingClientRect().top || menu.top < 0;
        });
        if (hidden) say("a card's More menu runs under the editor's bar, or off the screen");
      });
      await own.close();
    }
    console.log("ok    a board's section is made in the editor, starts closed, and stays as a visitor left it from the first paint");
  } catch (e) {
    say(e instanceof Error ? e.message.split("\n")[0] : String(e));
  } finally {
    await api("put", "/api/boards", { remove: ["smoke-sections"] }).catch(() => {});
    for (const id of ids) await api("delete", `/api/widgets/${id}`).catch(() => {});
    await admin.close();
  }
}

async function ambientPhase(run) {
  const SIZES = [
    [1280, 800],
    [1024, 600],
    [800, 1280],
  ];
  const admin = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  try {
    await signIn(admin);
    // The favorites pinned on the tablet: what a visitor can pin.
    const apps = (await (await admin.request.get(`${base}/api/config`)).json()).apps;
    const pins = apps.slice(0, 5).map((a) => a.id);

    // What's true of the view on any board: it fits the screen and fills
    // its width, no card is empty, and no line of a list is cut through.
    const always = (page) =>
      page.evaluate(() => {
        const wrong = [];
        const doc = document.documentElement;
        if (doc.scrollHeight > innerHeight + 1) wrong.push(`it runs ${doc.scrollHeight - innerHeight}px past the screen`);
        if (doc.scrollWidth > innerWidth) wrong.push(`it runs ${doc.scrollWidth - innerWidth}px sideways`);
        const shown = (el) => !el.closest('[data-ambient-page="off"]');
        // Nothing to press lies in a corner a hold leaves by, the drift
        // included (#819: a hold on the Hold button, in the bottom right
        // corner, left the wall screen). The corners are Kiosk.tsx's.
        const corner = 80 + 6;
        for (const el of document.querySelectorAll("a, button, [role=button], input, select, textarea")) {
          if (el.hasAttribute("data-kiosk-exit") || el.classList.contains("skip-link") || !shown(el) || el.closest('[data-ambient-row="off"]')) continue;
          const r = el.getBoundingClientRect();
          if (r.width === 0 || r.height === 0 || getComputedStyle(el).visibility === "hidden") continue;
          const across = r.left < corner || r.right > innerWidth - corner;
          const down = r.top < corner || r.bottom > innerHeight - corner;
          if (across && down) wrong.push(`"${(el.getAttribute("aria-label") || el.textContent || el.tagName).trim().slice(0, 40)}" lies in a corner a hold leaves the wall screen by`);
        }
        for (const card of document.querySelectorAll(".ambient .glass-card")) {
          if (shown(card) && card.innerText.trim() === "") wrong.push("a card is empty");
        }
        const stage = document.querySelector("[data-ambient-stage]");
        const week = document.querySelector("[data-ambient-week]");
        if (stage && week && shown(week)) {
          if (week.getBoundingClientRect().width < stage.clientWidth - 2) wrong.push("the week doesn't fill the width");
          const box = week.querySelector("ul").getBoundingClientRect();
          for (const row of week.querySelectorAll("[data-event]")) {
            const r = row.getBoundingClientRect();
            if (r.bottom > box.bottom + 1 || r.top < box.top - 1) wrong.push(`the event "${row.innerText.trim().slice(0, 30)}" is cut off`);
          }
        }
        for (const row of document.querySelectorAll('[data-ambient-page="on"] > div')) {
          const panels = [...row.querySelectorAll(":scope > [data-ambient-panel]")];
          if (panels.length === 0) continue;
          const width = panels.reduce((sum, p) => sum + p.getBoundingClientRect().width, 0) + (panels.length - 1) * parseFloat(getComputedStyle(row).columnGap);
          if (stage && Math.abs(width - stage.clientWidth) > 2) wrong.push(`${panels.length} panel(s) take ${Math.round(width)}px of ${stage.clientWidth}`);
        }
        // A list's items are whole on its page, or on another: never across
        // its edge.
        for (const list of document.querySelectorAll('[data-ambient-page="on"] .ambient-pages')) {
          const box = list.parentElement.getBoundingClientRect();
          let whole = 0;
          for (const item of list.children) {
            // One taller than its box runs on over the next page, its last
            // line alone there (#892: eight dots for six headlines).
            if (list.tagName === "UL" && item.getClientRects().length > 1) wrong.push(`"${item.innerText.trim().slice(0, 30)}" is split over two pages`);
            const r = item.getBoundingClientRect();
            const inside = r.left >= box.left - 1 && r.right <= box.right + 1;
            const outside = r.left >= box.right - 1 || r.right <= box.left + 1;
            if (!inside && !outside) wrong.push(`"${item.innerText.trim().slice(0, 30)}" is cut by its panel's side`);
            else if (inside && (r.bottom > box.bottom + 1 || r.top < box.top - 1)) wrong.push(`"${item.innerText.trim().slice(0, 30)}" is cut by its panel's foot`);
            else if (inside) whole++;
          }
          if (whole === 0) wrong.push("a panel shows none of its list");
          // What room its box has left over is shared out (#905: two
          // things coming up over a blank third, a headline alone over a
          // blank half): no column stands at the top of its box with much
          // more under it than over it. And a list that's all on one page
          // is shared evenly over its columns (three things coming up
          // stood in one beside one in the next).
          const columns = new Map();
          for (const item of list.children) {
            const r = item.getBoundingClientRect();
            const left = Math.round(r.left);
            // Where its words start: the room over an item is inside its
            // box (the view sets it as padding).
            const top = r.top + parseFloat(getComputedStyle(item).paddingTop);
            const column = columns.get(left) ?? { top, bottom: r.bottom, items: 0, on: r.left >= box.left - 1 && r.right <= box.right + 1 };
            columns.set(left, { ...column, top: Math.min(column.top, top), bottom: Math.max(column.bottom, r.bottom), items: column.items + 1 });
          }
          const shown = [...columns.values()].filter((column) => column.on);
          // A note's columns start level: its tallest stands in the middle.
          for (const column of list.tagName === "UL" ? shown : shown.slice().sort((x, y) => y.bottom - y.top - (x.bottom - x.top)).slice(0, 1)) {
            const [over, under] = [column.top - box.top, box.bottom - column.bottom];
            if (under - over > Math.max(24, 0.12 * box.height))
              wrong.push(`${list.closest("[data-ambient-panel]").getAttribute("aria-label")} stands at the top of its panel, with ${Math.round(under)}px empty under it and ${Math.round(over)}px over it`);
          }
          const counts = shown.map((column) => column.items);
          if (list.tagName === "UL" && shown.length === columns.size && Math.max(...counts) - Math.min(...counts) > 1) wrong.push(`a list has ${counts.join(" and ")} items in its columns`);
        }
        // A panel's text is never under what a wall is read at (#883: it
        // followed its box down to 14px whenever the top of the screen
        // grew). The stylesheet's --amb-text; a little under it (0.85 of
        // it, NEAR_LEAST) only where that keeps the panel to one page, so
        // with no dots beside its heading (#947).
        const least = Math.max(0.025 * Math.min(innerWidth, innerHeight), 17);
        for (const body of document.querySelectorAll('[data-ambient-page="on"] .ambient-panel-body')) {
          const size = parseFloat(getComputedStyle(body).fontSize);
          const paged = body.closest("[data-ambient-panel]").querySelector("[data-on]") !== null;
          if (size < least - 0.5 && (paged || size < 0.85 * least - 0.5)) wrong.push(`a panel's text is ${size}px, under the ${least}px a wall is read at`);
        }
        return wrong;
      });
    const text = (page) => page.evaluate(() => document.querySelector(".ambient").innerText);
    // How the clock stands: its digits' size against the screen's shorter
    // side (0.13 on a full board), where the middle of its block is, and
    // how much of the width the block takes.
    const clock = (page) =>
      page.evaluate(() => {
        const block = document.querySelector("[data-ambient-clock]");
        const r = block.getBoundingClientRect();
        return {
          size: parseFloat(getComputedStyle(block.querySelector("span")).fontSize) / Math.min(innerWidth, innerHeight),
          x: (r.left + r.width / 2) / innerWidth,
          y: (r.top + r.height / 2) / innerHeight,
          across: r.width / innerWidth,
        };
      });
    const days = (page) =>
      page.evaluate(() => [...document.querySelectorAll("[data-ambient-week] [data-day]")].map((d) => ({ text: d.innerText, events: d.querySelectorAll("[data-event]").length })));

    // Each board, and what's to be seen on it.
    const boards = {
      // A busy week, a feed, and the rest of a board.
      hall: async (page, say) => {
        const week = await days(page);
        if (week.length !== 7) say(`the week has ${week.length} days, not seven`);
        if (!week.every((d) => /\d+°/.test(d.text))) say("a day of the week has no forecast");
        const listed = week.reduce((n, d) => n + d.events, 0);
        if (listed < 3) say(`the week lists ${listed} events of a busy one`);
        // Every event of this week fits: none is counted in place of shown.
        if (week.some((d) => /\d+ more|\d+ events?/.test(d.text))) say("an event is counted, not listed, with room for it");
        if ((await page.locator("[data-ambient-week] [data-week-page]").count()) > 0) say("a day of an ordinary week turns pages, with room for its events");
        const all = await page.evaluate(() => document.querySelector(".ambient").textContent);
        for (const [what, words] of [
          ["the feed's headlines", "Riverside park reopens"],
          // Where it's from, a single feed's too (#883), and how old.
          ["a headline's source", "Local news · "],
          ["a headline's age", "hours ago"],
          ["the countdown", "Certificate renewal"],
          ["the notes card", "Rotate the offsite drive"],
          ["the world clocks", "London"],
          ["the integration tile", "Sonarr 4K"],
          ["the API card", "App health"],
        ]) {
          if (!all.includes(words)) say(`${what} isn't on it`);
        }
        const names = await page.locator("[data-ambient-panel]").evaluateAll((els) => els.map((e) => e.getAttribute("data-ambient-panel")));
        // In the board's order: coming up where its calendar sits.
        if (names.join(" ") !== "ambient.coming-up hall-news rules ambient.numbers") say(`its panels are ${names.join(", ")}`);
        if ((await page.getByRole("navigation", { name: "Favorites" }).getByRole("link").count()) === 0) say("the favorites pinned on the tablet aren't on it");
        if (/Nothing on|Can't read/.test(await text(page))) say("it says something's wrong, or nothing's on");
      },
      // A quiet week is a week of weather, not an empty box.
      "hall-quiet": async (page, say) => {
        const week = await days(page);
        if (week.length !== 7 || !week.every((d) => /\d+°/.test(d.text))) say("a quiet week isn't seven days of weather");
        if (week.some((d) => d.events > 0)) say("a quiet week lists an event");
        const words = await text(page);
        if (/Nothing on/.test(words)) say('it says "Nothing on" over a week of weather');
        // Its feed answers with no entries: read, with nothing to show,
        // which isn't one that can't be read (#883).
        if (/Can't read/.test(words)) say("it says a feed with no entries can't be read");
        if ((await page.locator("[data-ambient-panel]").count()) > 0) say("a feed with no entries has a panel");
        // With little else on the board, what there is fills the screen
        // (#904: the week was a strip across the middle of a blank one):
        // the clock is large, and the week of weather has the room under
        // it, each day with its sky in words too, none of it cut off.
        if ((await clock(page)).size < 0.2) say("the clock is no larger over a week of weather alone than on a full board");
        const filled = await page.evaluate(() => {
          const stage = document.querySelector("[data-ambient-stage]");
          const card = document.querySelector("[data-ambient-week]");
          const list = card.querySelector("ul").getBoundingClientRect();
          const out = (el) => {
            const r = el.getBoundingClientRect();
            return r.width > 0 && (r.bottom > list.bottom + 1 || r.top < list.top - 1 || r.right > list.right + 1 || r.left < list.left - 1);
          };
          const days = [...card.querySelectorAll("[data-day]")];
          return {
            spare: Math.round(stage.clientHeight - card.getBoundingClientRect().height),
            cut: days.filter((day) => [...day.children].some(out)).length,
            // A day's name, its sky in words, and its figures. A sky there
            // are no words for keeps its line's room and says nothing: no
            // line is drawn empty.
            said: days.filter((day) => day.querySelectorAll("p").length === 3).length,
            short: days.filter((day) => day.querySelectorAll("p").length + day.querySelectorAll("[data-ambient-wordless]").length < 3).length,
            empty: days.filter((day) => [...day.querySelectorAll("p")].some((p) => p.innerText.trim() === "")).length,
          };
        });
        if (filled.spare > 2) say(`a week of weather alone leaves ${filled.spare}px of the stage empty`);
        if (filled.cut > 0) say(`${filled.cut} day(s) of a week of weather alone are cut off`);
        if (filled.said === 0) say("no day of a week of weather alone says its sky in words");
        if (filled.short > 0) say(`${filled.short} day(s) of a week of weather alone have no forecast, or no room for its words`);
        if (filled.empty > 0) say(`${filled.empty} day(s) of a week of weather alone have an empty line`);
      },
      // Without the weather either, a line under the date, and no card: the
      // clock is the page (#904: it was a small one in the middle of a blank
      // screen), large and in the middle of it.
      "hall-bare": async (page, say) => {
        if (!(await text(page)).includes("Nothing on this week")) say('it doesn\'t say "Nothing on this week"');
        if ((await page.locator(".ambient .glass-card").count()) > 0) say("a quiet week without the weather still has a card");
        const { size, x, y, across } = await clock(page);
        if (size < 0.22) say(`the clock alone is ${Math.round(size * 100)}% of the screen's shorter side, no larger than on a full board`);
        if (Math.abs(x - 0.5) > 0.03 || Math.abs(y - 0.5) > 0.08) say(`the clock alone is centred ${Math.round(x * 100)}% across and ${Math.round(y * 100)}% down the screen`);
        if (across < 0.5 || across > 1) say(`the clock alone takes ${Math.round(across * 100)}% of the screen's width`);
      },
      // An API card's text is whole (#1416: it was a large number, cut to five
      // words over an empty screen), its figure large among the numbers, and
      // a list of texts says how many more there are than it has.
      "hall-text": async (page, say) => {
        const panels = await page.evaluate(() =>
          Object.fromEntries(
            [...document.querySelectorAll("[data-ambient-panel]")].map((p) => {
              const lines = [...p.querySelectorAll(".ambient-pages p, .ambient-pages li")];
              return [p.dataset.ambientPanel, { text: p.querySelector(".ambient-pages").textContent, last: lines.at(-1).innerText, cut: lines.filter((el) => getComputedStyle(el).overflow === "hidden" && el.scrollHeight > el.clientHeight + 2).length }];
            })
          )
        );
        const { "backup-said": said, "backup-jobs": jobs, "ambient.numbers": numbers } = panels;
        if (!said || !jobs || !numbers) return say(`its panels are ${Object.keys(panels).join(", ")}`);
        if (said.text !== `Last run${BACKUP_SAID}` || said.cut > 0) say(`a card's text of ${BACKUP_SAID.length} letters is cut: "${said.text.slice(0, 80)}"`);
        if (!/62\.42/.test(numbers.text) || /Finished with/.test(numbers.text)) say(`the numbers with a card's figure are "${numbers.text.slice(0, 80)}"`);
        if (jobs.last !== "And 2 more" || jobs.cut > 0) say(`a list of twelve texts ends "${jobs.last}", with ${jobs.cut} of its lines cut`);
      },
      // A calendar that can't be read says so.
      "hall-down": async (page, say) => {
        const words = await text(page);
        if (!words.includes("Can't read the calendar")) say("it doesn't say the calendar can't be read");
        if (/Nothing on/.test(words)) say('it says "Nothing on" for a calendar it couldn\'t read');
        if ((await days(page)).length !== 7) say("the week of weather is gone with the calendar");
      },
    };

    for (const scheme of ["light", "dark"]) {
      for (const [width, height] of SIZES) {
        // The stand-in weather's and calendar's days are UTC's, so the
        // tablet's are too.
        const ctx = await browser.newContext({ viewport: { width, height }, colorScheme: scheme, timezoneId: "UTC" });
        await ctx.addInitScript((ids) => localStorage.setItem("ctrlcenter:favorites", JSON.stringify(ids)), pins);
        for (const [board, look] of Object.entries(boards)) {
          // The hallway at every size in both schemes; the three other
          // weeks lay out the same in the dark, so one size shows their
          // colours.
          if (board !== "hall" && scheme === "dark" && width !== 1280) continue;
          const where = `/b/${board}?kiosk at ${width}x${height} (${scheme})`;
          await run(ctx, `/b/${board}?kiosk`, `ambient-${board}-${width}x${height}-${scheme}`, async (page) => {
            // The fonts settle what fits, and the view lays itself out
            // over a few frames: what's still wrong once it has is wrong.
            await page.evaluate(() => document.fonts.ready);
            const settled = await eventually(page, () => always(page), (wrong) => wrong.length === 0, 8_000);
            for (const problem of settled.state) failures.push(`${where}: ${problem}`);
            await look(page, (problem) => failures.push(`${where}: ${problem}`));
          });
        }
        await ctx.close();
      }
    }
    console.log("ok    the ambient view at three sizes: a busy week with a feed, a quiet one, one without the weather, and a calendar that can't be read");

    // What the second try-out called broken (#892), on a 4:3 tablet on its
    // side and upright. With seventeen apps pinned, the favorites wrapped
    // onto a second row that left the week "1 event" a day and the panels
    // strips, and the eleventh on were dropped. The apps that make them up
    // to seventeen are this check's own, never monitored, and are taken
    // away after it: the later phases expect the list as it was. For
    // everyone, said outright: a new app is for members until it's set
    // otherwise, and a kiosk, signed out, rightly leaves those out.
    const added = [];
    try {
      const open = apps.filter((a) => !a.private).map((a) => a.id);
      for (let n = 1; open.length + added.length < 17; n++) {
        const made = await admin.request.post(`${base}/api/apps`, {
          headers: { Origin: base },
          data: { name: `Wall tablet ${n}`, url: `https://wall-${n}.example.com`, monitor: false, private: false },
        });
        if (!made.ok()) throw new Error(`adding an app to pin failed: HTTP ${made.status()}`);
        added.push((await made.json()).id);
      }
      const many = [...open, ...added];
      for (const [width, height] of [
        [1080, 810],
        [810, 1080],
      ]) {
        const ctx = await browser.newContext({ viewport: { width, height }, timezoneId: "UTC" });
        await ctx.addInitScript((ids) => localStorage.setItem("ctrlcenter:favorites", JSON.stringify(ids)), many);
        const where = `/b/hall?kiosk at ${width}x${height} with ${many.length} favorites`;
        await run(ctx, "/b/hall?kiosk", `ambient-favorites-${width}x${height}-light`, async (page) => {
          await page.evaluate(() => document.fonts.ready);
          await page.getByRole("navigation", { name: "Favorites" }).waitFor({ timeout: 10_000 });
          const settled = await eventually(page, () => always(page), (wrong) => wrong.length === 0, 8_000);
          for (const problem of settled.state) failures.push(`${where}: ${problem}`);
          const seen = await eventually(
            page,
            () =>
              page.evaluate((pinned) => {
                const wrong = [];
                const nav = document.querySelector('nav[aria-label="Favorites"]');
                const links = [...nav.querySelectorAll("a")];
                // Every one is there, a row of them on show at a time.
                if (links.length !== pinned) wrong.push(`${links.length} of ${pinned} favorites are on it`);
                const rows = [...nav.querySelectorAll("[data-ambient-row]")];
                if (rows.length < 2) wrong.push("more favorites than a row holds don't take turns");
                const on = rows.filter((r) => r.getAttribute("data-ambient-row") === "on");
                if (rows.length && on.length !== 1) wrong.push(`${on.length} rows of favorites are on show`);
                const tiles = [...(on[0]?.querySelectorAll("a") ?? [])].map((a) => a.getBoundingClientRect());
                if (new Set(tiles.map((t) => Math.round(t.top))).size > 1) wrong.push("the favorites on show are on more than one row");
                if (tiles.some((t) => t.left < 0 || t.right > innerWidth)) wrong.push("a favorite on show runs off the screen");
                if (!document.querySelector('[data-ambient-dots="favorites"]')) wrong.push("nothing shows which row of favorites is on");
                // The clock's row is one row: the ring isn't under it.
                const ring = document.querySelector("[data-ambient-ring]")?.getBoundingClientRect();
                const zones = document.querySelector('[aria-label="World clocks"]')?.getBoundingClientRect();
                if (innerWidth > innerHeight && ring && zones && ring.top > zones.bottom) wrong.push("the status ring fell under the clock's row");
                // The week keeps its events' names, and a panel its height.
                const week = document.querySelector("[data-ambient-week]");
                if (!week || week.closest('[data-ambient-page="off"]')) wrong.push("the week isn't on show");
                else if (/\d+ events?\b/.test(week.innerText)) wrong.push("the week counts a day's events in place of naming them");
                else if (week.querySelectorAll("[data-event]").length < 3) wrong.push("the week names fewer than three events");
                const least = Math.max(0.21 * Math.min(innerWidth, innerHeight), 148);
                for (const panel of document.querySelectorAll('[data-ambient-page="on"] [data-ambient-panel]')) {
                  const height = panel.getBoundingClientRect().height;
                  if (height < least - 1) wrong.push(`a panel is a strip ${Math.round(height)}px high`);
                }
                // A list has no more pages than items.
                for (const panel of document.querySelectorAll("[data-ambient-panel]")) {
                  const dots = panel.querySelectorAll(":scope > span .ring-inset").length;
                  const items = panel.querySelectorAll("ul.ambient-pages > *").length;
                  if (items > 0 && dots > items) wrong.push(`a list of ${items} has ${dots} pages`);
                }
                return wrong;
              }, many.length),
            (wrong) => wrong.length === 0,
            8_000
          );
          for (const problem of seen.state) failures.push(`${where}: ${problem}`);
        });
        await ctx.close();
      }
      console.log(`ok    the ambient view with ${many.length} favorites pinned: one row of them in turn, and the week and the panels keep their room`);
    } catch (e) {
      failures.push(`ambient favorites: ${e instanceof Error ? e.message.split("\n")[0] : e}`);
    } finally {
      for (const id of added) {
        const gone = await admin.request.delete(`${base}/api/apps/${id}`, { headers: { Origin: base } });
        if (!gone.ok()) failures.push(`ambient: taking away an app added for the favorites failed: HTTP ${gone.status()}`);
      }
    }

    // An overfull week, ten events a day: each day listed two, cut short,
    // and counted the rest for ever. The hallway's own calendar reads the
    // overfull one for this, and is put back after: every other calendar
    // on the instance is on /calendar too.
    {
      const sources = fakeSources(fakeServices.base);
      const week = (url) =>
        admin.request.put(`${base}/api/widgets/hall-week`, {
          headers: { Origin: base },
          data: { id: "hall-week", type: "calendar", url, count: 5, homeView: "agenda", hideWhenEmpty: false, username: "", password: "" },
        });
      try {
        const set = await week(sources.calendar.overfull);
        if (!set.ok()) throw new Error(`giving the hallway an overfull calendar failed: HTTP ${set.status()}`);
        for (const [width, height] of [
          [1080, 810],
          [810, 1080],
        ]) {
          const ctx = await browser.newContext({ viewport: { width, height }, timezoneId: "UTC" });
          await ctx.addInitScript((ids) => localStorage.setItem("ctrlcenter:favorites", JSON.stringify(ids)), pins);
          const where = `/b/hall?kiosk at ${width}x${height} with an overfull week`;
          await run(ctx, "/b/hall?kiosk", `ambient-overfull-${width}x${height}-light`, async (page) => {
            await page.evaluate(() => document.fonts.ready);
            await page.locator("[data-ambient-week] [data-week-page]").first().waitFor({ state: "attached", timeout: 15_000 });
            // As the stage is first shown is how it stays (#905: the week
            // was drawn squeezed beside the panels, then took the screen a
            // moment later): which page is on, and where the week is.
            const laid = () =>
              page.evaluate(() => {
                const week = [...document.querySelectorAll("[data-ambient-week]")].find((w) => !w.closest('[data-ambient-page="off"]'));
                const box = week?.getBoundingClientRect();
                return {
                  pages: [...document.querySelectorAll("[data-ambient-page]")].map((p) => p.getAttribute("data-ambient-page")).join(" "),
                  week: box ? [box.top, box.height].map(Math.round).join("+") : "off show",
                };
              });
            await page.locator(".ambient[data-ambient-ready]").waitFor({ timeout: 10_000 });
            const shown = await laid();
            await page.waitForTimeout(1_500);
            const after = await laid();
            if (after.pages !== shown.pages || after.week !== shown.week)
              failures.push(`${where}: the stage was first shown with its pages "${shown.pages}" and the week at ${shown.week}, and a moment later they were "${after.pages}" and ${after.week}`);
            const settled = await eventually(page, () => always(page), (wrong) => wrong.length === 0, 8_000);
            for (const problem of settled.state) failures.push(`${where}: ${problem}`);
            // The day after today, which has all ten still ahead of it.
            const day = () =>
              page.evaluate(() => {
                const day = document.querySelectorAll("[data-ambient-week] [data-day]")[1];
                const on = day.querySelector('[data-week-page="on"]');
                // A name down to one line, and cut: in a column, where the
                // time takes the first line of two, or beside its time.
                const cut = (e) => {
                  const clamp = Number(getComputedStyle(e).webkitLineClamp) || 0;
                  const name = e.lastElementChild;
                  return clamp > 0 ? clamp < 3 && e.scrollHeight > e.clientHeight + 1 : name.scrollWidth > name.clientWidth + 1;
                };
                const shown = [...(on?.querySelectorAll("[data-event]") ?? [])];
                return {
                  events: day.querySelectorAll("[data-event]").length,
                  pages: day.querySelectorAll("[data-week-page]").length,
                  on: shown.map((e) => e.innerText.replace(/\s+/g, " ").trim()),
                  cut: shown.filter(cut).map((e) => e.innerText.replace(/\s+/g, " ").trim()),
                  count: [...day.querySelectorAll("[data-week-count]")].find((c) => c.getBoundingClientRect().width > 0 && !c.closest('[data-week-page="off"]'))?.innerText ?? "",
                  text: day.innerText,
                  shown: !day.closest('[data-ambient-page="off"]'),
                };
              });
            const first = await eventually(page, day, (d) => d.shown && d.on.length > 0, 60_000);
            if (!first.ok) {
              failures.push(`${where}: the week never came on show`);
              return;
            }
            const { events, pages, on, cut, count, text } = first.state;
            if (events !== 10) failures.push(`${where}: a day of ten events carries ${events}`);
            if (pages < 2) failures.push(`${where}: a day of ten events has ${pages} page`);
            if (/\d+ more|\d+ events?\b/.test(text)) failures.push(`${where}: a day counts its events in place of turning to them`);
            if (!/^\d+(–\d+)? of 10$/.test(count)) failures.push(`${where}: a day says "${count}" for which of its events are on show`);
            // On its side, where a day is a narrow column, a name keeps
            // two lines: one line of it said "Quarte…", "Appoin…".
            if (width > height && cut.length > 0) failures.push(`${where}: a name is cut to one line of its column (${cut.join("; ")})`);
            // It turns to the day's next events by itself.
            const turned = await eventually(page, day, (d) => d.shown && d.on.length > 0 && d.on.join() !== on.join(), 45_000);
            if (!turned.ok) failures.push(`${where}: the day never turned to its next events`);
            else if (turned.state.count === count) failures.push(`${where}: the day turned, and still says "${count}"`);
          });
          await ctx.close();
        }
        console.log("ok    an overfull week on the ambient view turns pages through each day's events");
      } catch (e) {
        failures.push(`ambient overfull week: ${e instanceof Error ? e.message.split("\n")[0] : e}`);
      } finally {
        const back = await week(sources.calendar.ordinary);
        if (!back.ok()) failures.push(`ambient: putting the hallway's calendar back failed: HTTP ${back.status()}`);
      }
    }

    // More than fit take turns, on their own; a tap holds what's on show,
    // and another lets it go. Upright, the hallway's four panels are two
    // pages of two.
    {
      const ctx = await browser.newContext({ viewport: { width: 800, height: 1280 }, timezoneId: "UTC" });
      await ctx.addInitScript((ids) => localStorage.setItem("ctrlcenter:favorites", JSON.stringify(ids)), pins);
      const page = await ctx.newPage();
      try {
        await page.goto(`${base}/b/hall?kiosk`);
        const on = () => page.locator("[data-ambient-page]").evaluateAll((els) => els.map((e) => e.getAttribute("data-ambient-page")).join(" "));
        await page.locator('[data-ambient-page="off"]').first().waitFor({ state: "attached", timeout: 10_000 });
        const first = await on();
        if (first !== "on off") throw new Error(`four panels upright are on pages "${first}", not two`);
        const hold = page.getByRole("button", { name: "Hold what's on show" });
        // A button to press from a step away, under the stage and clear of
        // the favorites (#883: it was ten pixels, in the gap between them;
        // #905: a chip of 88 by 44 with print smaller than the line beside
        // it). At the end of their row, clear of the stage and of the
        // screen's edge. The stage's dots are under the stage they count,
        // not by the button (#892: inside it; #905: beside it, over the
        // favorites' own).
        await page.getByRole("navigation", { name: "Favorites" }).waitFor({ timeout: 10_000 });
        const placed = await eventually(
          page,
          () =>
            page.evaluate(() => {
              const box = (el) => el?.getBoundingClientRect();
              const hold = document.querySelector("button[aria-label=\"Hold what's on show\"]");
              const button = box(hold);
              const stage = box(document.querySelector("[data-ambient-stage]"));
              const tiles = [...document.querySelectorAll('nav[aria-label="Favorites"] a')].map(box);
              if (!button || !stage || tiles.length === 0) return "it isn't on the page";
              // 7% of the screen's shorter side tall, and its word at a
              // size to read from there.
              const side = Math.min(innerWidth, innerHeight);
              if (button.width < 0.15 * side || button.height < 0.065 * side) return `it's ${Math.round(button.width)}x${Math.round(button.height)}px on a ${innerWidth}x${innerHeight} screen`;
              const print = parseFloat(getComputedStyle(hold).fontSize);
              if (print < 0.022 * side) return `its word is set at ${print}px`;
              if (button.top < stage.bottom + 4) return "it touches the stage";
              if (button.bottom > innerHeight - 8) return `it's ${Math.round(innerHeight - button.bottom)}px from the screen's edge`;
              if (tiles.some((t) => t.left < button.right && t.right > button.left && t.top < button.bottom && t.bottom > button.top)) return "it lies over a favorite";
              const dots = [...document.querySelectorAll('[data-ambient-dots="stage"]')];
              if (dots.length !== 1) return `the stage has ${dots.length} rows of dots`;
              const row = box(dots[0]);
              if (hold.parentElement.contains(dots[0]) || document.querySelector("[data-ambient-foot]").contains(dots[0])) return "the stage's dots are by the Hold button";
              if (row.top < stage.bottom || row.bottom > Math.min(...tiles.map((t) => t.top))) return "the stage's dots aren't between the stage and the favorites";
              if (Math.abs((row.left + row.right) / 2 - (stage.left + stage.right) / 2) > 2) return "the stage's dots aren't under its middle";
              return "";
            }),
          (wrong) => wrong === "",
          5_000
        );
        if (!placed.ok) throw new Error(`the Hold button: ${placed.state}`);
        // A tap on a panel holds it.
        await page.locator('[data-ambient-page="on"] [data-ambient-panel]').first().click();
        if ((await hold.getAttribute("aria-pressed")) !== "true") throw new Error("a tap didn't hold what's on show");
        await page.screenshot({ path: path.join(OUT, "ambient-held-light.png") });
        await page.waitForTimeout(1_000);
        // From the keyboard, the button lets it go.
        await hold.focus();
        await page.keyboard.press("Enter");
        if ((await hold.getAttribute("aria-pressed")) !== "false") throw new Error("the Hold button didn't let go");
        const turned = await eventually(page, on, (state) => state === "off on", 45_000);
        if (!turned.ok) throw new Error("the second page of panels never took its turn");
        // Every panel stays in the page for a screen reader, whichever is on.
        if ((await page.getByRole("region", { name: "Coming up" }).count()) !== 1) throw new Error("a panel off show left the page");
        console.log(`ok    the ambient view's panels take turns (${Math.round(turned.ms / 1000)}s), and a tap holds them`);
      } catch (e) {
        await page.screenshot({ path: path.join(OUT, "ambient-turns-failed.png") }).catch(() => {});
        failures.push(`ambient turns: ${e instanceof Error ? e.message.split("\n")[0] : e}`);
      } finally {
        await ctx.close();
      }
    }

    // With reduced motion they swap without moving.
    {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: "reduce", timezoneId: "UTC" });
      const page = await ctx.newPage();
      try {
        await page.goto(`${base}/b/hall?kiosk`);
        await page.locator(".ambient-turn").first().waitFor({ state: "attached", timeout: 10_000 });
        const moving = await page.locator(".ambient-turn").evaluateAll((els) => els.filter((e) => getComputedStyle(e).transitionDuration.split(",").some((d) => parseFloat(d) > 0)).length);
        if (moving > 0) failures.push(`ambient: ${moving} parts still animate with reduced motion`);
        else console.log("ok    the ambient view swaps without animation with reduced motion");
      } finally {
        await ctx.close();
      }
    }

    // A slow source doesn't hold the page (#883: a slow calendar kept the
    // whole kiosk, the clock included, blank for twelve seconds). The
    // board's feed answers after four: the page comes without it, not
    // saying that it can't be read, and has its headlines soon after
    // without being opened again. (That the status ring's late arrival
    // moves nothing is the status phase's to see, which has status checks
    // on: ambientRing.)
    {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, timezoneId: "UTC" });
      const page = await ctx.newPage();
      try {
        // By an address nothing has read: a feed read once is kept, and an
        // earlier phase may have opened the board.
        const cold = await admin.request.put(`${base}/api/widgets/hall-slow-news`, {
          headers: { Origin: base },
          data: { id: "hall-slow-news", type: "feed", title: "Late news", urls: [`${fakeSources(fakeServices.base).news.slow}?unread=${Date.now()}`], count: 6, summaries: false, reading: "shown" },
        });
        if (!cold.ok()) throw new Error(`giving the slow feed a new address failed: HTTP ${cold.status()}`);
        const html = await (await fetch(`${base}/b/hall-slow?kiosk`)).text();
        if (!html.includes("Rotate the offsite drive")) throw new Error("the page came without the rest of the board");
        if (html.includes("Riverside park reopens")) throw new Error("the page waited for its slow feed");
        if (/Can(&#x27;|')t read/.test(html)) throw new Error("the page says the feed can't be read while it waits for it");
        await page.goto(`${base}/b/hall-slow?kiosk`);
        await page.getByText("Riverside park reopens").first().waitFor({ timeout: 40_000 });
        if (/Can't read/.test(await text(page))) throw new Error("a feed that answered late is said to be unreadable");
        console.log("ok    the ambient view comes without a slow feed, and has its headlines once it has answered");
      } catch (e) {
        await page.screenshot({ path: path.join(OUT, "ambient-slow-failed.png") }).catch(() => {});
        failures.push(`ambient slow source: ${e instanceof Error ? e.message.split("\n")[0] : e}`);
      } finally {
        await ctx.close();
      }
    }

    // A slow calendar keeps its place without taking the screen (#904: while
    // it was read the week held half the screen with one small line in it,
    // and ten seconds after its events came the whole screen was laid out
    // again). Its week stands as tall as an ordinary one meanwhile, so for
    // the sample household's, which is one, nothing moves: not from what the
    // server drew to what the tablet makes of it (the foot used to come
    // after the page, and push the panels down), not when the events come,
    // and not at the turn after, when what was kept is let go. On a tablet
    // on its side with favorites pinned, and upright with none, where the
    // foot is the line that says how to have some: the page is marked for
    // that before it's drawn, so the foot starts with that line's room, not
    // a row of favorites'. Upright it's looked at from the tablet's own
    // layout on: the server can't know how many panels go across there.
    {
      const sources = fakeSources(fakeServices.base);
      const late = (url) =>
        admin.request.put(`${base}/api/widgets/hall-late-week`, {
          headers: { Origin: base },
          data: { id: "hall-late-week", type: "calendar", url, count: 5, homeView: "agenda", hideWhenEmpty: false, username: "", password: "" },
        });
      // Where the week, the panels on show and the foot are: each its top,
      // height, left and width.
      const places = (page) =>
        page.evaluate(() => {
          const box = (el) => {
            const r = el.getBoundingClientRect();
            return [r.top, r.height, r.left, r.width].map(Math.round);
          };
          const one = (part) => {
            const el = document.querySelector(part);
            return el ? box(el) : null;
          };
          return {
            week: one("[data-ambient-week]"),
            panels: [...document.querySelectorAll('[data-ambient-page="on"] [data-ambient-panel]')].map(box),
            foot: one("[data-ambient-foot]"),
            reading: document.querySelector("[data-ambient-week] [data-ambient-reading]") !== null,
            stage: document.querySelector("[data-ambient-stage]")?.clientHeight ?? 0,
          };
        });
      const at = (box) => (box ? `${box[0]}+${box[1]} (${box[2]}+${box[3]} across)` : "nowhere");
      const differs = (a, b, by) => (a === null) !== (b === null) || (a !== null && a.some((n, i) => Math.abs(n - b[i]) > by));
      // What moved between two looks, by more than `by` pixels.
      const moved = (was, now, by) => {
        const out = [];
        if (differs(was.week, now.week, by)) out.push(`the week went from ${at(was.week)} to ${at(now.week)}`);
        if (differs(was.foot, now.foot, by)) out.push(`the foot went from ${at(was.foot)} to ${at(now.foot)}`);
        if (was.panels.length !== now.panels.length) out.push(`${was.panels.length} panels became ${now.panels.length}`);
        else was.panels.forEach((box, i) => differs(box, now.panels[i], by) && out.push(`a panel went from ${at(box)} to ${at(now.panels[i])}`));
        return out;
      };
      const found = failures.length;
      try {
        for (const [width, height, pinned] of [
          [1280, 800, true],
          [800, 1280, false],
        ]) {
          const where = `ambient slow calendar at ${width}x${height}`;
          // By an address nothing has read: a calendar read once is kept.
          const cold = await late(`${sources.calendar.slow}?unread=${Date.now()}`);
          if (!cold.ok()) throw new Error(`giving the slow calendar a new address failed: HTTP ${cold.status()}`);
          let drawn = null;
          if (width > height) {
            // What the server drew, before any of the page's script has run.
            const still = await browser.newContext({ viewport: { width, height }, timezoneId: "UTC", javaScriptEnabled: false });
            try {
              const page = await still.newPage();
              await page.goto(`${base}/b/hall-late?kiosk`);
              await page.evaluate(() => document.fonts.ready);
              drawn = await places(page);
              // Laid out, and kept out of sight until the page's script
              // has measured it (#905): the clock is all that's shown, and
              // where the cards are drawn where they'll stand (the week
              // over a row of panels, on a tablet on its side), their
              // frames with nothing in them (#926).
              const seen = await page.evaluate(() => ["[data-ambient-clock]", "[data-ambient-stage]", "[data-ambient-foot]"].map((part) => getComputedStyle(document.querySelector(part)).opacity).join(" "));
              const early = await page.evaluate(() => document.querySelector("[data-ambient-stage]").hasAttribute("data-ambient-early"));
              if (!early) failures.push(`${where}: the server didn't draw the week and the panels where they'll stand`);
              if (seen !== (early ? "1 1 0" : "1 0 0")) failures.push(`${where}: before the page's script has run, the clock, the stage and the foot are shown at ${seen}`);
              if (early) {
                const frames = await page.evaluate(() =>
                  [...document.querySelectorAll('[data-ambient-stage] .glass-card')].filter((c) => !c.closest('[data-ambient-page="off"]')).map((card) => ({ card: getComputedStyle(card).visibility, inside: [...card.children].map((c) => getComputedStyle(c).visibility).join(" ") }))
                );
                if (frames.length === 0 || frames.some((f) => f.card !== "visible")) failures.push(`${where}: before the page's script has run, the cards' frames aren't all shown`);
                if (frames.some((f) => f.inside.split(" ").some((v) => v !== "hidden"))) failures.push(`${where}: before the page's script has run, what's in the cards is shown`);
              }
              await page.screenshot({ path: path.join(OUT, `ambient-late-${width}x${height}-drawn.png`) });
            } finally {
              await still.close();
            }
            if (!drawn.reading) throw new Error("the page waited for its slow calendar");
          }
          const ctx = await browser.newContext({ viewport: { width, height }, timezoneId: "UTC" });
          // Unpinned, it has an app pinned that this board doesn't offer,
          // as another board's would be (the review of #819: by any pin,
          // the view kept the favorites' room over an empty band).
          await ctx.addInitScript((ids) => localStorage.setItem("ctrlcenter:favorites", JSON.stringify(ids)), pinned ? pins : ["an-app-of-another-board"]);
          // The view's mark, as the line of script at its start set it,
          // before the page's own script had the view (the review of #819:
          // read after the page settled, it was the view's own, set from
          // the favorites once read, and said nothing of whether that line
          // ran). A view React has taken over carries its fiber. And what
          // the page's Content-Security-Policy turned down.
          await ctx.addInitScript(() => {
            const seen = (window.__ambientPins = { value: null, before: null });
            const csp = (window.__cspRefused = []);
            document.addEventListener("securitypolicyviolation", (e) => {
              csp.push(`${e.violatedDirective} ${e.blockedURI || "inline"}${e.sourceFile ? ` (${e.sourceFile}:${e.lineNumber})` : ""}`);
            });
            new MutationObserver((records, observer) => {
              const view = document.querySelector(".ambient");
              if (!view || !view.hasAttribute("data-ambient-pins")) return;
              seen.value = view.getAttribute("data-ambient-pins");
              seen.before = !Object.keys(view).some((k) => k.startsWith("__reactFiber"));
              observer.disconnect();
            }).observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-ambient-pins"] });
          });
          const page = await ctx.newPage();
          try {
            await page.goto(`${base}/b/hall-late?kiosk`);
            await page.evaluate(() => document.fonts.ready);
            await (pinned ? page.getByRole("navigation", { name: "Favorites" }) : page.locator(".ambient[data-ambient-ready]")).waitFor({ timeout: 10_000 });
            await page.waitForTimeout(800);
            // Measured by now, and on show.
            const seen = await eventually(page, () => page.evaluate(() => ["[data-ambient-stage]", "[data-ambient-foot]"].map((part) => getComputedStyle(document.querySelector(part)).opacity).join(" ")), (shown) => shown === "1 1", 5_000);
            if (!seen.ok) failures.push(`${where}: a second after the page came, the stage and the foot are shown at ${seen.state}`);
            const read = await places(page);
            await page.screenshot({ path: path.join(OUT, `ambient-late-${width}x${height}-reading.png`) });
            if (!read.reading) throw new Error("the calendar had answered before its week was looked at");
            if (!read.week || read.panels.length === 0 || !read.foot) throw new Error(`a part of the board is missing while its calendar is read (the week ${at(read.week)}, ${read.panels.length} panels, the foot ${at(read.foot)})`);
            // Marked by the line of script, before the page's own script
            // ran: "some" with this board's apps pinned, "none" with only
            // another's. Nothing refused by the policy.
            const mark = await page.evaluate(() => ({ ...window.__ambientPins, refused: window.__cspRefused }));
            const want = pinned ? "some" : "none";
            if (mark.value !== want || mark.before !== true)
              failures.push(`${where}: before the page's script ran, the view was marked ${mark.value === null ? "with nothing" : `"${mark.value}"`}${mark.before === false ? " (only once React had it)" : ""}, not "${want}"`);
            if (mark.refused.length) failures.push(`${where}: the page's Content-Security-Policy refused ${mark.refused.join(", ")}`);
            if (!pinned) {
              // The foot has the Hold button's room, not a row of
              // favorites' (#819: nor a line on how to pin some).
              if (read.foot[1] > 0.08 * height) failures.push(`${where}: the foot keeps ${read.foot[1]}px with nothing pinned`);
            }
            // On its side the most a week could take was over half the
            // stage. (Upright, seven rows are that with nothing on them.)
            if (width > height && read.week[1] > 0.5 * read.stage) failures.push(`${where}: a week still being read takes ${read.week[1]}px of a ${read.stage}px stage`);
            if (drawn) for (const what of moved(drawn, read, 1)) failures.push(`${where}: from what the server drew to the page as it settles, ${what}`);
            await page.locator("[data-ambient-week] [data-event]").first().waitFor({ state: "attached", timeout: 40_000 });
            await page.waitForTimeout(300);
            const arrived = await places(page);
            for (const what of moved(read, arrived, 1)) failures.push(`${where}: when its events came, ${what}`);
            if (pinned && (await page.getByRole("button", { name: "Hold what's on show" }).count()) === 0) failures.push(`${where}: nothing takes turns, so there's no hold to try`);
            else if (pinned) {
              // A hold keeps what's on show (#905: what waited for a turn
              // was let go under it all the same, so the panels grew and
              // their text was set again while "held"). Held past a turn,
              // nothing has moved and no text has changed size.
              const print = () => page.locator('[data-ambient-page="on"] .ambient-panel-body').evaluateAll((els) => els.map((e) => getComputedStyle(e).fontSize).join(" "));
              const hold = page.getByRole("button", { name: "Hold what's on show" });
              await hold.click();
              const held = { places: await places(page), print: await print() };
              await page.waitForTimeout(11_000);
              if ((await hold.getAttribute("aria-pressed")) !== "true") failures.push(`${where}: the hold let go by itself within eleven seconds`);
              for (const what of moved(held.places, await places(page), 0)) failures.push(`${where}: while held, ${what}`);
              if ((await print()) !== held.print) failures.push(`${where}: while held, the panels' text went from ${held.print} to ${await print()}`);
              await hold.click();
            }
            // Past the next turn (the news turns its pages), or a while on
            // where nothing turns. The week stays as tall as it stood
            // (#926: it grew then, and the panels under it moved).
            await page.waitForTimeout(11_000);
            const settled = await places(page);
            if ((await page.locator("[data-ambient-week-box]").getAttribute("data-ambient-week-box")) !== "held") failures.push(`${where}: the week is let go of the height it stood at, past the turn after its events came`);
            await page.screenshot({ path: path.join(OUT, `ambient-late-${width}x${height}-settled.png`) });
            // The week keeps what was kept for it. The foot lets go then what it kept and
            // didn't need (a second line of names, where its favorites'
            // take one), and the panels have that: nothing else changes.
            const freed = arrived.foot[1] - settled.foot[1];
            if (freed < -4) failures.push(`${where}: the foot grew ${-freed}px at the turn after its events came`);
            const due = { ...arrived, foot: settled.foot, panels: arrived.panels.map(([top, tall, left, wide]) => [top, tall + freed, left, wide]) };
            for (const what of moved(due, settled, 1)) failures.push(`${where}: at the turn after its events came, ${what}`);
            for (const problem of await always(page)) failures.push(`${where}: ${problem}`);
          } catch (e) {
            await page.screenshot({ path: path.join(OUT, `ambient-late-${width}x${height}-failed.png`) }).catch(() => {});
            throw e;
          } finally {
            await ctx.close();
          }
        }
        if (failures.length === found) console.log("ok    a slow calendar on the ambient view keeps an ordinary week's room: nothing moves when the page settles, when its events come, or at the turn after");
      } catch (e) {
        failures.push(`ambient slow calendar: ${e instanceof Error ? e.message.split("\n")[0] : e}`);
      } finally {
        const back = await late(sources.calendar.ordinary);
        if (!back.ok()) failures.push(`ambient: putting the late hallway's calendar back failed: HTTP ${back.status()}`);
      }
    }

    // What the keyboard shows lies clear of the clock (#905: Skip to
    // content, where every other page shows it, covered its first digit,
    // as a corner's ring had). And a favorite's name is at a size to read
    // (#905: 13px on a small tablet). How many apps are up, in the ring, is
    // the status phase's to see, which has status checks on: ambientRing.
    const before = failures.length;
    for (const [width, height] of [
      [1280, 800],
      [1024, 600],
      [800, 1280],
    ]) {
      const ctx = await browser.newContext({ viewport: { width, height }, timezoneId: "UTC" });
      await ctx.addInitScript((ids) => localStorage.setItem("ctrlcenter:favorites", JSON.stringify(ids)), pins);
      const page = await ctx.newPage();
      const where = `/b/hall?kiosk at ${width}x${height}`;
      try {
        await page.goto(`${base}/b/hall?kiosk`);
        await page.locator(".ambient[data-ambient-ready]").waitFor({ timeout: 10_000 });
        await page.getByRole("navigation", { name: "Favorites" }).waitFor({ timeout: 10_000 });
        await page.keyboard.press("Tab");
        const skip = await page.evaluate(() => {
          const link = document.activeElement;
          const box = link.getBoundingClientRect();
          const time = document.querySelector("[data-ambient-clock] span").getBoundingClientRect();
          // A digit's ink starts a seventh of its size under its line's top.
          return { text: link.textContent.trim(), over: Math.round(box.bottom - (time.top + time.height / 7)), wide: Math.round(box.width), tall: Math.round(box.height) };
        });
        if (skip.text !== "Skip to content") failures.push(`${where}: the first Tab stop is "${skip.text}"`);
        else if (skip.over > 0) failures.push(`${where}: Skip to content lies ${skip.over}px over the clock's first digit`);
        else if (skip.tall < 16 || skip.wide < 60) failures.push(`${where}: Skip to content is ${skip.wide}x${skip.tall}px`);
        const name = await page.locator('nav[aria-label="Favorites"] a > span:last-child').first().evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
        if (name < 15) failures.push(`${where}: a favorite's name is set at ${name}px`);
      } catch (e) {
        failures.push(`${where}: ${e instanceof Error ? e.message.split("\n")[0] : e}`);
      } finally {
        await ctx.close();
      }
    }
    if (failures.length === before) console.log("ok    on the ambient view Skip to content lies clear of the clock, and a favorite's name is at a size to read");

    // A kiosk is a visitor's view, whoever is signed in: what only the
    // admin sees isn't in the page, and nor is what a widget is fetched
    // with.
    {
      const html = await (await admin.request.get(`${base}/b/hall?kiosk`)).text();
      if (!html.includes("Sonarr 4K")) failures.push("/b/hall?kiosk: the public integration tile is missing for a signed-in admin");
      // The board's other tile, Radarr's, is the admin's alone.
      if (html.includes("Radarr")) failures.push("/b/hall?kiosk: an admin-only tile reached the kiosk");
      // Nor the admin's own site bar, by way of the 404 page's (#882): the
      // private board's name.
      if (/\bInfra\b/.test(html)) failures.push("/b/hall?kiosk: the admin's private board's name reached the kiosk");
      const leaked = [fakeServices.base, integrationUrl, "/household/"].filter((u) => u && html.includes(u.replace("http://", "")));
      if (leaked.length) failures.push(`/b/hall?kiosk: the page carries what its widgets are fetched with (${leaked.join(", ")})`);
      else console.log("ok    /b/hall?kiosk carries a visitor's view for the admin too, and no widget's address");
    }

    // The same board as a visitor gets it, from its editor (#1206): nothing
    // that's only the admin's, no row for favorites nobody pinned, and Done
    // back to the editor.
    await run(admin, "/admin/view-as/~visitor/b/hall", "view-as-visitor-light", async (page) => {
      // The page's source, not its text: a tile's name is drawn in capitals,
      // and what's only the admin's mustn't be in it at all.
      const seen = await page.content();
      if (!seen.includes("Sonarr 4K")) failures.push("View as a visitor: the public integration tile is missing");
      if (/\bRadarr\b/.test(seen)) failures.push("View as a visitor: an admin-only tile is shown");
      if (await page.getByRole("region", { name: "Favorites" }).isVisible()) failures.push("View as a visitor: Favorites takes a row with none pinned");
      const done = await page.getByRole("region", { name: "Viewing as a visitor" }).getByRole("link", { name: "Done" }).getAttribute("href");
      if (done !== "/b/hall?edit=1") failures.push(`View as a visitor: Done leads to ${done}`);
      // Its places on rows of about the same width where one can't hold them
      // (#1343): two of eleven had a row to themselves.
      const size = page.viewportSize();
      await page.setViewportSize({ width: 820, height: 1180 });
      const { rows, widest } = await page.locator("[data-view-as] nav").evaluate((nav) => {
        const boxes = [...nav.querySelectorAll("a")].map((a) => a.getBoundingClientRect());
        const tops = [...new Set(boxes.map((b) => Math.round(b.top)))];
        const wide = (row) => Math.max(...row.map((b) => b.right)) - Math.min(...row.map((b) => b.left));
        return { rows: tops.map((top) => Math.round(wide(boxes.filter((b) => Math.round(b.top) === top)))), widest: Math.max(...boxes.map((b) => b.width)) };
      });
      if (Math.max(...rows) - Math.min(...rows) > widest * 1.5) failures.push(`View as a visitor: its places are on rows ${rows.join(" and ")}px wide on a tablet`);
      await page.setViewportSize(size);
    });

    // The board's settings say what ambient shows of it, what it leaves
    // out, and lead to it.
    await run(admin, "/admin/boards?board=hall", "ambient-settings-light", async (page) => {
      await page.getByRole("button", { name: "Board settings", exact: true }).click();
      const list = (name) => page.getByRole("list", { name }).getByRole("listitem").allInnerTexts();
      const shows = (await list("Ambient shows")).join("\n");
      const out = (await list("It leaves out")).join("\n");
      for (const words of ["Header card.", "Its events, and what it's set to show beside them, on the week's seven days", "Its headlines, large", "Dates. Its dates, under Coming up", "House rules. Its words, large, in a panel of their own", "Elsewhere. Its first six clocks", "Sonarr 4K. Its headline as a large number", "App health.", "Favorites."]) {
        if (!shows.includes(words)) failures.push(`/admin/boards: Ambient shows doesn't list "${words}"`);
      }
      for (const words of ["Only admins see it", "Apps are for pressing"]) {
        if (!out.includes(words)) failures.push(`/admin/boards: what Ambient leaves out doesn't say "${words}"`);
      }
      const href = await page.getByRole("link", { name: "See the ambient view" }).getAttribute("href");
      if (href !== "/b/hall?kiosk") failures.push(`/admin/boards: See the ambient view leads to ${href}`);
      else console.log("ok    /admin/boards says what a board's ambient view shows and leaves out, with a link to it");
    });
  } catch (e) {
    failures.push(`ambient: ${e instanceof Error ? e.message.split("\n")[0] : e}`);
  } finally {
    await admin.close();
  }
}

// Nothing on a kiosk's ambient view moves when its status ring arrives
// (#883: it came after the page, and pushed the week and the panels down a
// fifth of the screen). Its place is kept, empty, until the first poll
// answers: here, seconds late. Run by the status phase, where status checks
// are on and the hallway's header card has a ring to show.
async function ambientRing() {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, timezoneId: "UTC" });
  await ctx.route("**/api/status", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 4_000));
    await route.continue().catch(() => {});
  });
  const page = await ctx.newPage();
  try {
    await page.goto(`${base}/b/hall?kiosk`);
    const ring = page.locator("[data-ambient-ring]");
    await ring.waitFor({ state: "attached", timeout: 10_000 });
    // How far down each part is, and how tall. (Across, the parts beside
    // the clock give way as its digits change with the minute.)
    const places = () =>
      page.evaluate(() =>
        ["[data-ambient-ring]", '[aria-label="World clocks"]', "[data-ambient-weather]", "[data-ambient-week]", "[data-ambient-panel]"]
          .map((part) => {
            const box = document.querySelector(part)?.getBoundingClientRect();
            return `${part} ${box ? `${Math.round(box.top)}+${Math.round(box.height)}` : "missing"}`;
          })
          .join("; ")
      );
    // Once the page has laid itself out, with the ring still empty.
    await page.evaluate(() => document.fonts.ready);
    await page.locator("[data-ambient-panel]").first().waitFor({ timeout: 10_000 });
    await page.waitForTimeout(1_000);
    const before = await places();
    if (before.includes("missing")) throw new Error(`a part of the hallway isn't on its kiosk (${before})`);
    if ((await ring.getAttribute("data-ambient-ring")) !== "waiting") throw new Error("the ring was filled before the first poll answered");
    if (/\bof \d+ up\b|operational|is down/.test(await ring.innerText())) throw new Error("the ring says how things are before it knows");
    await page.locator('[data-ambient-ring="known"]').waitFor({ timeout: 15_000 });
    await page.waitForTimeout(500);
    const after = await places();
    if (after !== before) throw new Error(`the page moved when the status ring arrived: ${before} became ${after}`);
    // How many are up is said inside the ring, at a size to read (#905: it
    // was 12px at every size), clear of the ring's own stroke.
    const said = await page.evaluate(() => {
      const up = document.querySelector("[data-ambient-up]");
      const round = up.closest("div").getBoundingClientRect();
      const box = up.getBoundingClientRect();
      const [x, y] = [round.left + round.width / 2, round.top + round.height / 2];
      const inner = (round.width * 47) / 120;
      const corners = [box.left, box.right].flatMap((cx) => [box.top, box.bottom].map((cy) => Math.hypot(cx - x, cy - y)));
      return { text: up.innerText, size: parseFloat(getComputedStyle(up).fontSize), out: Math.round(Math.max(...corners) - inner) };
    });
    if (said.size < 14) throw new Error(`"${said.text}" in the ring is set at ${said.size}px`);
    if (said.out > 0) throw new Error(`"${said.text}" runs ${said.out}px over the ring's stroke`);
    console.log("ok    the ambient view keeps the status ring's place, and nothing moves when it arrives");
  } catch (e) {
    await page.screenshot({ path: path.join(OUT, "ambient-ring-failed.png") }).catch(() => {});
    failures.push(`ambient ring: ${e instanceof Error ? e.message.split("\n")[0] : e}`);
  } finally {
    await ctx.close();
  }
}

// An API widget's Test (#302) fetches with the form's values and shows what
// the widget would.
async function apiWidgetTest(ctx) {
  const page = await ctx.newPage();
  try {
    // In the widget's own editor on Boards & widgets (#588).
    await page.goto(`${base}/admin/boards?edit=health-api`);
    await page.getByRole("button", { name: "Test", exact: true }).click();
    const shows = page.getByText("What the widget shows").locator("..");
    await shows.getByText("ok", { exact: true }).waitFor({ timeout: 15_000 });
    await shows.locator("..").screenshot({ path: path.join(OUT, "api-widget-test-light.png") });
    console.log("ok    the API widget's Test shows the mapped value");
  } catch (e) {
    failures.push(`API widget Test: ${e instanceof Error ? e.message.split("\n")[0] : e}`);
  } finally {
    await page.close();
  }
}

// A to-do list (#1438): what an admin puts on it is there for a visitor to
// read, who gets nothing to change it with. Emptied again at the end.
async function sharedList(ctx) {
  const page = await ctx.newPage();
  try {
    await page.goto(`${base}/b/media`);
    const saved = () => page.waitForResponse((r) => r.url().endsWith("/api/todo/errands") && r.request().method() === "PATCH" && r.ok(), { timeout: 15_000 });
    const field = page.getByRole("textbox", { name: "Add to Errands" });
    await field.fill("Return the library books");
    await Promise.all([saved(), field.press("Enter")]);
    await Promise.all([saved(), page.getByRole("checkbox", { name: "Return the library books" }).check()]);
    const seen = await (await fetch(`${base}/b/media`)).text();
    if (!seen.includes("Return the library books")) throw new Error("a visitor doesn't see what's on it");
    if (seen.includes("Add to Errands")) throw new Error("a visitor is offered to add to it");
    await page.reload();
    if (!(await page.getByRole("checkbox", { name: "Return the library books" }).isChecked())) throw new Error("what was ticked isn't after a reload");
    await Promise.all([saved(), page.getByRole("button", { name: "Clear 1 ticked" }).click()]);
    console.log("ok    a to-do list keeps what's put on it, and a visitor only reads it");
  } catch (e) {
    failures.push(`the to-do list: ${e instanceof Error ? e.message.split("\n")[0] : e}`);
  } finally {
    await page.close();
  }
}

// The embed cards (#1439), as a visitor has them: a page is drawn in its
// frame, scripts and all, under a policy that names its address alone and
// isn't the board's; one that refuses to be framed says so, and so does one
// the browser held back, as it leads to an address the card wasn't given.
async function embeddedPages() {
  const ctx = await browser.newContext({ baseURL: base });
  const page = await ctx.newPage();
  try {
    const answer = await page.goto(`${base}/b/frames`);
    const { origin } = new URL(fakeServices.base);
    if (answer.headers()["content-security-policy"].includes(origin)) throw new Error("the board's own policy names the page");
    const card = (title) => page.locator("section", { has: page.locator(`:scope > div > :text-is("${title}")`) });
    await card("Solar panels").scrollIntoViewIfNeeded();
    const wrapper = card("Solar panels").frameLocator("iframe");
    await wrapper.frameLocator("iframe").getByRole("img", { name: "Most at one in the afternoon" }).waitFor({ timeout: 15_000 });
    const sandbox = await wrapper.locator("iframe").getAttribute("sandbox");
    if (sandbox !== "allow-scripts") throw new Error(`the frame's sandbox is "${sandbox}"`);
    const policy = (await ctx.request.get(`${base}/api/embed/graph`)).headers()["content-security-policy"];
    if (!policy.split("; ").includes(`frame-src ${origin}`)) throw new Error(`the frame's policy is "${policy}"`);
    await card("Refusing page").getByText("doesn't let itself be shown inside another page").waitFor({ timeout: 5_000 });
    await card("Moving page").scrollIntoViewIfNeeded();
    await card("Moving page").getByText("sends you on to").waitFor({ timeout: 15_000 });
    await card("Page that's down").scrollIntoViewIfNeeded();
    await card("Page that's down").getByText("doesn't answer.").waitFor({ timeout: 15_000 });
    console.log("ok    an embed card shows its page, and says when it can't");
  } catch (e) {
    await page.screenshot({ path: path.join(OUT, "embed-failed.png"), fullPage: true }).catch(() => {});
    failures.push(`embedded pages: ${e instanceof Error ? e.message.split("\n")[0] : e}`);
  } finally {
    await ctx.close();
  }
}

// The layout editor's tray (#315): an empty widget shown from it can be
// hidden again, and Show moves focus to where the widget landed. Undone at
// the end, so the later phases see the stock board.
async function editorTray(ctx) {
  const page = await ctx.newPage();
  try {
    await page.goto(`${base}/?edit=1`);
    await page.locator("[data-widget-id]").first().waitFor({ timeout: 10_000 });
    // Those on other boards are folded away (#1182).
    const others = page.locator("summary", { hasText: /(on another board|on your other boards)$/ });
    if (await others.count()) await others.click();
    await page.getByRole("button", { name: "Show Notes" }).click();
    await page.getByText("Shown when it has content").first().waitFor({ timeout: 5_000 });
    await page.getByRole("button", { name: "Hide Notes" }).click();
    await page.getByRole("button", { name: "Show Clock" }).click();
    await page.waitForFunction(() => document.activeElement?.getAttribute("data-widget-id") === "clock", null, {
      timeout: 5_000,
    });
    for (let i = 0; i < 3; i++) await page.keyboard.press("Control+z");
    await page.getByRole("button", { name: "Show Clock" }).waitFor({ timeout: 5_000 });
    // Drag a card by its body (#312): the drop lands where the preview
    // showed, and one undo takes it back.
    const order = () =>
      page.evaluate(() =>
        Array.from(document.querySelectorAll("main .grid > [data-widget-id]")).map((e) => e.dataset.widgetId)
      );
    const before = await order();
    // Playwright scrolled the tray's Show button into view, and the landing
    // scroll (smooth) may still be running: back to the top, where both cards
    // of the drag are on screen. The page no longer snaps there on its own
    // (#341).
    await page.waitForTimeout(600);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(200);
    const from = await page.locator('main .grid > [data-widget-id="headerCard"]').boundingBox();
    const to = await page.locator('main .grid > [data-widget-id="greeting"]').boundingBox();
    await page.mouse.move(from.x + 40, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x + 40, from.y + from.height / 2 - 20, { steps: 4 });
    await page.mouse.move(to.x + 20, to.y + 10, { steps: 15 });
    await page.waitForTimeout(300);
    const preview = await order();
    await page.mouse.up();
    const dropped = await order();
    if (dropped.join() === before.join() || dropped.join() !== preview.join())
      throw new Error(`drag: ${before} → preview ${preview} → dropped ${dropped}`);
    await page.keyboard.press("Control+z");
    if ((await order()).join() !== before.join()) throw new Error("drag: undo didn't restore the order");
    // Past the autosave's debounce, then its save.
    await page.waitForTimeout(1_500);
    await page.getByText("Saved").first().waitFor({ timeout: 10_000 });
    console.log("ok    the editor tray works, and a dragged card lands where its preview showed");
  } catch (e) {
    failures.push(`editor tray: ${e instanceof Error ? e.message.split("\n")[0] : e}`);
  } finally {
    await page.close();
  }
}

// A phone's own arrangement (#828), made on a wide screen: a phone gets the
// order and goes without the card left out, the wide page doesn't change by a
// pixel, and what the editor drew is as tall as what the phone shows. Reset at
// the end, so the later phases see the stock board.
async function phoneLayout(ctx) {
  const page = await ctx.newPage();
  const wide = await ctx.newPage();
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, storageState: await ctx.storageState() });
  // The cards on show, from the top, each by its heading or first words.
  const boxes = (p) =>
    p.evaluate(() => {
      const grid = document.querySelector("main .grid");
      return [...grid.children]
        .map((e) => ({ e, r: e.getBoundingClientRect() }))
        .filter(({ r }) => r.height > 0)
        .sort((a, b) => a.r.y - b.r.y || a.r.x - b.r.x)
        .map(({ r }) => [r.x, r.y + window.scrollY, r.width, r.height].map(Math.round).join(","));
    });
  const saved = async () => {
    // Past the autosave's debounce, then its save.
    await page.waitForTimeout(1_500);
    await page.getByText("Saved").first().waitFor({ timeout: 10_000 });
  };
  try {
    await wide.goto(base);
    await wide.waitForTimeout(500);
    const before = await boxes(wide);
    await page.goto(`${base}/?edit=1`);
    await page.locator("[data-widget-id]").first().waitFor({ timeout: 10_000 });
    await page.getByRole("button", { name: "Phone", exact: true }).click();
    const cards = page.locator("[data-phone-view] > [data-widget-id]");
    const ids = () => cards.evaluateAll((l) => l.map((e) => e.dataset.widgetId));
    const was = await ids();
    // The last card first, by the keyboard, then the second left out.
    await cards.last().focus();
    await page.keyboard.press("Enter");
    for (let i = 1; i < was.length; i++) await page.keyboard.press("ArrowUp");
    if ((await ids())[0] !== was.at(-1)) throw new Error(`the last card didn't move to the top: ${await ids()}`);
    await cards.nth(1).click();
    await page.getByRole("button", { name: "Hide on phones" }).click();
    const drawn = await cards.evaluateAll((l) => l.map((e) => Math.round(e.querySelector("[inert]").getBoundingClientRect().height)));
    await saved();
    const p = await phone.newPage();
    await p.goto(base);
    await p.waitForTimeout(800);
    const got = (await boxes(p)).map((b) => Number(b.split(",")[3]));
    if (got.length !== was.length - 1) throw new Error(`a phone shows ${got.length} cards, not ${was.length - 1}`);
    const off = got.map((h, i) => [h, drawn[i]]).filter(([a, b]) => Math.abs(a - b) > 2);
    if (off.length) throw new Error(`a phone's cards aren't as the editor drew them: ${got} for ${drawn}`);
    const spill = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    if (spill > 0) throw new Error(`the phone's page scrolls ${spill}px sideways`);
    // The editor on a phone opens on its own view, and a card picked at the
    // foot of the screen comes above the controls that open there (#1312).
    await p.goto(`${base}/?edit=1`);
    await p.locator('[data-editor-device] [aria-pressed="true"]', { hasText: "Phone" }).waitFor({ timeout: 10_000 });
    const low = p.locator("[data-phone-view] > [data-widget-id]").nth(2);
    const bar = p.locator("[data-editor-bar]");
    const top = async (l) => (await l.boundingBox()).y;
    // Everything in the editor's bar is a finger's target (#1309), in a compact
    // page too, in the two rows it has.
    for (const density of ["0.85", ""]) {
      await p.evaluate((v) => document.documentElement.style.setProperty("--density", v), density);
      const tools = await bar.locator("button").evaluateAll((els) =>
        els.filter((e) => e.getClientRects().length > 0).map((e) => ({ name: e.textContent.trim(), r: e.getBoundingClientRect() })).map(({ name, r }) => ({ name, w: r.width, h: r.height, mid: r.y + r.height / 2 }))
      );
      const tiny = tools.filter((t) => t.w < 43.5 || t.h < 43.5).map((t) => `"${t.name}" ${Math.round(t.w)}x${Math.round(t.h)}`);
      if (tools.length < 4 || tiny.length) throw new Error(`the editor's bar on a phone: ${tools.length} buttons, under 44px: ${tiny.join(", ")}${density && " (compact)"}`);
      if (new Set(tools.map((t) => Math.round(t.mid))).size > 2) throw new Error(`the editor's bar on a phone takes more than two rows${density && " (compact)"}`);
    }
    await p.evaluate((dy) => window.scrollBy(0, dy), (await top(low)) - (await top(bar)) + 60);
    await p.waitForTimeout(200);
    await low.tap({ position: { x: 20, y: 20 } });
    // All of it, or from its top where it's taller than the room there is, once
    // it has scrolled there: a fixed wait was too short on a slow computer.
    let y, height, foot;
    const isBehind = async () => {
      ({ y, height } = await low.boundingBox());
      foot = await top(bar);
      return y + height > foot && y > 110;
    };
    await p.waitForTimeout(300);
    for (let n = 0; n < 25 && (await isBehind()); n++) await p.waitForTimeout(200);
    if (await isBehind()) throw new Error(`a card picked low on a phone is behind its controls: ${Math.round(y)} to ${Math.round(y + height)}px, over ${Math.round(foot)}`);
    await wide.reload();
    await wide.waitForTimeout(500);
    const after = await boxes(wide);
    if (after.join(" ") !== before.join(" ")) throw new Error(`the wide page moved: ${before.join(" ")} to ${after.join(" ")}`);
    await page.getByRole("button", { name: "Reset phone layout" }).click();
    if ((await ids()).join() !== was.join()) throw new Error("Reset phone layout didn't put the board's order back");
    await saved();
    console.log("ok    a phone's own arrangement is what a phone shows, and the wide page stays as it was");
  } catch (e) {
    failures.push(`phone layout: ${e instanceof Error ? e.message.split("\n")[0] : e}`);
  } finally {
    await phone.close();
    await wide.close();
    await page.close();
  }
}

// Resizing a card below the fold keeps the page where it is (#341): the
// grid's layout pass used to collapse the document for a moment and the
// browser clamped the scroll position to the top. A short viewport, every
// tray widget shown so the grid runs well past it, the last card selected and
// made taller, then the page's scroll position compared.
async function editorScroll(ctx) {
  const page = await ctx.newPage();
  try {
    await page.setViewportSize({ width: 1280, height: 520 });
    await page.goto(`${base}/?edit=1`);
    await page.locator("main .grid > [data-widget-id]").first().waitFor({ timeout: 10_000 });
    let shown = 0;
    for (; shown < 12; shown++) {
      const show = page.getByRole("button", { name: /^Show / }).first();
      if (!(await show.count())) break;
      await show.click();
      await page.waitForTimeout(300);
    }
    // Past the last landing scroll (smooth).
    await page.waitForTimeout(800);
    // The last card's top 140px down the viewport: room for its toolbar
    // above, and the click point on screen (Playwright would otherwise
    // scroll the card into view itself, moving the page before the app).
    const card = page.locator("main .grid > [data-widget-id]").last();
    await page.evaluate((el) => window.scrollTo(0, window.scrollY + el.getBoundingClientRect().top - 140), await card.elementHandle());
    await page.waitForTimeout(300);
    const scrollY = () => page.evaluate(() => window.scrollY);
    const before = await scrollY();
    if (before < 200) throw new Error(`the page only scrolled to ${before}px — not far enough to tell`);
    await card.click({ position: { x: 20, y: 20 } });
    await page.getByRole("toolbar", { name: /controls$/ }).waitFor({ timeout: 5_000 });
    await page.waitForTimeout(300);
    const selected = await scrollY();
    await page.getByRole("button", { name: /^Taller / }).first().click();
    await page.waitForTimeout(300);
    const taller = await scrollY();
    if (Math.abs(selected - before) > 4 || Math.abs(taller - before) > 4)
      throw new Error(`scrolled to ${before}px, ${selected}px after selecting the card, ${taller}px after making it taller`);
    // Put the layout back (the shows and the height), past the autosave.
    for (let i = 0; i < shown + 1; i++) await page.keyboard.press("Control+z");
    await page.waitForTimeout(1_500);
    await page.getByText("Saved").first().waitFor({ timeout: 10_000 });
    console.log("ok    resizing a card below the fold keeps the page where it is");
  } catch (e) {
    failures.push(`editor scroll: ${e instanceof Error ? e.message.split("\n")[0] : e}`);
  } finally {
    await page.close();
  }
}

// A widget at an explicit height (#353): its cell is exactly that tall but
// no longer clips what's inside — the single card scrolls itself (and, as it
// overflows and holds nothing focusable, is a named Tab stop, #355), the tile
// grid scrolls in a box padded out past the cell by its shadows' allowance
// and marked while it overflows (its fade), and the centered card's content
// sits in a clip box that stands off the cell (#354). The editor's preview
// measures the same height.
async function sizedCells(ctx) {
  const page = await ctx.newPage();
  try {
    await page.goto(`${base}/b/infra`);
    await page.locator("main .grid > .widget-sized").first().waitFor({ timeout: 10_000 });
    await page.waitForTimeout(500);
    const cells = await page.evaluate(() => {
      const grid = document.querySelector("main .grid");
      const bleed = getComputedStyle(grid).getPropertyValue("--cell-bleed").trim();
      const rect = (el) => {
        const r = el.getBoundingClientRect();
        return { top: Math.round(r.top), right: Math.round(r.right), bottom: Math.round(r.bottom), left: Math.round(r.left), height: Math.round(r.height) };
      };
      return Array.from(grid.children).map((cell) => {
        const cs = getComputedStyle(cell);
        const card = cell.querySelector(":scope > section > .glass-card");
        const box = card?.querySelector(":scope > .card-scroll");
        const tiles = cell.querySelector(":scope > section > .widget-tiles");
        const clip = cell.querySelector(":scope > .widget-clip");
        const heading = tiles?.previousElementSibling;
        // The header card at a height far under its content's.
        const own = clip?.querySelector(":scope > .glass-card.overflow-hidden");
        let short = null;
        if (own) {
          const height = cell.style.height;
          cell.style.height = "60px";
          short = { cell: rect(cell), card: rect(own) };
          cell.style.height = height;
          own.classList.remove("overflow-hidden");
          short.uncut = getComputedStyle(clip).overflowY;
          own.classList.add("overflow-hidden");
        }
        return {
          bleed,
          sized: cell.classList.contains("widget-sized"),
          short,
          ...rect(cell),
          marks: ["top", "foot"].filter((end) => cell.querySelector(`:scope > .more-mark[data-end="${end}"]`)?.checkVisibility()).join(),
          cardRect: card ? rect(card) : null,
          headingBottom: heading ? rect(heading).bottom : null,
          overflow: cs.overflowY,
          clip: clip ? { ...rect(clip), overflow: getComputedStyle(clip).overflowY } : null,
          card: box
            ? {
                overflow: getComputedStyle(box).overflowY,
                scrolls: box.scrollHeight > box.clientHeight,
                tabindex: box.getAttribute("tabindex"),
                role: box.getAttribute("role"),
                label: box.getAttribute("aria-label"),
                more: [cell.hasAttribute("data-more-top"), cell.hasAttribute("data-more-foot")].join(),
                mask: getComputedStyle(box).maskImage,
              }
            : null,
          tiles: tiles
            ? {
                ...rect(tiles),
                overflow: getComputedStyle(tiles).overflowY,
                scrolls: tiles.scrollHeight > tiles.clientHeight,
                marked: tiles.hasAttribute("data-overflow"),
                tabindex: tiles.getAttribute("tabindex"),
                mask: getComputedStyle(tiles).maskImage,
                frosted: !document.documentElement.className.match(/\bdesign-(?!aero|frost|gradient)/),
              }
            : null,
        };
      });
    });
    const [header, notes, apps, parking] = cells;
    if (cells.length !== 4) throw new Error(`${cells.length} cells on the board, not 4`);
    if (header.height !== 160 || notes.height !== 200 || apps.height !== 220 || parking.height !== 300)
      throw new Error(`cells ${header.height}, ${notes.height}, ${apps.height} and ${parking.height}px tall, not 160, 200, 220 and 300`);
    // A card set taller than its content fills its cell down to the bottom.
    if (!parking.sized || !parking.cardRect || Math.abs(parking.cardRect.bottom - parking.bottom) > 1 || parking.card.scrolls)
      throw new Error(`the short notes card doesn't fill its 300px cell: card ${JSON.stringify(parking.cardRect)}, cell bottom ${parking.bottom}`);
    // The header card's cell never clips, nor does the box inside it, which
    // stands off the cell by the bleed above and below and 16px beside: the
    // card cuts its own rows, and a clip there cut its shadow (#1371). A
    // centered card that doesn't cut its own is clipped.
    if (header.sized || header.overflow !== "visible" || !header.clip || header.clip.overflow !== "visible" || header.short?.uncut !== "clip")
      throw new Error(`the header card's cell is ${header.overflow} with clip box ${JSON.stringify(header.clip)}, ${header.short?.uncut} round a card that isn't cut`);
    if (header.short.card.top < header.short.cell.top - 1 || header.short.card.bottom > header.short.cell.bottom + 1)
      throw new Error(`the header card runs past its 60px cell: ${JSON.stringify(header.short)}`);
    const hb = parseInt(header.bleed, 10);
    const clipWant = { top: header.top - hb, bottom: header.bottom + hb, left: header.left - 16, right: header.right + 16 };
    for (const [side, want] of Object.entries(clipWant))
      if (Math.abs(header.clip[side] - want) > 1) throw new Error(`the clip box's ${side} is ${header.clip[side]}, not ${want}`);
    if (!notes.sized || notes.card?.overflow !== "auto" || notes.tiles)
      throw new Error(`the notes cell doesn't scroll its card: ${JSON.stringify(notes)}`);
    if (!notes.card.scrolls || notes.card.tabindex !== "0" || notes.card.role !== "region" || notes.card.label !== "House rules")
      throw new Error(`the overflowing notes card isn't a named Tab stop: ${JSON.stringify(notes.card)}`);
    // Its rows fade at the edge there's more past (#1256): the foot, then once
    // it's scrolled to its end, the top.
    if (notes.card.more !== "false,true" || notes.card.mask === "none") throw new Error(`the cut-off notes card doesn't fade at its foot: ${JSON.stringify(notes.card)}`);
    if (parking.card.more !== "false,false" || parking.card.mask !== "none") throw new Error(`the short notes card fades with nothing past its edges: ${JSON.stringify(parking.card)}`);
    // And has a mark there, whatever the rows do at that edge; so has the
    // tile box.
    if ([notes.marks, apps.marks, parking.marks].join("|") !== "foot|foot|") throw new Error(`the sized cards' marks for more are at ${JSON.stringify([notes.marks, apps.marks, parking.marks])}, not the notes' and the apps' foot`);
    const notesEnds = (to) =>
      page.evaluate((to) => {
        const cell = document.querySelector("main .grid").children[1];
        if (to !== null) cell.querySelector(":scope > section > .glass-card > .card-scroll").scrollTop = to;
        return [cell.hasAttribute("data-more-top"), cell.hasAttribute("data-more-foot")].join();
      }, to);
    await notesEnds(10_000);
    const ended = await eventually(page, () => notesEnds(null), (more) => more === "true,false", 5_000);
    if (!ended.ok) throw new Error(`scrolled to its end, the notes card fades at ${ended.state} (top, foot)`);
    await notesEnds(0);
    if (apps.tiles?.tabindex) throw new Error("the tile box took a Tab stop although its tiles are focusable");
    if (!apps.sized || !apps.tiles) throw new Error(`the apps cell has no tile box: ${JSON.stringify(apps)}`);
    // The box reaches into the heading's bottom margin (so its top is the
    // heading's bottom edge), half a column gap past each side, and the row
    // gap (--cell-bleed) below the cell, where a frosted design's tiles have
    // each faded themselves out (#1319, #1256).
    const t = apps.tiles;
    const expected = { top: apps.headingBottom, left: apps.left - 16, right: apps.right + 16, bottom: apps.bottom + parseInt(apps.bleed, 10) };
    for (const [side, want] of Object.entries(expected))
      if (Math.abs(t[side] - want) > 1) throw new Error(`the tile box's ${side} is ${t[side]}, not ${want} (cell ${apps[side]}, bleed ${apps.bleed})`);
    // The fade is a mask, and a mask costs the frosted designs their blur, so
    // on those (the stock Glass among them) the box is marked but unmasked (#356).
    if (t.overflow !== "auto" || !t.scrolls || !t.marked || (t.mask === "none") !== t.frosted)
      throw new Error(`the tile box doesn't scroll and fade as its design should: ${JSON.stringify(t)}`);
    // Content that changes inside a cell of fixed height, which keeps the
    // box itself the same size (#493, #494): the short card grown past its
    // 300px becomes a Tab stop and stops being one when the content goes, and
    // the apps tile box drops its fade while its rows are hidden.
    const parkingCard = () =>
      page.evaluate(() => {
        const box = document.querySelector("main .grid").children[3].querySelector(":scope > section > .glass-card > .card-scroll");
        return { scrolls: box.scrollHeight > box.clientHeight, tabindex: box.getAttribute("tabindex") };
      });
    await page.evaluate(() => {
      const extra = document.createElement("div");
      extra.id = "smoke-grown";
      extra.style.height = "800px";
      document.querySelector("main .grid").children[3].querySelector(":scope > section > .glass-card > .card-scroll > div").append(extra);
    });
    const filled = await eventually(page, parkingCard, (c) => c.scrolls && c.tabindex === "0", 5_000);
    if (!filled.ok) throw new Error(`content grown past the short card left it without a Tab stop: ${JSON.stringify(filled.state)}`);
    await page.evaluate(() => document.getElementById("smoke-grown").remove());
    const emptied = await eventually(page, parkingCard, (c) => !c.scrolls && c.tabindex === null, 5_000);
    if (!emptied.ok) throw new Error(`the short card kept its Tab stop once the content went: ${JSON.stringify(emptied.state)}`);
    const appsTiles = (display) =>
      page.evaluate((display) => {
        const tiles = document.querySelector("main .grid").children[2].querySelector(":scope > section > .widget-tiles");
        if (display !== null) for (const row of tiles.children) row.style.display = display;
        return { scrolls: tiles.scrollHeight > tiles.clientHeight, marked: tiles.hasAttribute("data-overflow") };
      }, display);
    await appsTiles("none");
    const hidden = await eventually(page, () => appsTiles(null), (b) => !b.scrolls && !b.marked, 5_000);
    if (!hidden.ok) throw new Error(`with its rows hidden, the tile box keeps its fade: ${JSON.stringify(hidden.state)}`);
    await appsTiles("");
    const shown = await eventually(page, () => appsTiles(null), (b) => b.scrolls && b.marked, 5_000);
    if (!shown.ok) throw new Error(`with its rows back, the tile box has no fade: ${JSON.stringify(shown.state)}`);
    // On a phone the apps card is 220px at most, and folded no taller than its
    // heading (#1256).
    const wide = page.viewportSize();
    await page.setViewportSize({ width: 390, height: 844 });
    const fold = page.locator("main .grid > .widget-sized [data-phone-fold]");
    const appsHeight = () => fold.evaluate((el) => Math.round(el.closest(".widget-sized").getBoundingClientRect().height));
    const open = await eventually(page, appsHeight, (h) => h > 100 && h <= 220, 5_000);
    if (!open.ok) throw new Error(`on a phone the apps card is ${open.state}px tall, not 220px at most`);
    // By the keyboard: folded, the card is its heading and nothing more, and
    // opened again it's as tall as it was (#1317).
    const toggle = fold.getByRole("button").first();
    await toggle.press("Enter");
    await fold.locator('[aria-expanded="false"]').waitFor({ timeout: 5_000 });
    const heading = () => fold.evaluate((el) => Math.round(el.getBoundingClientRect().height));
    const folded = await eventually(page, async () => [await appsHeight(), await heading()], ([card, own]) => card <= 80 && card === own, 5_000);
    if (!folded.ok) throw new Error(`folded on a phone, the apps card is ${folded.state[0]}px tall for a heading of ${folded.state[1]}px`);
    await toggle.press("Space");
    await fold.locator('[aria-expanded="true"]').waitFor({ timeout: 5_000 });
    const reopened = await eventually(page, appsHeight, (h) => h === open.state, 5_000);
    if (!reopened.ok) throw new Error(`opened again on a phone, the apps card is ${reopened.state}px tall, not ${open.state}px as before`);
    await page.setViewportSize(wide);
    // The editor's preview of the apps card is the same 220px.
    await page.goto(`${base}/b/infra?edit=1`);
    const frame = page.locator('main .grid > [data-widget-id="apps"]');
    await frame.waitFor({ timeout: 10_000 });
    await page.waitForTimeout(500);
    await frame.click({ position: { x: 40, y: 10 } });
    await page.getByRole("toolbar", { name: /controls$/ }).waitFor({ timeout: 5_000 });
    const preview = await frame.locator("[inert]").evaluate((el) => Math.round(el.getBoundingClientRect().height));
    if (preview !== 220) throw new Error(`the editor's preview of the apps card is ${preview}px tall, not 220`);
    console.log("ok    sized cells keep their height, fill or scroll inside the card or tile box, follow their content, and preview the same in the editor");
  } catch (e) {
    failures.push(`sized cells: ${e instanceof Error ? e.message.split("\n")[0] : e}`);
  } finally {
    await page.close();
  }
}

// Cards at the least height there is keep to it (#1500), on a phone, on a
// narrow one with larger text, and on a desktop, where the sky's and an API
// card (#1416) have one too: a card's own padding ran over the one under it, by
// more where there's a link beside its title, which is a finger's 44px on a
// phone and has to stay so.
async function lowCards(ctx) {
  const page = await ctx.newPage();
  const put = (path, data) => ctx.request.put(`${base}${path}`, { headers: { Origin: base }, data });
  try {
    const ids = ["hall-news", "hall-week", "rules", "skies", "health-api"];
    const made = await put("/api/boards", { upsert: [{ id: "smoke-low", name: "Low cards", visibility: "public" }] });
    const placed = await put("/api/boards/smoke-low/layout", { sections: ids.map((widget) => ({ widget, span: 12, height: 80 })) });
    if (!made.ok() || !placed.ok()) throw new Error(`making its board failed: HTTP ${made.status()} and ${placed.status()}`);
    await page.goto(`${base}/b/smoke-low`);
    for (const [width, text, linked, of] of [[390, 100, 2, 3], [320, 125, 2, 3], [1440, 100, 3, 5]]) {
      await page.setViewportSize({ width, height: 844 });
      await page.evaluate((text) => (document.documentElement.style.fontSize = `${text}%`), text);
      const cards = () =>
        page.evaluate(() =>
          [...document.querySelectorAll("main .grid > .widget-sized")]
            .filter((cell) => Math.round(cell.getBoundingClientRect().height) === 80)
            .map((cell) => {
              cell.scrollIntoView({ block: "center" });
              const card = cell.querySelector(":scope > section > .glass-card").getBoundingClientRect();
              const link = cell.querySelector(":scope > section > .on-page > a");
              const r = link?.getBoundingClientRect();
              const on = (y) => link.contains(document.elementFromPoint(r.x + r.width / 2, y));
              return {
                name: cell.querySelector("h2").textContent,
                past: Math.round(card.bottom - cell.getBoundingClientRect().bottom),
                tall: Math.round(card.height),
                link: link ? (on(r.top + 1) && on(r.bottom - 1) ? Math.round(r.height) : 0) : null,
              };
            })
        );
      const { ok, state } = await eventually(page, cards, (all) => all.length === of && all.every((c) => c.past <= 0 && c.tall >= 40) && all.filter((c) => c.link !== null).length === linked, 5_000);
      if (!ok) throw new Error(`at ${width}px, text at ${text}%, they don't keep to 80px: ${JSON.stringify(state)}`);
      const small = width < 768 && state.filter((c) => c.link !== null && c.link < 44);
      if (small && small.length) throw new Error(`at ${width}px a link beside a title is less than 44px to press: ${JSON.stringify(small)}`);
    }
    console.log("ok    cards at the least height keep to it, with their titles' links a finger's size");
  } catch (e) {
    failures.push(`low cards: ${e instanceof Error ? e.message.split("\n")[0] : e}`);
  } finally {
    await put("/api/boards", { remove: ["smoke-low"] }).catch(() => {});
    await page.close();
  }
}

// A month card as wide as the board has what's next beside the month from an
// upright tablet's width, and in two columns from a small laptop's (#1476): at
// 1280 nearly half of it was empty, and at 768 the month was alone. With a
// calendar that can't be read, why is where the list would be. One half as wide
// is the month alone, though it has a small tablet's room, and more at a small
// UI scale. The hallway's own calendar is it for this, and is put back after.
async function monthCard(ctx) {
  const page = await ctx.newPage();
  const put = (path, data) => ctx.request.put(`${base}${path}`, { headers: { Origin: base }, data });
  const sources = fakeSources(fakeServices.base).calendar;
  const card = (url, homeView) => put("/api/widgets/hall-week", { id: "hall-week", type: "calendar", url, count: 5, homeView, hideWhenEmpty: false, username: "", password: "" });
  const seen = () =>
    page.evaluate(() => {
      const box = (el) => el.getBoundingClientRect();
      const shown = (el) => box(el).height > 0;
      const card = document.querySelector("main section > .glass-card");
      const next = [...card.querySelectorAll("p")].find((p) => p.textContent === "Next" && shown(p));
      const rows = [...card.querySelectorAll("ul[data-rows] > li")].filter(shown).map(box);
      const why = [...card.querySelectorAll("p")].filter((p) => /couldn't be read/.test(p.textContent) && shown(p)).map(box);
      const month = box(card.querySelector('[role="group"]'));
      return {
        next: !next ? "none" : box(next).left > month.right && box(next).top < month.top ? "beside" : "elsewhere",
        listed: rows.length,
        columns: new Set(rows.map((r) => Math.round(r.left))).size,
        narrowest: rows.length ? Math.round(Math.min(...rows.map((r) => r.width))) : null,
        why: why.map((r) => (next && Math.abs(r.left - box(next).left) < 2 && r.top >= box(next).bottom ? "under Next" : "under the month")),
        slides: document.documentElement.scrollWidth > innerWidth,
      };
    });
  try {
    const made = await put("/api/boards", { upsert: [{ id: "smoke-month", name: "Month card", visibility: "public" }] });
    for (const [url, what, span, scale, widths] of [
      [sources.overfull, "a full calendar", 24, 100, { 390: ["none", 0, 0], 744: ["beside", 5, 1], 768: ["beside", 5, 1], 1024: ["beside", 5, 1], 1280: ["beside", 10, 2], 1920: ["beside", 10, 2] }],
      [sources.overfull, "a full calendar on half the board", 12, 100, { 1440: ["none", 0, 0], 1920: ["none", 0, 0] }],
      [sources.overfull, "a full calendar on half the board at 70%", 12, 70, { 1440: ["none", 0, 0] }],
      [sources.broken, "one that can't be read", 24, 100, { 390: ["none", 0, 0], 768: ["beside", 0, 0], 1280: ["beside", 0, 0] }],
    ]) {
      const placed = await put("/api/boards/smoke-month/layout", { sections: [{ widget: "hall-week", span }] });
      const set = await card(url, "month");
      if (!made.ok() || !placed.ok() || !set.ok()) throw new Error(`giving a board ${what} failed: HTTP ${made.status()}, ${placed.status()} and ${set.status()}`);
      await page.goto(`${base}/b/smoke-month`);
      await page.evaluate((to) => (document.documentElement.style.fontSize = `${to}%`), scale);
      for (const [width, [next, listed, columns]] of Object.entries(widths)) {
        await page.setViewportSize({ width: Number(width), height: 900 });
        const why = url !== sources.broken ? [] : [next === "none" ? "under the month" : "under Next"];
        const { ok, state } = await eventually(
          page,
          seen,
          (s) => s.next === next && s.listed === listed && s.columns === columns && s.why.join() === why.join() && !s.slides && (s.narrowest === null || s.narrowest >= 260),
          5_000
        );
        if (!ok) throw new Error(`at ${width}px with ${what}: ${JSON.stringify(state)}, not ${JSON.stringify({ next, listed, columns, why })}`);
      }
    }
    console.log("ok    a month card as wide as the board has what's next beside it, in two columns where there's room, or why there's nothing; one half as wide is the month alone");
  } catch (e) {
    failures.push(`month card: ${e instanceof Error ? e.message.split("\n")[0] : e}`);
  } finally {
    await card(sources.ordinary, "agenda").catch(() => {});
    await put("/api/boards", { remove: ["smoke-month"] }).catch(() => {});
    await page.close();
  }
}

// The sized-cell contract in WebKit, Safari's engine (#430), and in Firefox
// (#1540), on the infra board addBoards seeded, in both schemes. WebKit, unlike Chrome 130+ and
// Firefox, never puts a plain overflowing scroll box in the Tab order, so the
// tabindex SizedCell sets (#355) is all that carries the keyboard contract
// there — a regression in it passes the Chromium run and shows only in
// Safari. The static contract sizedCells measures, then the keyboard: Tab
// reaches the cut-off notes card and it shows its ring; the arrow keys, Home
// and End scroll the card and leave the page where it is; grown to fit, the
// card drops its stop and a Tab sweep of the page skips it; cut short again,
// it takes the stop back. axe's scrollable-region-focusable rule, the one the
// issue cites. And the header card's clip box (#354): it stands off the cell,
// and the strip below the card looks the same with the clip lifted (nothing
// is cut) and different with the shadow removed (the shadow is drawn there).
//
// Headless WebKit (WPE) runs a rendering update only every second or so, at
// times only every ten, and ResizeObserver callbacks and keyboard-scroll
// animation steps run with those updates, so no step sleeps a fixed time:
// each waits for a frame (nextFrame, untilFrame) or polls for its outcome
// frame by frame (eventually), with a minute's budget. On CI's runners a
// frame comes far sooner (each wait 0.2–0.7 s, a scheme 8–16 s, over the
// first runs in 3.2.0), but the minute stays for slower hosts, where single
// frames took 24 s; it only costs time once a step has already failed
// (#448). The shadow diff below has been 3.2–3.6 (dark) and 24–27 (light)
// against its 0.5 threshold. Keyboard scrolling is
// animated for as long as the key is held, so an arrow key is held until a
// frame has run the animation; End chains to the page once the card is at
// its bottom, so Home goes first. Only page errors count: the browser's
// first-visit location lookup is rate-limited (429) by repeated runs from
// one address and merely logs to the console.
async function engineSizedCells() {
  const CARD = "main .grid > .widget-sized > section > .glass-card > .card-scroll";
  for (const scheme of ["dark", "light"]) {
    const ctx = await browser.newContext({
      viewport: { width: 1280, height: 900 },
      colorScheme: scheme,
      deviceScaleFactor: 2,
      reducedMotion: "reduce",
    });
    await signIn(ctx);
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    const external = [];
    page.on("response", (r) => {
      if (r.status() >= 400 && !r.url().startsWith(base)) external.push(`HTTP ${r.status()} ${new URL(r.url()).host}`);
    });
    // Where the keyboard focus is: on a sized card (and which), or on nothing.
    const focused = () =>
      page.evaluate((sel) => {
        const el = document.activeElement;
        return { card: !!el?.matches(sel), label: el?.getAttribute("aria-label") ?? null, body: !el || el === document.body };
      }, CARD);
    // The focused card's scroll position, and the page's.
    const scrolled = () =>
      page.evaluate(() => {
        const el = document.activeElement;
        return {
          label: el?.getAttribute("aria-label") ?? null,
          scrollTop: el?.scrollTop ?? -1,
          max: el ? el.scrollHeight - el.clientHeight : -1,
          pageY: window.scrollY,
        };
      });
    // The notes card's stop, as SizedCell keeps it.
    const notesCard = () =>
      page.evaluate(() => {
        const box = document.querySelectorAll("main .grid > *")[1]?.querySelector(":scope > section > .glass-card > .card-scroll");
        return box
          ? { scrolls: box.scrollHeight > box.clientHeight, tabindex: box.getAttribute("tabindex"), role: box.getAttribute("role") }
          : { missing: true };
      });
    const resize = (height) =>
      page.evaluate((height) => {
        document.querySelectorAll("main .grid > *")[1].style.height = height;
      }, height);
    const around = (r, m) => ({ x: Math.max(0, r.x - m), y: Math.max(0, r.y - m), width: r.width + 2 * m, height: r.height + 2 * m });
    const t0 = Date.now();
    try {
      await page.goto(`${base}/b/infra`);
      await page.locator("main .grid > .widget-sized").first().waitFor({ timeout: 10_000 });
      // The static contract, once the hydrated cells have measured themselves.
      const measured = await eventually(page, () => measureCells(page), (cells) => cells[1]?.card?.tabindex === "0");
      const cells = measured.state;
      const [header, notes, apps, parking] = cells;
      if (cells.length !== 4) throw new Error(`${cells.length} cells on the board, not 4`);
      if (header.height !== 160 || notes.height !== 200 || apps.height !== 220 || parking.height !== 300)
        throw new Error(`cells ${header.height}, ${notes.height}, ${apps.height} and ${parking.height}px tall, not 160, 200, 220 and 300`);
      if (!notes.sized || notes.card?.overflow !== "auto" || !notes.card.scrolls || notes.card.tabindex !== "0" || notes.card.role !== "region" || notes.card.label !== "House rules")
        throw new Error(`the overflowing notes card isn't a named Tab stop: ${JSON.stringify(notes.card)}`);
      // WebKit has no overflow-clip-margin, so a sized cell leaves the
      // clipping to the card rather than clip at its own edge. Firefox has it.
      const clips = BROWSER === "webkit" ? "visible" : "clip";
      if (notes.overflow !== clips) throw new Error(`the sized cell's overflow is ${notes.overflow}, not ${clips}`);
      if (!parking.card || parking.card.scrolls || parking.card.tabindex !== null)
        throw new Error(`the short notes card took a Tab stop: ${JSON.stringify(parking.card)}`);
      if (!apps.tiles || apps.tiles.tabindex) throw new Error(`the tile box took a Tab stop although its tiles are focusable: ${JSON.stringify(apps.tiles)}`);
      // The header card's cell never clips, nor does the box inside it, which
      // stands off the cell by the bleed above and below and 16px beside
      // (#354): the card cuts its own rows, at any height (#1371).
      if (header.sized || header.overflow !== "visible" || header.clip?.overflow !== "visible" || !header.innerCard)
        throw new Error(`the header card's cell is ${header.overflow} with clip box ${JSON.stringify(header.clip)}`);
      if (header.short.card.top < header.short.cell.top - 1 || header.short.card.bottom > header.short.cell.bottom + 1)
        throw new Error(`the header card runs past its 60px cell: ${JSON.stringify(header.short)}`);
      const clipWant = { top: header.top - header.bleed, bottom: header.bottom + header.bleed, left: header.left - 16, right: header.right + 16 };
      for (const [side, want] of Object.entries(clipWant))
        if (Math.abs(header.clip[side] - want) > 1) throw new Error(`the clip box's ${side} is ${header.clip[side]}, not ${want}`);

      // axe's rule for an overflowing region nothing can focus, in this engine.
      await page.addScriptTag({ content: axeScript() });
      const violations = await page.evaluate(async () => {
        const { violations } = await window.axe.run(document, { runOnly: ["scrollable-region-focusable"], resultTypes: ["violations"] });
        return violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);
      });
      if (violations.length) throw new Error(`axe: ${violations.join(" | ")}`);

      // Tab from the top of the page until the notes card has the focus, and
      // see its ring.
      await page.evaluate(() => window.scrollTo(0, 0));
      let presses = 0;
      for (;;) {
        await page.keyboard.press("Tab");
        presses++;
        const at = await focused();
        if (at.card && at.label === "House rules") break;
        if ((at.body && presses > 1) || presses >= 60)
          throw new Error(`Tab never reached the notes card (${presses} presses${at.body ? ", back on the body" : ""})`);
      }
      const ring = await page.evaluate(() => {
        // What scrolls is inside the card, and the ring goes round the card.
        const el = document.activeElement;
        const card = el.closest(".glass-card");
        const cs = getComputedStyle(card);
        const r = card.getBoundingClientRect();
        return { visible: el.matches(":focus-visible"), style: cs.outlineStyle, width: parseFloat(cs.outlineWidth), rect: { x: r.left, y: r.top, width: r.width, height: r.height } };
      });
      if (!ring.visible || ring.style !== "solid" || !(ring.width >= 2))
        throw new Error(`the focused card shows no ring: outline ${ring.style} ${ring.width}px, focus-visible ${ring.visible}`);
      await page.screenshot({ path: path.join(OUT, `${BROWSER}-notes-focused-${scheme}.png`), clip: around(ring.rect, 24) });

      // Scroll the card with an arrow key held through a frame (up to three
      // holds), then Home, then End.
      let down;
      for (let hold = 0; hold < 3; hold++) {
        await page.keyboard.down("ArrowDown");
        await untilFrame(page);
        await page.keyboard.up("ArrowDown");
        down = await eventually(page, scrolled, (s) => s.scrollTop > 0, 2_000);
        if (down.ok) break;
      }
      if (!down.ok || down.state.label !== "House rules" || down.state.pageY !== 0)
        throw new Error(`the arrow keys didn't scroll the card, or scrolled the page: ${JSON.stringify(down.state)}`);
      // WebKit's keyboard scroll animates on after the key comes up. A Home
      // pressed while it still runs can be cut short by it and leave the card
      // part-way, for good (#674), so wait until it holds still. One frame
      // still wasn't enough (#749): its animation can skip a frame, so ten.
      let last = down.state.scrollTop;
      let stillFor = 0;
      const still = await eventually(page, scrolled, (s) => {
        stillFor = s.scrollTop === last ? stillFor + 1 : 0;
        last = s.scrollTop;
        return stillFor >= 10;
      });
      if (!still.ok) throw new Error(`the card never came to rest after the arrow keys: ${JSON.stringify(still.state)}`);
      await page.keyboard.press("Home");
      let home = await eventually(page, scrolled, (s) => s.scrollTop === 0, 3_000);
      // Cut short all the same, by WebKit's own animation rather than the
      // card (it moved towards the top): a second Home, as a person would.
      let homes = 1;
      if (!home.ok && home.state.scrollTop < last) {
        await page.keyboard.press("Home");
        homes = 2;
        home = await eventually(page, scrolled, (s) => s.scrollTop === 0);
      }
      if (!home.ok || home.state.pageY !== 0) throw new Error(`Home didn't take the card back to its top: ${JSON.stringify(home.state)}`);
      await page.keyboard.press("End");
      const end = await eventually(page, scrolled, (s) => Math.abs(s.scrollTop - s.max) <= 1);
      if (!end.ok || end.state.pageY !== 0) throw new Error(`End didn't take the card to its bottom, or moved the page: ${JSON.stringify(end.state)}`);
      await page.screenshot({ path: path.join(OUT, `${BROWSER}-notes-scrolled-${scheme}.png`), clip: around(ring.rect, 24) });

      // Grown to fit its content, the card drops its stop as soon as the
      // engine delivers the resize, and a Tab sweep of the page then skips
      // every sized card; cut short again, it takes the stop back.
      await resize("600px");
      const grown = await eventually(page, notesCard, (s) => !s.scrolls && s.tabindex === null && s.role === null);
      if (!grown.ok) throw new Error(`grown to 600px, the card keeps its Tab stop: ${JSON.stringify(grown.state)}`);
      await page.evaluate(() => {
        document.querySelector("header a, header button, main a, main button")?.focus();
        window.scrollTo(0, 0);
      });
      let sweep = 0;
      for (; sweep < 80; sweep++) {
        await page.keyboard.press("Tab");
        const at = await focused();
        if (at.card) throw new Error(`a Tab sweep landed on a card that fits its cell (${at.label}, press ${sweep + 1})`);
        if (at.body) break;
      }
      // Content grown past the card at that height makes it a Tab stop
      // without the cell resizing, and it stops being one when the content
      // goes (#494).
      await page.evaluate(() => {
        const extra = document.createElement("div");
        extra.id = "smoke-grown";
        extra.style.height = "1200px";
        document.querySelectorAll("main .grid > *")[1].querySelector(":scope > section > .glass-card > .card-scroll > div").append(extra);
      });
      const filled = await eventually(page, notesCard, (s) => s.scrolls && s.tabindex === "0" && s.role === "region");
      if (!filled.ok) throw new Error(`content grown past the card left it without a Tab stop: ${JSON.stringify(filled.state)}`);
      await page.evaluate(() => document.getElementById("smoke-grown").remove());
      const emptied = await eventually(page, notesCard, (s) => !s.scrolls && s.tabindex === null);
      if (!emptied.ok) throw new Error(`the card kept its Tab stop once the content went: ${JSON.stringify(emptied.state)}`);
      await resize("200px");
      const shrunk = await eventually(page, notesCard, (s) => s.scrolls && s.tabindex === "0");
      if (!shrunk.ok) throw new Error(`cut short again, the card has no Tab stop: ${JSON.stringify(shrunk.state)}`);

      // The header card's shadow below the card (#354): the strip between the
      // card's bottom and the clip box's bottom, as is and with the shadow
      // removed, a frame after the style's swap.
      await page.evaluate(() => window.scrollTo(0, 0));
      await untilFrame(page);
      await page.screenshot({ path: path.join(OUT, `${BROWSER}-board-${scheme}.png`), fullPage: true });
      const strip = {
        x: header.innerCard.left + 12,
        y: header.innerCard.bottom + 1,
        width: header.innerCard.right - header.innerCard.left - 24,
        height: Math.max(2, header.clip.bottom - header.innerCard.bottom - 2),
      };
      const shot = (name) => page.screenshot({ path: path.join(OUT, `${BROWSER}-header-strip-${name}-${scheme}.png`), clip: strip });
      const asIs = await shot("asis");
      // Without its transition: a card eases its shadow over 0.3 s, so a
      // frame later the shadow was only part gone, and the difference came
      // out near nothing in the dark, where it's faint (#989).
      const tag = await page.addStyleTag({ content: ".widget-centered .glass-card { box-shadow: none !important; transition: none !important; }" });
      await untilFrame(page);
      const noShadow = await shot("noshadow");
      await tag.evaluate((el) => el.remove());
      const vsNoShadow = await meanDiff(page, asIs, noShadow);
      if (!(vsNoShadow > 0.5))
        throw new Error(`the header card's shadow isn't drawn below the card: mean pixel difference ${vsNoShadow.toFixed(2)} with the shadow removed (strip ${JSON.stringify(strip)})`);
      console.log(
        `ok    ${ENGINE} (${scheme}): the cut-off card is a named Tab stop (press ${presses}) that scrolls from the keyboard, ` +
          `${homes > 1 ? "Home took a second press, after WebKit's scroll cut the first short; " : ""}` +
          `drops the stop grown to fit (${grown.ms} ms) and takes it back cut short (${shrunk.ms} ms; sweep of ${sweep} presses); ` +
          `the header card's shadow is drawn below it (pixel difference ${vsNoShadow.toFixed(2)} without it); ` +
          `${Math.round((Date.now() - t0) / 1000)} s`
      );
    } catch (e) {
      failures.push(`sized cells in ${ENGINE} (${scheme}): ${e instanceof Error ? e.message.split("\n")[0] : e}`);
    } finally {
      if (errors.length) failures.push(`sized cells in ${ENGINE} (${scheme}): page errors: ${errors.join(" | ").slice(0, 300)}`);
      if (external.length) console.log(`WARN  ${ENGINE} (${scheme}): off-origin responses ignored: ${[...new Set(external)].join(", ")}`);
      await page.close();
      await ctx.close();
    }
  }
}

// Every cell of the board, as engineSizedCells checks them: its box, whether
// it's sized and how it overflows, its clip box and the card inside it (the
// header), its card's stop (the notes) and its tile box's (the apps).
function measureCells(page) {
  return page.evaluate(() => {
    const grid = document.querySelector("main .grid");
    const bleed = parseInt(getComputedStyle(grid).getPropertyValue("--cell-bleed"), 10);
    const rect = (el) => {
      const r = el.getBoundingClientRect();
      return { top: Math.round(r.top), right: Math.round(r.right), bottom: Math.round(r.bottom), left: Math.round(r.left), height: Math.round(r.height) };
    };
    return Array.from(grid.children).map((cell) => {
      const box = cell.querySelector(":scope > section > .glass-card > .card-scroll");
      const tiles = cell.querySelector(":scope > section > .widget-tiles");
      const clip = cell.querySelector(":scope > .widget-clip");
      const inner = clip?.querySelector(".glass-card");
      let short = null;
      if (inner) {
        const height = cell.style.height;
        cell.style.height = "60px";
        short = { cell: rect(cell), card: rect(inner) };
        cell.style.height = height;
      }
      return {
        bleed,
        short,
        sized: cell.classList.contains("widget-sized"),
        overflow: getComputedStyle(cell).overflowY,
        ...rect(cell),
        clip: clip ? { ...rect(clip), overflow: getComputedStyle(clip).overflowY } : null,
        innerCard: inner ? rect(inner) : null,
        card: box
          ? {
              overflow: getComputedStyle(box).overflowY,
              scrolls: box.scrollHeight > box.clientHeight,
              tabindex: box.getAttribute("tabindex"),
              role: box.getAttribute("role"),
              label: box.getAttribute("aria-label"),
              more: [cell.hasAttribute("data-more-top"), cell.hasAttribute("data-more-foot")].join(),
            }
          : null,
        tiles: tiles ? { scrolls: tiles.scrollHeight > tiles.clientHeight, tabindex: tiles.getAttribute("tabindex") } : null,
      };
    });
  });
}

// One chance at headless WebKit's next rendering update — a frame, and with
// it the ResizeObserver callbacks and keyboard-scroll steps queued behind it:
// resolves to whether one ran within 800 ms, nudging the engine with a tiny
// screenshot when none did.
async function nextFrame(page) {
  const came = await page.evaluate(
    () =>
      new Promise((resolve) => {
        let done = false;
        requestAnimationFrame(() => {
          done = true;
          resolve(true);
        });
        setTimeout(() => {
          if (!done) resolve(false);
        }, 800);
      })
  );
  if (!came) await page.screenshot({ clip: { x: 0, y: 0, width: 4, height: 4 } });
  return came;
}

// Wait for a frame, for up to `budgetMs`: the wait in ms, or -1.
async function untilFrame(page, budgetMs = 60_000) {
  const t0 = Date.now();
  while (Date.now() - t0 < budgetMs) {
    if (await nextFrame(page)) return Date.now() - t0;
  }
  return -1;
}

// Poll `probe` frame by frame until `ok` holds for what it returns, or
// `timeoutMs` pass: { ok, state, ms }, with the last state either way.
async function eventually(page, probe, ok, timeoutMs = 60_000) {
  const t0 = Date.now();
  for (;;) {
    const state = await probe();
    const ms = Date.now() - t0;
    if (ok(state)) return { ok: true, state, ms };
    if (ms > timeoutMs) return { ok: false, state, ms };
    await nextFrame(page);
  }
}

// The mean per-pixel RGB difference between two PNG screenshots of the same
// size, decoded by the page itself (no PNG library among the dependencies);
// -1 when their sizes differ.
function meanDiff(page, a, b) {
  return page.evaluate(
    async ([a, b]) => {
      const pixels = async (base64) => {
        const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
        const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
        const canvas = document.createElement("canvas");
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        const g = canvas.getContext("2d");
        g.drawImage(bitmap, 0, 0);
        return g.getImageData(0, 0, canvas.width, canvas.height).data;
      };
      const [pa, pb] = await Promise.all([pixels(a), pixels(b)]);
      if (pa.length !== pb.length) return -1;
      let sum = 0;
      for (let i = 0; i < pa.length; i += 4)
        sum += Math.abs(pa[i] - pb[i]) + Math.abs(pa[i + 1] - pb[i + 1]) + Math.abs(pa[i + 2] - pb[i + 2]);
      return sum / (pa.length / 4);
    },
    [a.toString("base64"), b.toString("base64")]
  );
}

// The picture behind the words over a wallpaper (#1367).
function wallpaper() {
  return { src: "/uploads/smoke-wall.svg", blur: 0, dim: 0, fit: "cover" };
}

function wallPicture() {
  const colors = ["#fff", "#fd0", "#0c4", "#000", "#e11", "#0cf"];
  const blocks = (size, every) =>
    Array.from({ length: Math.ceil(1440 / size) * Math.ceil(900 / size) }, (_, i) => {
      const [x, y] = [i % Math.ceil(1440 / size), Math.floor(i / Math.ceil(1440 / size))];
      return (x * 3 + y * 5) % every === 0 ? `<rect x="${x * size}" y="${y * size}" width="${size}" height="${size}" fill="${colors[(x * 2 + y * 3) % colors.length]}"/>` : "";
    }).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1440" height="900">${blocks(180, 1)}${blocks(30, 7)}</svg>`;
}

// A browser with that wallpaper up on the stock look.
async function overWall(browser, scheme, device) {
  const ctx = await browser.newContext({ ...device, colorScheme: scheme, reducedMotion: "reduce" });
  await ctx.route("**/uploads/smoke-wall.svg", (route) => route.fulfill({ contentType: "image/svg+xml", body: wallPicture() }));
  await ctx.addInitScript(
    ([scheme, picture]) => {
      localStorage.setItem("ctrlcenter:theme", scheme);
      localStorage.setItem("ctrlcenter:scene", JSON.stringify({ dark: "none", light: "none" }));
      localStorage.setItem("ctrlcenter:wallpaper", JSON.stringify({ dark: picture, light: picture }));
    },
    [scheme, wallpaper()]
  );
  return ctx;
}

// What's read over it: quiet text on the cards (or on `quiet` else), chips and
// buttons set on the page and words set there, at least as many of each as named.
async function readOverWall(page, name, { quiet, cards = 5, controls = 0, words = 0 }) {
  const looked = await page
    .waitForFunction((src) => JSON.parse(localStorage.getItem("ctrlcenter:wallpaper-tone") ?? "{}")[src], wallpaper().src, { timeout: 5_000 })
    .catch(() => null);
  if (!looked) failures.push(`${name}: the page never found out how bright its wallpaper is`);
  const card = await quietText(page, quiet);
  const control = await quietText(page, ".page-control, .page-control *");
  const word = await pageText(page, 2);
  if (card.read < cards) failures.push(`${name}: only ${card.read} pieces of quiet text on its cards, so their contrast wasn't read`);
  if (control.read < controls) failures.push(`${name}: only ${control.read} words on chips and buttons set on the page`);
  if (word.read < words) failures.push(`${name}: only ${word.read} pieces of text set on the page`);
  for (const f of [...card.faint, ...control.faint, ...word.faint]) {
    failures.push(`${name}: "${f.text}" is ${f.ratio.toFixed(2)}:1 over the wallpaper, under ${f.needs ?? 4.5}:1`);
  }
}

// The small text on a page's cards (or `where` else, but in a button that's
// off), against the pixels behind it (#1273): how many pieces were read, and those under 4.5:1 at their worst spot. The text
// is hidden for one screenshot, which the page decodes (as meanDiff does), and
// its color is laid over a few pixels at a time.
async function quietText(page, where = '.glass-card [class*="text-ink-"]') {
  // A chip's words fade back in after an earlier reading's screenshot, and
  // were read on the way.
  await page.addStyleTag({ content: "*{transition:none!important}" });
  const pieces = await page.evaluate((where) => {
    const g = new OffscreenCanvas(1, 1).getContext("2d", { willReadFrequently: true });
    const found = [];
    for (const el of document.querySelectorAll(where)) {
      const style = getComputedStyle(el);
      if (style.visibility === "hidden" || parseFloat(style.fontSize) >= 24 || el.closest(":disabled")) continue;
      let shown = 1;
      for (let e = el; e; e = e.parentElement) shown *= Number(getComputedStyle(e).opacity);
      g.clearRect(0, 0, 1, 1);
      g.fillStyle = style.color;
      g.fillRect(0, 0, 1, 1);
      const [r, gr, b, a] = g.getImageData(0, 0, 1, 1).data;
      // A line cut short runs on past its element.
      const own = el.getBoundingClientRect();
      for (const node of el.childNodes) {
        if (node.nodeType !== Node.TEXT_NODE || !node.textContent.trim()) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        for (const line of range.getClientRects()) {
          const box = style.overflow === "visible" ? line : new DOMRect(line.x, line.y, Math.min(line.right, own.right) - line.x, Math.min(line.bottom, own.bottom) - line.y);
          if (box.width < 4 || box.height < 6 || box.top < 0 || box.left < 0 || box.bottom > innerHeight || box.right > innerWidth) continue;
          const top = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
          if (!top || !(el === top || el.contains(top) || top.contains(el))) continue;
          found.push({ text: node.textContent.trim().slice(0, 30), ink: [r, gr, b], alpha: (a / 255) * shown, x: box.left, y: box.top, w: box.width, h: box.height });
        }
      }
    }
    return found;
  }, where);
  const hide = await page.addStyleTag({ content: "*{color:transparent!important;-webkit-text-fill-color:transparent!important}" });
  const behind = await pictureOf(page, { scale: "css" });
  await hide.evaluate((el) => el.remove());
  const ratios = await page.evaluate(
    async ([base64, pieces]) => {
      const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
      const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
      const g = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d");
      g.drawImage(bitmap, 0, 0);
      const { data, width } = g.getImageData(0, 0, bitmap.width, bitmap.height);
      const light = (rgb) => {
        const [r, gr, b] = rgb.map((v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
        return 0.2126 * r + 0.7152 * gr + 0.0722 * b + 0.05;
      };
      return pieces.map((p) => {
        let worst = 21;
        for (let y = Math.round(p.y + p.h * 0.2); y + 3 < p.y + p.h * 0.9; y += 3) {
          for (let x = Math.round(p.x); x + 4 <= p.x + p.w; x += 4) {
            const back = [0, 0, 0];
            for (let j = 0; j < 3; j++) for (let i = 0; i < 4; i++) for (let k = 0; k < 3; k++) back[k] += data[((y + j) * width + x + i) * 4 + k] / 12;
            const [a, b] = [light(back), light(p.ink.map((v, k) => v * p.alpha + back[k] * (1 - p.alpha)))];
            worst = Math.min(worst, Math.max(a, b) / Math.min(a, b));
          }
        }
        return worst;
      });
    },
    [behind.toString("base64"), pieces]
  );
  return { read: pieces.length, faint: pieces.map((p, i) => ({ text: p.text, ratio: ratios[i] })).filter((p) => p.ratio < 4.5) };
}

// The contrast of the words set straight on the page (.on-page and
// .on-page-plain) with what's right around their letters, where the page's own
// color is their edge (#1323). Unlike quietText's, they can't be hidden to see
// what's behind: the edge would go too. So they're drawn in the page's color,
// which leaves the edge, and where that differs from the page as it was is a
// letter. Each stretch of 8px is read by the ring of 2px around its letters,
// and the worst one counts. Down the page in `steps` of 140px, for a scene
// that stays put while the words scroll over it.
async function pageText(page, steps, where = ":is(.on-page, .on-page-plain, [data-phone-fold]), :is(.on-page, .on-page-plain, [data-phone-fold]) *") {
  await page.addStyleTag({ content: "*{transition:none!important}" });
  const worst = new Map();
  for (let step = 0; step < steps; step++) {
    await page.evaluate((y) => window.scrollTo(0, y), step * 140);
    await page.waitForTimeout(100);
    const shown = await pictureOf(page, { scale: "css" });
    const pieces = await page.evaluate((where) => {
      const g = new OffscreenCanvas(1, 1).getContext("2d", { willReadFrequently: true });
      const rgba = (color) => {
        g.clearRect(0, 0, 1, 1);
        g.fillStyle = color;
        g.fillRect(0, 0, 1, 1);
        return [...g.getImageData(0, 0, 1, 1).data];
      };
      const paper = rgba(getComputedStyle(document.documentElement).getPropertyValue("--background")).slice(0, 3);
      const found = [];
      const read = [];
      for (const el of document.querySelectorAll(where)) {
        const style = getComputedStyle(el);
        const [r, gr, b, a] = rgba(style.color);
        if (!a || style.visibility === "hidden" || el.closest("svg, .gradient-text")) continue;
        const size = parseFloat(style.fontSize);
        const needs = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700) ? 3 : 4.5;
        for (const node of el.childNodes) {
          if (node.nodeType !== Node.TEXT_NODE || !node.textContent.trim()) continue;
          read.push([el, a / 255]);
          const range = document.createRange();
          range.selectNodeContents(node);
          for (const box of range.getClientRects()) {
            // Clear of the bars at the top and, on a phone, the bottom.
            if (box.width < 4 || box.height < 6 || box.top < 64 || box.left < 0 || box.bottom > innerHeight - 70 || box.right > innerWidth) continue;
            found.push({ text: node.textContent.trim().slice(0, 30), needs, ink: [r, gr, b], alpha: a / 255, x: box.left, y: box.top, w: box.width, h: box.height });
          }
        }
      }
      for (const [el, alpha] of read) el.style.setProperty("color", `rgba(${paper.join(",")},${alpha})`, "important");
      return found;
    }, where);
    const edges = await pictureOf(page, { scale: "css" });
    await page.evaluate(() => {
      for (const el of document.querySelectorAll('[style*="!important"]')) if (el.style.getPropertyPriority("color")) el.style.removeProperty("color");
    });
    const ratios = await page.evaluate(
      async ([shown, edges, pieces]) => {
        const load = async (base64) => {
          const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], { type: "image/png" }));
          const g = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d");
          g.drawImage(bitmap, 0, 0);
          return g.getImageData(0, 0, bitmap.width, bitmap.height);
        };
        const was = await load(shown);
        const now = await load(edges);
        const light = (rgb) => {
          const [r, g, b] = rgb.map((v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
          return 0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05;
        };
        const at = (x, y) => (y * was.width + x) * 4;
        const differs = (x, y) => (x < 0 || y < 0 || x >= was.width || y >= was.height ? 0 : [0, 1, 2].reduce((sum, k) => sum + Math.abs(was.data[at(x, y) + k] - now.data[at(x, y) + k]), 0));
        return pieces.map((p) => {
          const [left, top, right, bottom] = [Math.floor(p.x), Math.floor(p.y), Math.ceil(p.x + p.w), Math.ceil(p.y + p.h)];
          let most = 0;
          for (let y = top; y < bottom; y++) for (let x = left; x < right; x++) most = Math.max(most, differs(x, y));
          const nearLetter = (x, y) => {
            for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) if (i * i + j * j <= 5 && differs(x + i, y + j) > most / 2) return true;
            return false;
          };
          let worst = 21;
          for (let from = left; from < right; from += 8) {
            const back = [0, 0, 0];
            let count = 0;
            for (let y = top; y < bottom; y++) {
              for (let x = from; x < Math.min(right, from + 8); x++) {
                if (differs(x, y) > most * 0.08 || !nearLetter(x, y)) continue;
                for (let k = 0; k < 3; k++) back[k] += now.data[at(x, y) + k];
                count++;
              }
            }
            if (count < 12) continue;
            const behind = back.map((v) => v / count);
            const [a, b] = [light(behind), light(p.ink.map((v, k) => v * p.alpha + behind[k] * (1 - p.alpha)))];
            worst = Math.min(worst, Math.max(a, b) / Math.min(a, b));
          }
          return worst;
        });
      },
      [shown.toString("base64"), edges.toString("base64"), pieces]
    );
    pieces.forEach((p, i) => {
      if (ratios[i] < (worst.get(p.text)?.ratio ?? 22)) worst.set(p.text, { text: p.text, needs: p.needs, ratio: ratios[i] });
    });
  }
  await page.evaluate(() => window.scrollTo(0, 0));
  return { read: worst.size, faint: [...worst.values()].filter((p) => p.ratio < p.needs) };
}

// Signed in through the real form. Enter before React has hydrated the form
// submits it natively, to the login page itself, and the wait for the admin then
// runs out. WebKit's slow frame cadence in CI lost that race (#448), and
// waiting for the network to go idle wasn't enough on ubuntu-26.04 (#498), so
// this waits for the form's own submit handler: React keeps an element's
// props under a `__reactProps$…` key once it has hydrated it. A sign-in that
// still doesn't arrive leaves signin-failed.png and says where the page stood.
async function signIn(ctx) {
  const login = await ctx.newPage();
  const errors = [];
  login.on("pageerror", (e) => errors.push(e.message));
  login.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  try {
    await login.goto(`${base}/admin/login`);
    await login.waitForFunction(
      () => {
        const form = document.querySelector('input[type="password"]')?.form;
        const key = form && Object.keys(form).find((k) => k.startsWith("__reactProps$"));
        return !!key && typeof form[key].onSubmit === "function";
      },
      null,
      { timeout: 30_000 }
    );
    await login.fill('input[type="password"]', PASSWORD);
    await login.keyboard.press("Enter");
    await login.waitForURL((u) => u.pathname === ADMIN_HOME, { timeout: 30_000 });
  } catch (e) {
    await login.screenshot({ path: path.join(OUT, "signin-failed.png"), fullPage: true }).catch(() => {});
    const alerts = await login.getByRole("alert").allInnerTexts().catch(() => []);
    const seen = [`at ${login.url()}`, ...alerts.map((a) => `alert: ${a}`), ...errors.map((m) => `error: ${m}`)];
    throw new Error(`sign-in didn't reach ${ADMIN_HOME} (${seen.join("; ")}): ${String(e?.message ?? e).split("\n")[0]}`);
  } finally {
    await login.close();
  }
}

// Sign in through /login as a named account, once there is more than one:
// the form then asks who. `lands` says where a successful sign-in arrives.
// Where a new member's sign-in lands (#644): its welcome the first time;
// after that page is left, the welcome is set aside (#1047), so a later
// sign-in may go home instead.
// A function declaration, so the phases above, which run first, can call it.
function welcomeOrHome(id) {
  welcomeOrHome.welcomed ??= new Set();
  const seen = welcomeOrHome.welcomed.has(id);
  welcomeOrHome.welcomed.add(id);
  return (p) => p === "/welcome" || (seen && p === "/");
}

// `keep`: the page it lands on is handed back open, for the caller to
// close, rather than closed here.
async function signInAs(ctx, username, password, lands, { keep = false } = {}) {
  const login = await ctx.newPage();
  let kept = false;
  try {
    await login.goto(`${base}/login`);
    await login.waitForFunction(
      () => {
        const form = document.querySelector('input[type="password"]')?.form;
        const key = form && Object.keys(form).find((k) => k.startsWith("__reactProps$"));
        return !!key && typeof form[key].onSubmit === "function";
      },
      null,
      { timeout: 30_000 }
    );
    // A second, hidden copy of the form has turned up under load (#648):
    // still a failure, but one that says what it found.
    const users = login.getByLabel("Username");
    if ((await users.count()) > 1) {
      const found = await users.evaluateAll((els) =>
        els.map((el) => {
          const hidden = el.closest("[hidden]");
          const box = el.getBoundingClientRect();
          const holder = el.closest("main, [id]");
          return `${hidden ? `hidden in <${hidden.tagName.toLowerCase()} id="${hidden.id}">` : "shown"} ${Math.round(box.width)}x${Math.round(box.height)}, in <${holder?.tagName.toLowerCase()} id="${holder?.id}">, form reads "${(el.form?.textContent ?? "").slice(0, 80)}"`;
        })
      );
      throw new Error(`${found.length} username fields: ${found.join(" | ")}`);
    }
    await users.fill(username);
    await login.fill('input[type="password"]', password);
    await login.keyboard.press("Enter");
    await login.waitForURL((u) => lands(u.pathname), { timeout: 30_000 });
    kept = keep;
    return kept ? login : undefined;
  } catch (e) {
    await login.screenshot({ path: path.join(OUT, "signin-as-failed.png"), fullPage: true }).catch(() => {});
    throw new Error(`sign-in as ${username} failed at ${login.url()}: ${String(e?.message ?? e).split("\n")[0]}`);
  } finally {
    if (!kept) await login.close();
  }
}

// Accounts (#590). With a member added and another invited by link: the
// account page as a member and as an admin, the page a one-time link opens
// (live, and gone), and the Accounts & groups editor, each audited in both
// schemes. Then the invite is used: its password is chosen, the person
// lands signed in on their welcome (#644), and the link works no more. Both
// accounts are removed at the end, so the later phases sign in as before.
async function accountsPhase(run) {
  const MEMBER = { id: "smoke-member", name: "Smoke Member", password: "smoke-member-password" };
  // A second new member for the dark pass: the first's welcome is set aside
  // once the light pass leaves it (#1047), and /welcome then goes home.
  const MEMBER_DARK = { id: "smoke-member-dark", name: "Smoke Member Dark", password: "smoke-member-dark-password" };
  const admin = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await signIn(admin);
  const api = (method, pathname, data) => admin.request[method](`${base}${pathname}`, { headers: { Origin: base }, ...(data ? { data } : {}) });
  const say = (what) => {
    throw new Error(what);
  };
  try {
    const made = await api("post", "/api/accounts", { ...MEMBER, mustChangePassword: false });
    if (!made.ok()) say(`adding the member failed: HTTP ${made.status()}`);
    const madeDark = await api("post", "/api/accounts", { ...MEMBER_DARK, mustChangePassword: false });
    if (!madeDark.ok()) say(`adding the second member failed: HTTP ${madeDark.status()}`);
    const invited = await api("post", "/api/accounts", { id: "smoke-invited", name: "Smoke Invited", invite: true });
    if (!invited.ok()) say(`adding the invited account failed: HTTP ${invited.status()}`);
    const token = (await invited.json()).invite?.token;
    if (!/^cci_[0-9a-f]{8}_[0-9a-f]{40}$/.test(token ?? "")) say("the invite came back without its link");

    for (const scheme of ["light", "dark"]) {
      const opts = { viewport: { width: 1440, height: 900 }, colorScheme: scheme };
      const a = await browser.newContext(opts);
      await signInAs(a, "admin", PASSWORD, (p) => p === "/");
      await run(a, "/admin/people", `admin-people-accounts-${scheme}`, async (page) => {
        // The row says so once (in its own column at this width; under the
        // name on a narrow one).
        await page.locator('[data-row="smoke-invited"]').filter({ hasText: "Invite not used yet" }).waitFor({ timeout: 10_000 });
      });
      await run(a, "/admin/people?edit=smoke-member", `admin-people-editor-${scheme}`, async (page) => {
        await page.locator("[data-inplace-editor]").getByRole("tab", { name: /^Sign-in/ }).click();
      });
      await run(a, "/admin/people?edit=smoke-member", `admin-people-sessions-${scheme}`, async (page) => {
        await page.locator("[data-inplace-editor]").getByRole("tab", { name: /^Sessions/ }).click();
      });
      await run(a, "/admin/people", `admin-people-new-${scheme}`, async (page) => {
        await page.getByRole("button", { name: "New account", exact: true }).click();
        await page.getByRole("region", { name: "New account" }).getByRole("tab", { name: /^Access/ }).click();
      });
      await run(a, "/admin/people", `admin-people-groups-${scheme}`, async (page) => {
        await page.getByRole("tab", { name: /^Groups/ }).click();
        await page.getByRole("region", { name: "Groups" }).waitFor({ timeout: 5_000 });
      });
      // Your own page (#638): an admin's, which is where its own sign-in
      // lives, and a member's (#582).
      await run(a, "/account?section=sign-in", `account-admin-${scheme}`);
      await a.close();
      const m = await browser.newContext(opts);
      // A new account's first sign-in opens its welcome (#644).
      const member = scheme === "light" ? MEMBER : MEMBER_DARK;
      // A welcome left part-way sets itself aside (#1047), so the sign-in's
      // page, closed on it once hydrated, could do so before /welcome was
      // opened again, which then went home (#1161). Held back until it's
      // been audited: the sign-in's page stays open on it, as the request
      // it sends as it closes, kept alive past the page, got by the route
      // that aborts it once more (#1161 again).
      const setAside = "**/api/account/welcome";
      await m.route(setAside, (route) => route.abort());
      const landed = await signInAs(m, member.id, member.password, welcomeOrHome(member.id), { keep: true });
      await run(m, "/welcome", `welcome-${scheme}`, async (page) => {
        // As long as the sign-in's own wait: a busy runner took more than
        // 10 seconds here once (#1107).
        await page.getByRole("heading", { name: "Pick a look" }).waitFor({ timeout: 30_000 });
      });
      await landed.close();
      await m.unroute(setAside);
      await run(m, "/account", `account-member-${scheme}`);
      // The old addresses still lead there (#698): /you to the section it
      // named, or to Sign-in for a link about signing in; /settings to the
      // look.
      const old = await m.newPage();
      for (const [from, section] of [["you?change=1", "sign-in"], ["you?section=tokens", "tokens"], ["settings", "look"]]) {
        await old.goto(`${base}/${from}`);
        const landed = new URL(old.url());
        if (landed.pathname !== "/account" || landed.searchParams.get("section") !== section || (from.includes("change") && landed.searchParams.get("change") !== "1")) {
          say(`/${from} led to ${landed.pathname}${landed.search}, not My account's ${section}`);
        }
      }
      await old.close();
      await m.close();
      // Where a one-time link leads, signed out: a live one, and one that
      // never was.
      const v = await browser.newContext(opts);
      await run(v, `/invite/${token}`, `invite-${scheme}`);
      await run(v, `/invite/cci_00000000_${"0".repeat(40)}`, `invite-gone-${scheme}`);
      await v.close();
    }

    // The invited person uses the link.
    const guest = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await guest.newPage();
    await page.goto(`${base}/invite/${token}`);
    await page.getByLabel("New password").fill("smoke-invited-password");
    await page.getByLabel("The same again").fill("smoke-invited-password");
    await page.getByRole("button", { name: "Set password", exact: true }).click();
    // Signed in, on to the welcome (#644), which ends once skipped.
    await page.waitForURL((u) => u.pathname === "/welcome", { timeout: 30_000 });
    await page.getByText(/Welcome, Smoke Invited/).waitFor({ timeout: 10_000 });
    // The last screen says it's over, and nothing there waits for the answer.
    // Read before it was stored, /welcome was still to come (#1239).
    const over = page.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname === "/api/account/welcome", { timeout: 30_000 });
    await page.getByRole("button", { name: "Skip the rest" }).click();
    await page.getByRole("heading", { name: "You're set, Smoke Invited" }).waitFor({ timeout: 10_000 });
    await page.getByRole("link", { name: "Go to your dashboard" }).click();
    await page.waitForURL((u) => u.pathname === "/", { timeout: 30_000 });
    await over;
    await page.goto(`${base}/welcome`);
    if (new URL(page.url()).pathname !== "/") say("the welcome was offered again after it ended");
    await guest.close();
    const listed = (await (await api("get", "/api/accounts")).json()).accounts.find((x) => x.id === "smoke-invited");
    if (!listed?.hasPassword || listed.invite !== null) say("using the link didn't set the password and spend the link");
    if (listed.sessions !== 1) say(`the invited account holds ${listed.sessions} sessions after using its link, not 1`);
    const again = await browser.newContext();
    const gone = await again.newPage();
    await gone.goto(`${base}/invite/${token}`);
    await gone.getByRole("heading", { name: "This link can't be used" }).waitFor({ timeout: 10_000 });
    await again.close();
    console.log("ok    an invite link sets a password once, signs the person in to their welcome, and then is gone");
  } catch (e) {
    failures.push(`accounts: ${e instanceof Error ? e.message.split("\n")[0] : e}`);
  } finally {
    // One account again, so the sign-in form asks for the password alone.
    for (const id of ["smoke-member", "smoke-member-dark", "smoke-invited"]) await api("delete", `/api/accounts/${id}`).catch(() => {});
    await admin.close();
  }
}

// The user side on a phone (#646): at 390px, with touch, in both schemes,
// signed out and as a new member, the dashboard, a board, You, Status,
// Weather, Calendar and Help, with sign-in and an invite signed out and the
// welcome a member lands on. Each is audited as every page is, and fails
// if it scrolls sideways. On the dashboard the bottom bar, the sheet its
// Boards tab opens and Customize's pins must each be a 44px tap target at
// least, and so must what's pressed on sign-in, My account and Help, and
// every field on any of these pages (#1309), whose text is 16px or more
// (#1300). Two of the admin's pages are held to the same for their fields.
// The accounts it adds are removed at the end.
async function phonePhase(run) {
  const MEMBER = { id: "smoke-phone", name: "Smoke Phone", password: "smoke-phone-password" };
  const admin = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  let groupedId = null;
  let groups = null;
  await signIn(admin);
  const api = (method, pathname, data) => admin.request[method](`${base}${pathname}`, { headers: { Origin: base }, ...(data ? { data } : {}) });
  const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
  // A tap target smaller than 44px each way (WCAG 2.5.5), by its name: in
  // the page as it is, and in a compact one, which a theme can bring to
  // everyone (#1297) and which took them all to 37px.
  const small = async (page, selector) => {
    const measure = (where) =>
      page.locator(selector).evaluateAll(
        (els, at) =>
          els
            .filter((el) => el.getClientRects().length > 0)
            .map((el) => ({ name: el.getAttribute("aria-label") || el.textContent.trim(), box: el.getBoundingClientRect() }))
            .filter(({ box }) => box.width < 43.5 || box.height < 43.5)
            .map(({ name, box }) => `"${name}" ${Math.round(box.width)}x${Math.round(box.height)}${at}`),
        where
      );
    const density = (v) =>
      page.evaluate((value) => {
        const { style } = document.documentElement;
        const was = style.getPropertyValue("--density");
        if (value) style.setProperty("--density", value);
        else style.removeProperty("--density");
        return was;
      }, v);
    const found = await measure("");
    const was = await density("0.85");
    found.push(...(await measure(" (compact)")));
    await density(was);
    return found;
  };
  const sideways = async (page, address) => {
    const spill = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    if (spill > 0) failures.push(`${address} at 390px: the page scrolls ${spill}px sideways`);
  };
  // A field an iPhone would zoom the page into: its text under 16px, at the
  // text size it has or at the small one (#824). A search inside a frame is
  // as tall as its frame allows, so that is what's measured.
  const FIELDS = 'main :is(input:not([type="checkbox"], [type="radio"], [type="range"], [type="color"], [type="file"], [type="search"]), select, textarea, label:has(> input[type="search"]))';
  const fields = async (page, address) => {
    const tiny = await page.evaluate(() => {
      const { style } = document.documentElement;
      const was = style.getPropertyValue("--text-size");
      const measure = (at) =>
        [...document.querySelectorAll("input:not([type=checkbox], [type=radio], [type=range], [type=color], [type=file]), select, textarea")]
          .filter((el) => el.getClientRects().length > 0 && parseFloat(getComputedStyle(el).fontSize) < 16)
          .map((el) => `"${el.getAttribute("aria-label") || el.labels?.[0]?.textContent.trim() || el.name}" ${getComputedStyle(el).fontSize}${at}`);
      const found = measure("");
      style.setProperty("--text-size", "0.9");
      found.push(...measure(" (small text)"));
      if (was) style.setProperty("--text-size", was);
      else style.removeProperty("--text-size");
      return found;
    });
    if (tiny.length) failures.push(`${address} at 390px: fields with text under 16px: ${tiny.join(", ")}`);
    const low = await small(page, FIELDS);
    if (low.length) failures.push(`${address} at 390px: fields under 44px: ${low.join(", ")}`);
  };
  // What's pressed on the pages #1309 found under 44px, beside their fields.
  const PRESSED = {
    "/login": "main button, main a",
    "/account": 'main a:text-is("Sign in")',
    "/account?section=dashboard": 'main button:text-is("Add")',
    "/help": "main h3 a, main li > a",
    "/help/themes": 'main summary, main details a, nav[aria-label="Next and previous topics"] a',
  };
  try {
    const made = await api("post", "/api/accounts", { ...MEMBER, mustChangePassword: false });
    if (!made.ok()) throw new Error(`adding the member failed: HTTP ${made.status()}`);
    const invited = await api("post", "/api/accounts", { id: "smoke-phone-invited", name: "Smoke Phone Invited", invite: true });
    if (!invited.ok()) throw new Error(`adding the invited account failed: HTTP ${invited.status()}`);
    const token = (await invited.json()).invite?.token;
    const pages = ["/", "/b/media", "/account", "/status", "/weather", "/calendar", "/reading", "/help"];
    for (const scheme of ["light", "dark"]) {
      for (const who of ["visitor", "member"]) {
        const ctx = await browser.newContext({ ...PHONE, colorScheme: scheme });
        // A new member lands on its welcome (#644) the first time.
        if (who === "member") await signInAs(ctx, MEMBER.id, MEMBER.password, welcomeOrHome(MEMBER.id));
        // A member's You with a section open, which hides the page's header
        // on a phone (#654).
        const own = who === "visitor" ? ["/login", `/invite/${token}`, "/help/themes"] : ["/welcome", "/account?section=dashboard"];
        for (const address of [...pages, ...own]) {
          const name = address === "/" ? "home" : address.startsWith("/invite/") ? "invite" : address.slice(1).replace(/[^a-z0-9]+/gi, "-");
          await run(ctx, address, `phone-${name}-${who}-${scheme}`, async (page) => {
            // A topic's list of the others is closed till it's pressed.
            if (address === "/help/themes") await page.locator("main summary").first().click();
            await sideways(page, address);
            await fields(page, address);
            const pressed = PRESSED[address];
            if (!pressed || (address === "/account" && who === "member")) return;
            if ((await page.locator(pressed).count()) === 0) failures.push(`${address} at 390px (${who}): nothing to measure of what's pressed there`);
            const tiny = await small(page, pressed);
            if (tiny.length) failures.push(`${address} at 390px (${who}): tap targets under 44px: ${tiny.slice(0, 8).join(", ")}`);
          });
        }
        // The bottom bar, then the sheet its Menu tab opens (#641, #793).
        await run(ctx, "/", `phone-menu-${who}-${scheme}`, async (page) => {
          const tabs = await small(page, 'nav[aria-label="Main"] a, nav[aria-label="Main"] button');
          if (tabs.length) failures.push(`the bottom bar at 390px (${who}): tap targets under 44px: ${tabs.join(", ")}`);
          await page.getByRole("navigation", { name: "Main" }).getByRole("button", { name: "Menu" }).click();
          const sheet = page.getByRole("dialog", { name: "Menu" });
          await sheet.waitFor({ timeout: 5_000 });
          const items = await small(page, '[role="dialog"][aria-label="Menu"] a, [role="dialog"][aria-label="Menu"] button');
          if (items.length) failures.push(`the Menu sheet at 390px (${who}): tap targets under 44px: ${items.join(", ")}`);
        });
        // Customize's pins (#642), on the apps a phone shows.
        await run(ctx, "/", `phone-customize-${who}-${scheme}`, async (page) => {
          await page.getByRole("button", { name: "Customize" }).first().click();
          await page.getByText("Customizing.").waitFor({ timeout: 5_000 });
          const pins = page.locator('button[aria-label^="Pin "], button[aria-label^="Unpin "]');
          const shown = await pins.evaluateAll((els) => els.filter((el) => el.getClientRects().length > 0).length);
          if (shown === 0) failures.push(`Customize at 390px (${who}): no pins on show`);
          const tiny = await small(page, 'button[aria-label^="Pin "], button[aria-label^="Unpin "]');
          if (tiny.length) failures.push(`Customize at 390px (${who}): pins under 44px: ${tiny.join(", ")}`);
        });
        // A board's links a household taps (#819): the calendar's View
        // calendar, a feed's headlines and its way to Reading (#1147),
        // and the bookmarks.
        for (const [address, name] of [["/b/hall", "hall"], ["/b/media", "media"]]) {
          await run(ctx, address, `phone-targets-${name}-${who}-${scheme}`, async (page) => {
            const links = 'a:text-is("View calendar"), a:text-is("More in Reading"), a[data-story], a[data-bookmark]';
            if ((await page.locator(links).count()) === 0) failures.push(`${address} at 390px (${who}): no calendar, feed or bookmark links to measure`);
            const tiny = await small(page, links);
            if (tiny.length) failures.push(`${address} at 390px (${who}): tap targets under 44px: ${tiny.join(", ")}`);
          });
        }
        // My account's choices and its way back to the list (#979, #1042).
        // The status page has nothing of the kind to measure here, where
        // status checks are off: its ranges and Refresh are measured in the
        // status unit, where they're on (#824).
        for (const [address, name] of [["/account?section=preferences", "account"], ["/status", "status"]]) {
          await run(ctx, address, `phone-targets-${name}-${who}-${scheme}`, async (page) => {
            const tiny = await small(
              page,
              '[role="group"] > button[aria-pressed], button:text-is("Refresh"), button:text-is("My account"), button:text-is("Settings")'
            );
            if (tiny.length) failures.push(`${address} at 390px (${who}): tap targets under 44px: ${tiny.join(", ")}`);
            await fields(page, address);
          });
        }
        await ctx.close();
      }
    }
    // The admin's fields, and the filters over its apps, which show once an
    // app has a group: the example home's have none.
    groups = await (await api("get", "/api/groups")).json();
    const grouped = await api("post", "/api/apps", { name: "Smoke Grouped", url: "https://grouped.example.com", monitor: false, private: false, groupName: "Smoke filters" });
    if (!grouped.ok()) throw new Error(`adding an app with a group failed: HTTP ${grouped.status()}`);
    groupedId = (await grouped.json()).id;
    const ctx = await browser.newContext({ ...PHONE, colorScheme: "light", storageState: await admin.storageState() });
    for (const address of ["/admin/apps", "/admin/look"]) {
      const page = await ctx.newPage();
      await page.goto(`${base}${address}`);
      await page.locator("main").locator("input, select").first().waitFor({ timeout: 10_000 });
      await fields(page, address);
      if (address === "/admin/apps") {
        const filters = '[role="group"][aria-label="Show one group"] button';
        await page.locator(filters, { hasText: "Smoke filters" }).waitFor({ timeout: 10_000 });
        const chips = await small(page, filters);
        if (chips.length) failures.push(`${address} at 390px: filters under 44px: ${chips.join(", ")}`);
      }
      await page.close();
    }
    await ctx.close();
    console.log("ok    the user side at 390px, signed out and as a member: no sideways scroll; fields of 16px text; and 44px tap targets, in a compact page too, in the fields, the bottom bar, its sheet, the pins, a board's links, sign-in, Help and My account's choices");
  } catch (e) {
    failures.push(`phone: ${e instanceof Error ? e.message.split("\n")[0] : e}`);
  } finally {
    if (groupedId) await api("delete", `/api/apps/${groupedId}`).catch(() => {});
    if (groups) await api("put", "/api/groups", groups).catch(() => {});
    for (const id of [MEMBER.id, "smoke-phone-invited"]) await api("delete", `/api/accounts/${id}`).catch(() => {});
    await admin.close();
  }
}

// What an app's card has of its integration (#1231) and an integration's list
// (#1232), on a board open to everyone: an admin gets the figures and the
// containers by name; a visitor only the figures that are for everyone, and
// the tile in place of the list. The board, its cards and its apps are this
// phase's own, and taken away after.
async function servicesPhase(run) {
  const admin = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await signIn(admin);
  const api = (method, pathname, data) => admin.request[method](`${base}${pathname}`, { headers: { Origin: base }, ...(data ? { data } : {}) });
  const must = async (what, made) => {
    const res = await made;
    if (!res.ok()) throw new Error(`${what} failed: HTTP ${res.status()} ${await res.text()}`);
    return res;
  };
  const apps = [];
  let groups;
  const LIST = "smoke-services-list";
  const CARDS = "smoke-services-apps";
  try {
    groups = await (await api("get", "/api/groups")).json();
    for (const app of [
      { name: "Smoke Resolver", url: "https://dns.example.com", integration: "adguard", figures: ["blocked", "queries"], figuresFor: "admin" },
      { name: "Smoke Boxes", url: "https://boxes.example.com", integration: "docker", figures: ["running", "unhealthy"], figuresFor: "public" },
    ])
      apps.push((await (await must("adding an app with figures", api("post", "/api/apps", { ...app, monitor: false, private: false, groupName: "Smoke services" }))).json()).id);
    const group = (await (await api("get", "/api/groups")).json()).find((g) => g.name === "Smoke services").id;
    await must("adding the apps card", api("put", `/api/widgets/${CARDS}`, { id: CARDS, type: "apps", title: "Services", filter: { group, tag: "", private: "any" } }));
    await must("adding the list card", api("put", `/api/widgets/${LIST}`, { id: LIST, type: "integration", integration: "docker", view: "list", visibility: "public" }));
    await must("adding the board", api("put", "/api/boards", { upsert: [{ id: "smoke-services", name: "Smoke services", visibility: "public" }] }));
    await must("placing them", api("put", "/api/boards/smoke-services/layout", { sections: [{ widget: CARDS, span: 12 }, { widget: LIST, span: 12 }] }));

    for (const [size, options] of [["", { viewport: { width: 1440, height: 900 } }], ["phone-", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }]])
      for (const scheme of ["light", "dark"]) {
        const ctx = await browser.newContext({ ...options, colorScheme: scheme, storageState: await admin.storageState() });
        await run(ctx, "/b/smoke-services", `${size}services-admin-${scheme}`, async (page) => {
          // On a phone too, where the list has the screen's whole width.
          await page.getByText("zigbee2mqtt").waitFor({ timeout: 10_000 });
          for (const label of ["blocked", "queries", "running", "unhealthy"]) await page.locator("dl dt", { hasText: label }).first().waitFor({ timeout: 10_000 });
          const spill = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
          if (spill > 0) failures.push(`/b/smoke-services (${size}${scheme}): the page scrolls ${spill}px sideways`);
        });
        await ctx.close();
      }

    const visitors = await (await fetch(`${base}/b/smoke-services`)).text();
    if (!visitors.includes("Smoke Resolver") || !visitors.includes("unhealthy")) failures.push("/b/smoke-services: an app or the figures for everyone are missing for a visitor");
    const told = ["zigbee2mqtt", "certbot", "queries", "adguard", "figuresFor", fakeServices.base.replace("http://", "")].filter((w) => visitors.includes(w));
    if (told.length) failures.push(`/b/smoke-services: a visitor's page carries ${told.join(", ")}`);
    else console.log("ok    an app's figures and an integration's list: an admin's have the figures and the names; a visitor's only the figures for everyone, and the tile");
  } catch (e) {
    failures.push(`services: ${e instanceof Error ? e.message.split("\n")[0] : e}`);
  } finally {
    await api("put", "/api/boards", { remove: ["smoke-services"] }).catch(() => {});
    for (const id of [LIST, CARDS]) await api("delete", `/api/widgets/${id}`).catch(() => {});
    for (const id of apps) await api("delete", `/api/apps/${id}`).catch(() => {});
    if (groups) await api("put", "/api/groups", groups).catch(() => {});
    await admin.close();
  }
}

// The household's Media page (#840). Off, it isn't there for anyone but an
// admin, and nor is any poster; set to members, a visitor gets neither
// while a member gets both; set to everyone, a visitor gets the page, with
// no server's address, name or path in it. Each page is audited, on a
// phone too, where its rows scroll sideways and the page doesn't. A Plex
// tile set to Members (#1165) is the member's and not a visitor's, and so
// are the page's rows as cards on a board (#1202), which go by the page's
// audience alone. The setting, the cards and the member are put back as
// they were.
async function mediaPhase(run) {
  const MEMBER = { id: "smoke-media", name: "Smoke Media", password: "smoke-media-password" };
  const admin = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await signIn(admin);
  const api = (method, pathname, data) => admin.request[method](`${base}${pathname}`, { headers: { Origin: base }, ...(data ? { data } : {}) });
  const say = (what) => {
    throw new Error(what);
  };
  const set = async (media) => {
    const res = await api("put", "/api/settings", { media });
    if (!res.ok()) say(`setting the Media page failed: HTTP ${res.status()}`);
  };
  const status = async (pathname, ctx) => (ctx ? (await ctx.request.get(`${base}${pathname}`, { maxRedirects: 0 })).status() : (await fetch(`${base}${pathname}`, { redirect: "manual" })).status);
  const posters = (html) => [...new Set([...html.matchAll(/\/api\/media\/poster\/[0-9a-f]{32}/g)].map((m) => m[0]))];
  const feeds = ["plex", "jellyfin", "sonarr", "radarr"];
  // Its rows as cards: a list, a row, and one the board's whole width.
  const cards = [
    { id: "smoke-media-added", type: "mediaAdded", title: "Added lately", span: 8 },
    { id: "smoke-media-episodes", type: "mediaEpisodes", title: "This week’s episodes", span: 16 },
    { id: "smoke-media-films", type: "mediaFilms", title: "Films coming", span: 24 },
  ];
  const cardsIn = (html) => cards.filter((c) => html.includes(`data-media-widget="${c.type}"`)).map((c) => c.type);
  try {
    // Off, as a fresh install has it.
    if ((await status("/media")) !== 404) say("/media is there for a visitor while it's off");
    await run(admin, "/media", "media-off-admin", async (page) => {
      await page.getByText("The Media page is off").waitFor({ timeout: 10_000 });
    });

    // For members: a member sees it, posters and all; a visitor neither.
    await set({ enabled: true, who: "members", integrations: feeds });
    const made = await api("post", "/api/accounts", { ...MEMBER, mustChangePassword: false });
    if (!made.ok()) say(`adding the member failed: HTTP ${made.status()}`);
    const member = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await signInAs(member, MEMBER.id, MEMBER.password, welcomeOrHome(MEMBER.id));
    const html = await (await member.request.get(`${base}/media`)).text();
    const found = posters(html);
    if (found.length < 5) say(`the member's page has ${found.length} posters`);
    // A visitor is asked to sign in, and brought back (the maintainer's
    // choice, #840), though its posters stay not found.
    const away = await fetch(`${base}/media`, { redirect: "manual" });
    if (![303, 307, 308].includes(away.status) || !/\/login\?next=%2Fmedia$/.test(away.headers.get("location") ?? "")) say(`a visitor isn't asked to sign in to /media while it's for members (HTTP ${away.status})`);
    if ((await status(found[0])) !== 404) say("a poster is there for a visitor while the page is for members");
    if ((await status(found[0], member)) !== 200) say("a poster isn't there for a member");
    // A Plex tile for members (#1165), on the public Media board: the member
    // gets what's playing, with nobody watching it and no server's name; a
    // visitor, nothing of it.
    const tile = { id: "smoke-members-tile", type: "integration", integration: "plex", view: "glance", visibility: "members" };
    const added = await api("put", `/api/widgets/${tile.id}`, tile);
    if (!added.ok()) say(`adding the members' tile failed: HTTP ${added.status()}`);
    const sections = (await (await api("get", "/api/config")).json()).boards.find((b) => b.id === "media").layout.sections;
    for (const { id, type } of cards) {
      const res = await api("put", `/api/widgets/${id}`, { id, type });
      if (!res.ok()) say(`adding the ${type} card failed: HTTP ${res.status()}`);
    }
    const placed = await api("put", "/api/boards/media/layout", {
      sections: [...sections, { widget: tile.id, span: 8 }, ...cards.map((c) => ({ widget: c.id, span: c.span }))],
    });
    if (!placed.ok()) say(`placing the members' tile and the page's cards failed: HTTP ${placed.status()}`);
    const theirs = await (await member.request.get(`${base}/b/media`)).text();
    if (!theirs.includes("Dune: Part Two")) say("the members' Plex tile doesn't say what's playing to a member");
    const told = ["Priya", "Jordan Lee", "plex-box", "Pixel 9"].filter((w) => theirs.includes(w));
    if (told.length) say(`the members' Plex tile tells a member ${told.join(", ")}`);
    const visitors = await (await fetch(`${base}/b/media`)).text();
    if (visitors.includes(tile.id) || visitors.includes("Dune: Part Two")) say("the members' Plex tile reached a visitor");
    if (cardsIn(theirs).length !== 3) say(`of the page's cards, a member's board has only ${cardsIn(theirs).join(", ") || "none"}`);
    const seen = cards.flatMap((c) => [c.id, c.type, c.title]).filter((w) => visitors.includes(w));
    if (seen.length) say(`the page's cards are for members, and a visitor's board carries ${seen.join(", ")}`);
    await member.close();
    for (const scheme of ["light", "dark"]) {
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: scheme });
      await signInAs(ctx, MEMBER.id, MEMBER.password, welcomeOrHome(MEMBER.id));
      await run(ctx, "/media", `media-member-${scheme}`, async (page) => {
        await page.locator("[data-media-card]").first().waitFor({ timeout: 10_000 });
        // Every poster on show came: none fell back to its letter.
        await page.waitForFunction(() => [...document.querySelectorAll("[data-media-card] img")].every((i) => i.complete), null, { timeout: 15_000 });
        const broken = await page.locator("[data-media-card] img").evaluateAll((els) => els.filter((i) => i.naturalWidth === 0).length);
        const shown = await page.locator("[data-media-card] img").count();
        if (shown < 5 || broken > 0) failures.push(`/media (${scheme}): ${shown} posters, ${broken} of them broken`);
        // And the menu offers it.
        await page.locator("[data-site-menu]:visible").first().click();
        // By its address: the smoke's boards have a Media board too.
        await page.getByRole("navigation", { name: "Site menu" }).locator('a[href="/media"]').waitFor({ timeout: 5_000 });
        await page.keyboard.press("Escape");
      });
      await ctx.close();
    }

    // For everyone: a visitor sees it too, on a phone as well, with nothing
    // of the servers' in it.
    await set({ enabled: true, who: "everyone", integrations: feeds });
    const open = await (await fetch(`${base}/media`)).text();
    const leaks = [fakeServices?.base, fakeServices?.base.replace("http://", ""), "plex-box", "media-box", "/library/metadata", "MediaCover", "/Items/", "X-Plex-Token", "fake-api-key"].filter((l) => l && open.includes(l));
    if (leaks.length) say(`the visitor's page carries ${leaks.join(", ")}`);
    if ((await status(posters(open)[0])) !== 200) say("a poster isn't there for a visitor while the page is for everyone");
    const board = await (await fetch(`${base}/b/media`)).text();
    if (cardsIn(board).length !== 3) say(`of the page's cards, a visitor's board has only ${cardsIn(board).join(", ") || "none"}`);
    const named = [fakeServices?.base, "plex-box", "media-box", "/library/metadata", "MediaCover", "fake-api-key"].filter((l) => l && board.includes(l));
    if (named.length) say(`the page's cards tell a visitor ${named.join(", ")}`);
    for (const scheme of ["light", "dark"]) {
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: scheme });
      await run(ctx, "/media", `media-visitor-${scheme}`);
      const walled = await overWall(browser, scheme, { viewport: { width: 1280, height: 800 } });
      await run(walled, "/media", `wall-media-${scheme}`, (page) => readOverWall(page, `/media over a wallpaper (${scheme})`, { cards: 0, words: 2 }));
      await walled.close();
      await run(ctx, "/b/media", `media-cards-visitor-${scheme}`, async (page) => {
        // The narrow card is a list of five, the others rows of posters
        // that scroll sideways, from the keyboard too.
        const shape = (type) =>
          page.locator(`[data-media-widget="${type}"] ul`).evaluate((ul) => ({
            down: getComputedStyle(ul).flexDirection === "column",
            shown: [...ul.children].filter((li) => li.getClientRects().length > 0).length,
          }));
        const [list, row] = [await shape("mediaAdded"), await shape("mediaFilms")];
        if (!list.down || list.shown !== 5) failures.push(`/b/media (${scheme}): the narrow Added lately isn't a list of five (${JSON.stringify(list)})`);
        if (row.down) failures.push(`/b/media (${scheme}): the wide Films coming isn't a row`);
        // The weather's hours and days side by side, whichever is chosen.
        const [hours, days] = [await page.getByRole("list", { name: "Next hours" }).boundingBox(), await page.getByRole("list", { name: "Days from today" }).boundingBox()];
        if (!hours || !days || Math.abs(hours.y - days.y) > 1) failures.push(`/b/media (${scheme}): a wide weather card doesn't have its hours and days side by side`);
      });
      await ctx.close();
      const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, colorScheme: scheme });
      await run(phone, "/media", `phone-media-visitor-${scheme}`, async (page) => {
        const spill = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        if (spill > 0) failures.push(`/media at 390px: the page scrolls ${spill}px sideways`);
        const row = await page.locator('[data-media-row="added"]').evaluate((el) => ({ scroll: el.scrollWidth - el.clientWidth, tab: el.tabIndex }));
        if (row.scroll <= 0) failures.push("/media at 390px: the row of what was added doesn't scroll sideways");
        if (row.tab !== 0) failures.push("/media at 390px: a row that scrolls can't be reached from the keyboard");
      });
      await run(phone, "/b/media", `phone-media-cards-visitor-${scheme}`, async (page) => {
        const spill = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        if (spill > 0) failures.push(`/b/media at 390px: with the page's cards, it scrolls ${spill}px sideways`);
        const link = await page.getByRole("link", { name: "View all: Films coming" }).boundingBox();
        if (!link || link.height < 44) failures.push(`/b/media at 390px: a card's View all is ${link?.height ?? 0}px tall`);
        if (!(await page.getByRole("list", { name: "Next hours" }).isVisible()) || (await page.getByRole("list", { name: "Days from today" }).count()))
          failures.push("/b/media at 390px: a weather card set to the hours doesn't show them alone");
      });
      await phone.close();
    }

    // Off again: gone for everyone but the admin, posters too.
    await set({ enabled: false });
    if ((await status("/media")) !== 404) say("/media is still there for a visitor once it's off");
    if ((await status(posters(open)[0])) !== 404) say("a poster is still there for a visitor once the page is off");
    const after = await (await fetch(`${base}/b/media`)).text();
    const left = cards.flatMap((c) => [c.id, c.type, c.title]).filter((w) => after.includes(w));
    if (left.length) say(`with the page off, a visitor's board still carries ${left.join(", ")}`);
    const adminBoard = await (await admin.request.get(`${base}/b/media`)).text();
    if (!adminBoard.includes("The Media page is off, so only admins see this card.")) say("with the page off, its cards don't say so to an admin");
    console.log("ok    /media: off, it's not there, posters neither; for members, a member's, and a visitor is asked to sign in, posters not theirs; a members' Plex tile says what's playing to a member, without who or the server, and isn't a visitor's; for everyone, a visitor's too, with no server's address, name or path, and rows that scroll sideways on a phone; and its rows as cards on a board go to the same people, off to an admin alone, who is told why");
  } catch (e) {
    failures.push(`media: ${e instanceof Error ? e.message.split("\n")[0] : e}`);
  } finally {
    await api("put", "/api/settings", { media: { enabled: false, who: "members", integrations: [] } }).catch(() => {});
    // Its rows go with it (#318).
    for (const id of ["smoke-members-tile", ...cards.map((c) => c.id)]) await api("delete", `/api/widgets/${id}`).catch(() => {});
    await api("delete", `/api/accounts/${MEMBER.id}`).catch(() => {});
    await admin.close();
  }
}

// The calendar page (#839), with the sample household's calendars on it. As
// a visitor meets it, in both schemes: the header for today, each of the
// month, the week and the agenda, and an entry's details, each audited;
// the month's keyboard (one Tab stop, the arrows between its days, Enter
// to pick one); a source hidden by its chip stays hidden after a reload;
// and a phone, which opens on the agenda, with nothing under 44px to press
// and no sideways scroll, in the month and the week too. Then what an
// admin turns on: a country's holidays, an announcement on its date, and
// Sonarr's and Radarr's releases, which a visitor gets only while the
// household's media (#840) is for everyone, with nothing of the services'
// in the page. The settings are put back as they were. A new install's
// page, with no calendar and no events, is newInstallCalendar's.
async function calendarPhase(run) {
  const admin = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await signIn(admin);
  const api = (method, pathname, data) => admin.request[method](`${base}${pathname}`, { headers: { Origin: base }, ...(data ? { data } : {}) });
  const say = (what) => {
    throw new Error(what);
  };
  const set = async (settings) => {
    const res = await api("put", "/api/settings", settings);
    if (!res.ok()) say(`saving the calendar's settings failed: HTTP ${res.status()}`);
  };
  const viewButton = (page, name) => page.getByRole("group", { name: "Calendar view" }).getByRole("button", { name, exact: true });
  const pick = async (page, name) => {
    await viewButton(page, name).click();
    await page.getByRole("group", { name: "Calendar view" }).getByRole("button", { name, exact: true, pressed: true }).waitFor({ timeout: 5_000 });
  };
  // The page once it knows its screen: one bar of views, not the two it's
  // sent with.
  const settled = async (page) => {
    await page.waitForFunction(() => document.querySelectorAll('[role="group"][aria-label="Calendar view"]').length === 1, null, { timeout: 10_000 });
  };
  const small = (page, root = "main") =>
    page.locator(`${root} button, ${root} a`).evaluateAll((els) =>
      els
        .filter((el) => el.getClientRects().length > 0)
        .map((el) => ({ name: el.getAttribute("aria-label") || el.textContent.trim().slice(0, 40), box: el.getBoundingClientRect() }))
        .filter(({ box }) => box.width < 43.5 || box.height < 43.5)
        .map(({ name, box }) => `"${name}" ${Math.round(box.width)}x${Math.round(box.height)}`)
    );
  const before = (await (await api("get", "/api/config")).json()).settings ?? {};
  try {
    for (const scheme of ["light", "dark"]) {
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: scheme });
      const where = `/calendar (${scheme})`;
      await run(ctx, "/calendar", `calendar-month-${scheme}`, async (page) => {
        await settled(page);
        if ((await viewButton(page, "Month").getAttribute("aria-pressed")) !== "true") failures.push(`${where}: a wide screen doesn't open on the month`);
        const main = page.locator("main");
        const today = await main.locator("time[datetime]").first().getAttribute("datetime");
        if (!/^\d{4}-\d{2}-\d{2}$/.test(today ?? "")) failures.push(`${where}: the header has no date`);
        const text = await main.innerText();
        for (const needed of ["Bin day", "Sunrise", "Sunset", "lit"]) if (!text.includes(needed)) failures.push(`${where}: the page doesn't say "${needed}"`);
        if (scheme !== "light") return;
        // The month's keyboard: one Tab stop, the arrows, Enter.
        const stops = await page.locator("#calendar-views [data-calendar-day]:not([disabled])").evaluateAll((els) => els.filter((el) => el.tabIndex === 0).length);
        if (stops !== 1) failures.push(`${where}: the month has ${stops} Tab stops, not one`);
        const pressed = page.locator('#calendar-views [data-calendar-day][aria-pressed="true"]');
        await pressed.focus();
        const from = await pressed.getAttribute("aria-label");
        // Toward the middle of the month, so there's a day to move to.
        await page.keyboard.press(Number(today.slice(8)) > 15 ? "ArrowLeft" : "ArrowRight");
        const to = await page.evaluate(() => document.activeElement?.getAttribute("aria-label"));
        if (!to || to === from) failures.push(`${where}: an arrow key didn't move from ${from}`);
        await page.keyboard.press("Enter");
        const picked = await page.evaluate(() => document.activeElement?.getAttribute("aria-pressed"));
        if (picked !== "true") failures.push(`${where}: Enter didn't pick the day the arrow moved to`);
        await page.getByRole("button", { name: "Today", exact: true }).click();
      });
      await run(ctx, "/calendar", `calendar-week-${scheme}`, async (page) => {
        await settled(page);
        await pick(page, "Week");
        const days = await page.locator("#calendar-views ol > li").count();
        if (days !== 7) failures.push(`${where}: the week has ${days} days`);
      });
      await run(ctx, "/calendar", `calendar-agenda-${scheme}`, async (page) => {
        await settled(page);
        // The view picked is remembered: the week, from the last page.
        if (scheme === "light" && (await viewButton(page, "Week").getAttribute("aria-pressed")) !== "true") failures.push(`${where}: the view picked wasn't remembered`);
        await pick(page, "Agenda");
        await page.locator("#calendar-views").getByRole("heading", { level: 3 }).first().waitFor({ timeout: 5_000 });
      });
      await run(ctx, "/calendar", `calendar-details-${scheme}`, async (page) => {
        await settled(page);
        // Today's header lists it; the agenda points up to it (#1150).
        const row = page.locator("main").getByRole("button", { name: /Bin day/ }).first();
        await row.focus();
        await page.keyboard.press("Enter");
        const dialog = page.getByRole("dialog", { name: "Bin day" });
        await dialog.waitFor({ timeout: 5_000 });
        const said = await dialog.innerText();
        for (const needed of ["When", "From"]) if (!said.includes(needed)) failures.push(`${where}: an entry's details don't say "${needed}"`);
        if (scheme !== "light") return;
        await page.keyboard.press("Escape");
        await dialog.waitFor({ state: "detached", timeout: 5_000 });
        if (!(await row.evaluate((el) => el === document.activeElement))) failures.push(`${where}: closing an entry's details didn't give the focus back`);
        await row.click();
        await dialog.waitFor({ timeout: 5_000 });
      });
      if (scheme === "light") {
        // A source hidden by its chip stays hidden after a reload.
        const page = await ctx.newPage();
        await page.goto(`${base}/calendar`);
        await settled(page);
        const chips = page.getByRole("group", { name: "Show on the calendar" });
        const first = chips.getByRole("button").first();
        const name = (await first.innerText()).trim();
        const shown = () => page.locator("main").getByText("Bin day").count();
        if ((await shown()) === 0) failures.push(`${where}: the household's calendar isn't on the page`);
        await first.click();
        if ((await first.getAttribute("aria-pressed")) !== "false") failures.push(`${where}: pressing ${name}'s chip didn't hide it`);
        if ((await shown()) !== 0) failures.push(`${where}: ${name} is hidden and its events are still on the page`);
        await page.reload();
        await settled(page);
        await page.waitForFunction(() => document.querySelector('[role="group"][aria-label="Show on the calendar"] button')?.getAttribute("aria-pressed") === "false", null, { timeout: 5_000 }).catch(() => failures.push(`${where}: a hidden source wasn't remembered after a reload`));
        await page.close();
      }
      await ctx.close();

      // A phone opens on the agenda; nothing to press is under 44px, and
      // the page never scrolls sideways, in any view, nor in an entry's
      // details, opened from the agenda.
      const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, colorScheme: scheme });
      for (const view of ["Agenda", "Month", "Week"]) {
        await run(phone, "/calendar", `phone-calendar-${view.toLowerCase()}-${scheme}`, async (page) => {
          await settled(page);
          if (view === "Agenda" && (await viewButton(page, "Agenda").getAttribute("aria-pressed")) !== "true") failures.push(`${where} at 390px: a phone doesn't open on the agenda`);
          await pick(page, view);
          const spill = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
          if (spill > 0) failures.push(`${where} at 390px, ${view}: the page scrolls ${spill}px sideways`);
          const tiny = await small(page);
          if (tiny.length) failures.push(`${where} at 390px, ${view}: tap targets under 44px: ${tiny.slice(0, 6).join(", ")}`);
          if (view !== "Agenda") return;
          await page.locator("main").getByRole("button", { name: /Bin day/ }).first().click();
          await page.getByRole("dialog", { name: "Bin day" }).waitFor({ timeout: 5_000 });
          const tinyThere = await small(page, '[role="dialog"]');
          if (tinyThere.length) failures.push(`${where} at 390px, an entry's details: tap targets under 44px: ${tinyThere.join(", ")}`);
        });
      }
      await phone.close();
    }
    console.log("ok    /calendar with the household's calendars: today's header, the month, the week, the agenda and an entry's details; the month's keyboard; a hidden source remembered; and a phone on the agenda with 44px targets and no sideways scroll");

    // What an admin turns on. The releases wait a moment for a service the
    // first time (the page goes without them rather than wait, and says
    // they couldn't be read), so the page is read until they're on it.
    const soon = new Date(Date.now() + 2 * 3_600_000);
    const notice = { id: "smoke-calendar", title: "Router swap", body: "The Wi-Fi is **down** for an hour.", kind: "maintenance", startsAt: soon.toISOString(), endsAt: new Date(soon.getTime() + 3_600_000).toISOString(), apps: [] };
    await set({ calendarPage: { holidays: "us" }, statusAnnouncements: [...(before.statusAnnouncements ?? []), notice], media: { enabled: true, who: "everyone", integrations: ["sonarr", "radarr"] } });
    const read = async () => (await fetch(`${base}/calendar`)).text();
    let open = await read();
    for (let i = 0; i < 20 && !(open.includes("Severance") && open.includes("Dune: Part Two")); i++) {
      await new Promise((r) => setTimeout(r, 500));
      open = await read();
    }
    for (const needed of ["Holidays", "Router swap", "Episodes", "Films", "Severance", "Dune: Part Two"]) if (!open.includes(needed)) say(`with it all turned on, a visitor's page has no "${needed}"`);
    const leaks = [fakeServices?.base, fakeServices?.base.replace("http://", ""), integrationUrl, "fake-api-key", "MediaCover", "/api/v3/", "titleSlug"].filter((l) => l && open.includes(l));
    if (leaks.length) say(`the visitor's page carries ${leaks.join(", ")}`);
    for (const scheme of ["light", "dark"]) {
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: scheme });
      await run(ctx, "/calendar", `calendar-full-${scheme}`, async (page) => {
        await settled(page);
        const chips = await page.getByRole("group", { name: "Show on the calendar" }).getByRole("button").allInnerTexts();
        for (const needed of ["Holidays", "Announcements", "Episodes", "Films"]) if (!chips.some((c) => c.includes(needed))) failures.push(`/calendar (${scheme}): no chip for ${needed}`);
      });
      await ctx.close();
    }
    // For members only: a visitor's page has none of it.
    await set({ media: { enabled: true, who: "members", integrations: ["sonarr", "radarr"] } });
    const closed = await read();
    for (const kept of ["Episodes", "Films", "Severance", "Dune: Part Two"]) if (closed.includes(kept)) say(`a visitor's page still has "${kept}" while the releases are for members`);
    if (!closed.includes("Holidays")) say("the holidays went with the releases");
    console.log("ok    /calendar with holidays, an announcement and the releases: a visitor gets the releases only while they're for everyone, with nothing of the services' in the page");
  } catch (e) {
    failures.push(`calendar: ${e instanceof Error ? e.message.split("\n")[0] : e}`);
  } finally {
    await api("put", "/api/settings", {
      calendarPage: { holidays: before.calendarPage?.holidays ?? "" },
      statusAnnouncements: before.statusAnnouncements ?? [],
      media: { enabled: before.media?.enabled ?? false, who: before.media?.who ?? "members", integrations: before.media?.integrations ?? [] },
    }).catch(() => {});
    await admin.close();
  }
}

// A font an admin uploads (#825), on the page people get: added through the
// form on Site look, set as the site's, and what a signed-out visitor's
// page is drawn in, from CtrlCenter itself. Only the built page can say so:
// the font's styles are the layout's, and the page's policy is the proxy's.
// Then deleted, with the page back in the standard font. The site's look is
// put back as it was.
async function fontsPhase(run) {
  const admin = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await signIn(admin);
  const api = (method, pathname, data) => admin.request[method](`${base}${pathname}`, { headers: { Origin: base }, ...(data ? { data } : {}) });
  const { theme, visitorTheming } = await (await api("get", "/api/settings")).json();
  const file = path.join(ROOT, "node_modules/@fontsource-variable/fredoka/files/fredoka-latin-wght-normal.woff2");
  // What the text of a page is drawn in, and whether that font's file came.
  // A font's file of further letters is named before it (#1266).
  const drawn = (page) =>
    page.evaluate(async () => {
      await document.fonts.ready;
      const first = getComputedStyle(document.body).fontFamily.split(",").map((f) => f.replaceAll('"', "").trim()).find((f) => !f.endsWith(" letters"));
      return { first, loaded: [...document.fonts].some((f) => f.family.replaceAll('"', "") === first && f.status === "loaded") };
    });
  let id = null;
  try {
    await run(admin, "/admin/look", "admin-look-font-upload", async (page) => {
      const card = page.getByRole("region", { name: "Uploaded fonts" });
      await card.getByTestId("font-file").setInputFiles({ name: "notes.woff2", mimeType: "font/woff2", buffer: Buffer.from("not a font") });
      await card.getByRole("alert").filter({ hasText: "can't read that file as a font" }).waitFor({ timeout: 5_000 });
      await card.getByTestId("font-file").setInputFiles(file);
      const name = card.getByRole("textbox", { name: "Name" });
      await name.waitFor({ timeout: 5_000 });
      await name.fill("Smoke Rounded");
      await card.getByRole("button", { name: "Add font" }).click();
      await card.getByRole("button", { name: "Rename Smoke Rounded" }).waitFor({ timeout: 5_000 });
      // The form again, for the audit and the picture.
      await card.getByTestId("font-file").setInputFiles(file);
      await name.waitFor({ timeout: 5_000 });
    });
    id = (await (await api("get", "/api/fonts")).json()).find((f) => f.name === "Smoke Rounded")?.id;
    if (!id) throw new Error("the uploaded font isn't in the list");
    const set = await api("put", "/api/settings", { theme: { ...theme, font: id } });
    if (!set.ok()) throw new Error(`setting the site in the uploaded font failed: HTTP ${set.status()}`);
    const visitor = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await run(visitor, "/", "home-uploaded-font", async (page) => {
      const got = await drawn(page);
      if (got.first !== id || !got.loaded) failures.push(`/ set in an uploaded font: a visitor's page is drawn in ${got.first}${got.loaded ? "" : ", whose file didn't load"}`);
    });
    for (const [method, pathname] of [["get", "/api/fonts"], ["delete", `/api/fonts/${id}`]]) {
      const res = await visitor.request[method](`${base}${pathname}`, { headers: { Origin: base } });
      if (res.status() !== 401) failures.push(`${method.toUpperCase()} ${pathname} as a visitor: HTTP ${res.status()}, not 401`);
    }
    // What it's called is for someone who may choose it. The styles have its
    // id alone.
    for (const [who, named] of [["all", true], ["packs", false]]) {
      await api("put", "/api/settings", { visitorTheming: who });
      const html = await (await visitor.request.get(`${base}/`)).text();
      if (html.includes("Smoke Rounded") !== named) failures.push(`a visitor's page, where they may change ${who}, ${named ? "doesn't name" : "names"} the uploaded font`);
      if (!html.includes(id)) failures.push(`a visitor's page, where they may change ${who}, hasn't the uploaded font's styles`);
    }
    const gone = await api("delete", `/api/fonts/${id}`);
    if (!gone.ok()) throw new Error(`deleting the uploaded font failed: HTTP ${gone.status()}`);
    const after = await visitor.newPage();
    await after.goto(`${base}/`);
    const got = await drawn(after);
    if (got.first === id || !got.loaded) failures.push(`/ after its font was deleted: drawn in ${got.first}${got.loaded ? "" : ", which didn't load"}`);
    id = null;
    // Łódź and İzmir are in the font too, from its file of further letters,
    // which a page without such a letter doesn't download (#1266).
    const letters = () => after.evaluate(async () => {
      await document.fonts.ready;
      return [...document.fonts].filter((f) => f.family.includes(" letters") && f.status !== "unloaded").map((f) => `${f.family.replaceAll('"', "")} ${f.status}`);
    });
    const none = await letters();
    if (none.length) failures.push(`/ downloads letters it has no use for: ${none.join(", ")}`);
    await after.evaluate(() => {
      const p = document.createElement("p");
      p.textContent = "Łódź, Příbram, İzmir";
      document.body.append(p);
      // The stand-in, a font of the device's, may not be on this one.
      return document.fonts.load("16px " + getComputedStyle(p).fontFamily, p.textContent).then(() => {}, () => {});
    });
    const some = await letters();
    if (some.join() !== `${got.first} letters loaded`) failures.push(`/ with Łódź and İzmir on it has ${some.join(", ") || "no more letters"}, not ${got.first}'s`);
    await visitor.close();
    console.log("ok    an uploaded font: added on Site look, a visitor's page drawn in it, and the standard one once it's deleted");
  } catch (e) {
    failures.push(`fonts: ${e instanceof Error ? e.message.split("\n")[0] : e}`);
  } finally {
    await api("put", "/api/settings", { theme, visitorTheming }).catch(() => {});
    if (id) await api("delete", `/api/fonts/${id}`).catch(() => {});
    await admin.close();
  }
}

// A backup over 10 MB, put back through the Backup page (#1338). Next cut one
// off there on its way through the proxy, which only the built server does.
// It's this home's own export with wallpapers added, so the home stays as it
// was; the wallpapers are taken out again.
async function backupPhase() {
  const admin = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await signIn(admin);
  const wallpapers = ["a", "b", "c", "d"].map((n) => ({ name: `wallpaper-smoke-${n}.png`, bytes: randomBytes(3_500_000) }));
  try {
    const config = await (await admin.request.get(`${base}/api/config`)).json();
    const file = Buffer.from(JSON.stringify({ ...config, uploads: [...(config.uploads ?? []), ...wallpapers.map(({ name, bytes }) => ({ name, data: bytes.toString("base64") }))] }));
    // The proxy doesn't stand in front of this address, so its route does.
    const visitor = await browser.newContext();
    for (const [who, ctx, origin] of [["a visitor", visitor, base], ["another site", admin, "https://evil.example.com"]]) {
      const res = await ctx.request.post(`${base}/api/config/restore`, { headers: { Origin: origin }, data: { settings: { title: "Taken" } } });
      if (res.status() !== 401) failures.push(`/api/config/restore from ${who}: HTTP ${res.status()}, not 401`);
    }
    await visitor.close();
    const page = await admin.newPage();
    await page.goto(`${base}/admin/backup`);
    const answered = page.waitForResponse((r) => r.url().endsWith("/api/config/restore"), { timeout: 30_000 });
    await page.getByLabel("Import configuration file").setInputFiles({ name: "backup.json", mimeType: "application/json", buffer: file });
    await page.getByRole("button", { name: "Replace configuration" }).click();
    const res = await answered;
    if (!res.ok()) throw new Error(`a backup of ${(file.length / 1e6).toFixed(0)} MB was refused: HTTP ${res.status()} ${await res.text()}`);
    for (const { name, bytes } of wallpapers) {
      const back = await admin.request.get(`${base}/api/icons/${name}`);
      if (!back.ok() || !bytes.equals(await back.body())) failures.push(`a backup of ${(file.length / 1e6).toFixed(0)} MB: ${name} didn't come back whole`);
    }
    // Whatever order its parts are in: one added since the home was made
    // (alert settings, by the status phase) comes last before, and not after.
    const rest = (backup) => ({ ...backup, uploads: null });
    if (!isDeepStrictEqual(rest(await (await admin.request.get(`${base}/api/config`)).json()), rest(config))) failures.push("restoring this home's own backup changed it");
    console.log(`ok    a backup of ${(file.length / 1e6).toFixed(0)} MB restored through the Backup page, and refused to anyone else`);
  } catch (e) {
    failures.push(`backup: ${e instanceof Error ? e.message.split("\n")[0] : e}`);
  } finally {
    for (const { name } of wallpapers) await admin.request.delete(`${base}/api/icons?name=${name}`, { headers: { Origin: base } }).catch(() => {});
    await admin.close();
  }
}

// The policy a file is sent with (#1339), which only the built server can
// say: a route's own was replaced by the page's on its way out. And an
// uploaded SVG opened at its own address, where it's a document: it's drawn
// in its own styles, and its script doesn't run.
async function filesPhase() {
  const admin = await browser.newContext();
  await signIn(admin);
  let name = null;
  try {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"><style>rect{fill:rgb(1,2,3)}</style><rect width="9" height="9"/><script>document.documentElement.dataset.ran = "yes"</script></svg>`;
    const saved = await admin.request.post(`${base}/api/icons`, { headers: { Origin: base }, multipart: { file: { name: "smoke.svg", mimeType: "image/svg+xml", buffer: Buffer.from(svg) } } });
    if (!saved.ok()) throw new Error(`uploading an icon failed: HTTP ${saved.status()}`);
    ({ name } = await saved.json());
    // The last three are for things this home hasn't got: a 404 is held to it too.
    for (const at of [`/api/icons/${name}`, "/api/icons/cdn/plex", "/api/status/badge/none.svg", "/api/media/poster/none", "/api/fonts/uploadffffffff"]) {
      const policies = (await fetch(`${base}${at}`)).headers.get("content-security-policy") ?? "";
      if (!policies.startsWith("default-src 'none'; ") || policies.includes("default-src 'self'")) failures.push(`${at} is sent with the policy ${JSON.stringify(policies.slice(0, 60))}, not a file's own`);
    }
    const page = await admin.newPage();
    await page.goto(`${base}/api/icons/${name}`);
    const drawn = await page.evaluate(() => ({ fill: getComputedStyle(document.querySelector("rect")).fill, ran: document.documentElement.dataset.ran ?? null }));
    if (drawn.fill !== "rgb(1, 2, 3)" || drawn.ran) failures.push(`an uploaded SVG at its own address: ${JSON.stringify(drawn)}`);
    console.log("ok    a file at its own address is held to its own policy, and an uploaded SVG's script doesn't run");
  } catch (e) {
    failures.push(`files: ${e instanceof Error ? e.message.split("\n")[0] : e}`);
  } finally {
    if (name) await admin.request.delete(`${base}/api/icons?name=${name}`, { headers: { Origin: base } }).catch(() => {});
    await admin.close();
  }
}

// A port nothing listens on (bound then released).
function freePort() {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.listen(0, "127.0.0.1", () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

// A local TLS server whose certificate expires in five days — inside the TLS
// check's default 14-day warning window. Null when openssl isn't available.
async function startTlsServer() {
  const dir = (tlsDir = fs.mkdtempSync(path.join(os.tmpdir(), "ctrlcenter-smoke-tls-")));
  try {
    execFileSync(
      "openssl",
      ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "5", "-subj", "/CN=localhost",
        "-keyout", path.join(dir, "key.pem"), "-out", path.join(dir, "cert.pem")],
      { stdio: "ignore" }
    );
  } catch {
    return null;
  }
  tlsServer = tls.createServer(
    { key: fs.readFileSync(path.join(dir, "key.pem")), cert: fs.readFileSync(path.join(dir, "cert.pem")) },
    (socket) => socket.end()
  );
  return new Promise((resolve) => tlsServer.listen(0, "127.0.0.1", () => resolve(tlsServer.address().port)));
}

if (failures.length) {
  console.error(`\n${failures.length} failure(s):`);
  for (const f of failures) console.error(`FAIL  ${f}`);
  console.error(`\n--- server log (${logPath}) ---\n${fs.readFileSync(logPath, "utf8")}`);
  removeTemp();
  process.exit(1);
}
removeTemp();
console.log(`\nSmoke test${BROWSER === "chromium" ? "" : ` (${ENGINE})`} passed; screenshots in ${path.relative(ROOT, OUT) || OUT}`);
