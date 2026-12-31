#!/usr/bin/env node
// What a release leaves behind, for the upgrade tests (#1446, #1460, #1461):
//
//   node scripts/release-home.mjs 3.10 [--image <image>] [--out <folder>]
//
// starts that release's own image on a folder made of its own sample home and
// everything its config could hold (release-shapes.mjs), uses it as a
// household would, through its own API and in a browser, stops it, and keeps
// what it wrote in lib/__fixtures__: its config as config-<release>.yaml, and
// the rest of the folder and what a browser kept in data-<release>/. The
// release reads its own config back first: a shape it doesn't know, or left
// out, is named and nothing is kept.
//
// It takes about six minutes, as a release writes the charts' readings every
// five. It needs Docker and Playwright's Chromium.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { parseArgs } from "node:util";
import * as YAML from "js-yaml";
import { fakeIntegrations, startFakeServices } from "./fake-services.mjs";
import { homeOf, upTo } from "./release-shapes.mjs";
import { IMAGE, PEOPLE, docker, pastChecks, person, signIn, start, totpCode, until } from "./running-release.mjs";
import { browsersOf } from "./release-browser.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const { values: opts, positionals } = parseArgs({ allowPositionals: true, options: { image: { type: "string" }, out: { type: "string" } } });
const release = positionals[0];
if (!/^\d+\.\d+$/.test(release ?? "")) {
  console.error("Usage: release-home.mjs <major.minor> [--image <image>] [--out <folder>]");
  process.exit(2);
}
const has = (since) => upTo(since, release) <= 0;
const image = opts.image ?? `${IMAGE}:${release}`;
const out = path.resolve(opts.out ?? path.join(ROOT, "lib", "__fixtures__"));
const git = (...args) => execFileSync("git", args, { cwd: ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
// Its sample home: from its tag, or as it is here before it's out.
const tag = git("tag", "-l", `v${release}.*`, "--sort=-v:refname").split("\n").find((t) => /^v[\d.]+$/.test(t)) ?? "HEAD";

// --- The folder it starts on -----------------------------------------------------

const PORT = 39391;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), `ctrlcenter-${release}-`));
const inDir = (...p) => path.join(dir, ...p);
const readJson = (file) => JSON.parse(fs.readFileSync(file, "utf8"));
const services = await startFakeServices(39501);
const sample = YAML.load(git("show", has("3.4") ? `${tag}:scripts/screenshots.yaml` : `${tag}:config/config.example.yaml`));
// Every kind the sample services answer for, and one that's gone since:
// Readarr, until 3.8.
const kinds = fakeIntegrations(services.base);
kinds.push({ ...kinds.find((i) => i.type === "lidarr"), id: "readarr", type: "readarr", url: `${services.base}/readarr` });
const config = homeOf(release, sample, kinds, services.base);
// Its integrations go in by its API, which says which kinds it takes.
const { integrations, ...home } = config;
const comment = `# A home as CtrlCenter ${release} saved it, for the upgrade tests. Everything in\n# it is made up. scripts/release-home.mjs wrote it.\n`;
fs.writeFileSync(inDir("config.yaml"), comment + YAML.dump(home, { lineWidth: -1 }));
// Keys anyone can read, for a home with nothing in it to keep.
const madeUp = (words) => Buffer.from(words.padEnd(32, ".")).toString("base64url");
if (has("3.4")) fs.writeFileSync(inDir("config.key"), `${madeUp("made up for the upgrade tests")}\n`, { mode: 0o600 });
fs.writeFileSync(inDir("session-secret"), `${madeUp("made up for signing in tests")}\n`, { mode: 0o600 });
fs.writeFileSync(inDir("status-history.json"), JSON.stringify(pastChecks(config.apps.slice(0, 3).map((a) => a.id), 3)));

// --- Used -----------------------------------------------------------------------

const app = await start(image, dir, { name: `ctrlcenter-upgrade-home-${release}`, port: PORT, env: { ADMIN_PASSWORD: "made-up-first-password" } });
const about = { release, version: docker("inspect", "-f", '{{index .Config.Labels "org.opencontainers.image.version"}}', image), wroteAt: 0, cookies: {} };
try {
  const { base } = app;
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
  const upload = (name, type = "image/png", bytes = png) => {
    const form = new FormData();
    form.set("file", new Blob([bytes], { type }), name);
    return form;
  };
  const made = await signIn(base, { username: "admin", password: "made-up-first-password" });
  await made.must("POST", "/api/password", { current: "made-up-first-password", next: PEOPLE.admin.password });
  const admin = await signIn(base, PEOPLE.admin);

  const taken = [];
  for (const i of integrations) {
    const r = await admin.ask("PUT", "/api/integrations", [...taken, i]);
    if (r.ok) taken.push(i);
    else if (!/type|option|expected one of|enum/i.test(r.text)) throw new Error(`${i.type}: ${r.status} ${r.text.slice(0, 300)}`);
  }
  console.log(`${taken.length} of ${integrations.length} kinds of integration taken, not ${integrations.filter((i) => !taken.includes(i)).map((i) => i.type).join(", ") || "one left out"}.`);

  // What names integrations, now they're there.
  const { integrationOrder, media } = config.settings;
  await admin.must("PUT", "/api/settings", { ...(integrationOrder ? { integrationOrder } : {}), ...(media ? { media } : {}) });
  for (const { id, ...app } of config.apps) if (app.integration) await admin.must("PUT", `/api/apps/${id}`, app);

  if (has("3.4")) {
    // The groups are there already: apps and boards are shown to them.
    await admin.must("POST", "/api/accounts", { id: "sam", name: "Sam", role: "member", groups: ["family", "kids"], password: PEOPLE.sam.password, mustChangePassword: false });
    await admin.must("POST", "/api/accounts", { id: "alex", name: "Alex Rivera", role: "admin", groups: ["family"], password: PEOPLE.alex.password, mustChangePassword: false });
    about.invite = (await admin.must("POST", "/api/accounts", { id: "jo", name: "Jo", role: "member", groups: [], invite: true })).invite.token;
    about.tokens = [];
    for (const [name, scope, expiresInDays] of [["Home Assistant", "read", null], ["Backup job", "actions", 365]]) about.tokens.push((await admin.must("POST", "/api/tokens", { name, scope, expiresInDays })).token);
    await person(base, { headers: { Authorization: `Bearer ${about.tokens[0]}` } }).must("GET", "/api/status");
  }
  about.icon = (await admin.must("POST", "/api/icons", upload("garage.png"))).url;
  about.wallpaper = (await admin.must("POST", "/api/wallpapers", upload("lake.png"))).url;
  if (has("3.9")) {
    const woff2 = fs.readFileSync(path.join(ROOT, "node_modules/@fontsource/space-mono/files/space-mono-vietnamese-700-normal.woff2"));
    const form = upload("house.woff2", "font/woff2", woff2);
    form.set("name", "House Sans");
    about.font = (await admin.must("POST", "/api/fonts", form)).font?.id;
  }

  // A code from an app, without which no integration's actions are turned on.
  about.totp = { id: "admin", secret: (await admin.must("POST", "/api/2fa/setup")).secret };
  about.totp.recovery = (await admin.must("POST", "/api/2fa/activate", { code: totpCode(about.totp.secret) })).recoveryCodes;
  await admin.must("PUT", "/api/integrations", taken);

  // A push check's job calls, a service posts, and an outage has its note.
  await person(base).must("GET", "/api/push/made-up-push-token-00000000000001");
  const hook = { eventType: "Download", series: { title: "Severance", tvdbId: 371980 }, episodes: [{ seasonNumber: 2, episodeNumber: 3, title: "Who Is Alive?" }], episodeFile: { quality: "WEBDL-1080p" }, isUpgrade: false };
  const outages = async (id) => (await admin.must("GET", `/api/status/history/${id}?tz=UTC`)).app.outages;
  const outage = (await outages(config.apps[0].id)).find((o) => o.recorded);
  await admin.must("PUT", `/api/status/history/${config.apps[0].id}/note`, { start: outage.startMs, note: "The power went, and the router with it" });

  if (has("3.6")) {
    const found = (await admin.must("GET", "/api/monitor/discovery")).found;
    console.log(`${found.length} services found on the servers.`);
    await admin.must("POST", "/api/monitor/discovery", { key: found[0].key, ignored: true });
  }
  const sam = has("3.4") ? await signIn(base, PEOPLE.sam) : null;
  if (has("3.6")) await sam.must("PATCH", "/api/account/notifications", { apps: [config.apps[1].id, "old-nas"], announcements: true });
  if (has("3.10")) for (const [id, text] of [["oat-milk", "Oat milk"], ["batteries", "Batteries, four"]]) await sam.must("PATCH", "/api/todo/shopping", { do: "add", id, text });
  if (has("3.10")) await sam.must("PATCH", "/api/todo/shopping", { do: "tick", id: "oat-milk", done: true });

  // What browsers keep: a visitor's, and a member's with the account's copy.
  about.browsers = await browsersOf({ base, release, admin, sam, wallpaper: about.wallpaper, apps: config.apps.map((a) => a.id), groups: config.groups.map((g) => g.id) });

  console.log(`Waiting for it to write${has("3.4") ? " the charts' readings, which takes five minutes" : " its history"}.`);
  if (has("3.4")) await until("monitor-history.json", 400_000, () => fs.existsSync(inDir("monitor-history.json")));
  // Checks of its own beside the ones it was given.
  await until("A check in its history", 200_000, () => {
    const db = new DatabaseSync(inDir("status-history.db"), { readOnly: true });
    try {
      return db.prepare("SELECT count(*) AS n FROM readings").get().n > 0;
    } finally {
      db.close();
    }
  });
  // An alert its channel hasn't taken, from 3.6 on, waits to be sent again.
  if (has("3.4")) await until("alert-state.json", 90_000, () => fs.existsSync(inDir("alert-state.json")) && (!has("3.6") || /Old NAS/.test(fs.readFileSync(inDir("alert-state.json"), "utf8"))));
  await person(base).must("POST", "/api/hooks/sonarr?token=made-up-sonarr-hook-token-000001", hook);
  if (has("3.4")) await until("webhook-digest.json", 20_000, () => fs.existsSync(inDir("webhook-digest.json")) && readJson(inDir("webhook-digest.json")).groups?.length !== 0);
  // The settings saved from its own admin, last: the file as it writes it.
  await admin.must("PUT", "/api/settings", { title: config.settings.title });

  about.cookies = { admin: admin.cookies, ...(sam ? { sam: sam.cookies } : {}) };
  about.outages = Object.fromEntries(await Promise.all(config.apps.filter((a) => a.monitor !== false).map(async (a) => [a.id, await outages(a.id)])));

  // Whether the release has all it was given: a shape given it by a wrong
  // name, or one it hadn't yet, isn't a fixture of it.
  const saved = YAML.load(fs.readFileSync(inDir("config.yaml"), "utf8"));
  const lost = [];
  const given = (want, got, at) => {
    // What's empty or off needn't be written.
    if (got === undefined) return void (want === "" || want === false || lost.push(at));
    if (Array.isArray(want)) return want.forEach((w, n) => given(w, typeof w === "object" && w?.id ? got.find?.((g) => g.id === w.id) : got[n], `${at}[${w?.id ?? n}]`));
    if (want && typeof want === "object") return Object.entries(want).forEach(([k, w]) => given(w, got?.[k], `${at}.${k}`));
    if (want !== got && !(typeof got === "string" && got.startsWith("enc:"))) lost.push(`${at}: ${JSON.stringify(want)} became ${JSON.stringify(got)}`);
  };
  given({ ...home, integrations: taken }, saved, "config");
  const complaints = app.logs().split("\n").filter((l) => /can't read|unknown|left out|skipp/i.test(l));
  if (lost.length || complaints.length) {
    console.error([`${image} didn't take all of it:`, ...lost, ...complaints].join("\n  "));
    process.exitCode = 1;
  }
} catch (e) {
  console.error(app.logs().split("\n").slice(-30).join("\n"));
  throw e;
} finally {
  app.stop();
  app.remove();
  services.close();
}
about.wroteAt = Date.now();

// --- Kept -----------------------------------------------------------------------

if (process.exitCode) {
  console.error(`Nothing kept. Its folder is ${dir}.`);
} else {
  const db = new DatabaseSync(inDir("status-history.db"));
  db.exec("PRAGMA wal_checkpoint(TRUNCATE); PRAGMA journal_mode = DELETE; VACUUM;");
  about.history = Object.fromEntries(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map(({ name }) => [name, db.prepare(`SELECT count(*) AS n FROM "${name}"`).get().n]));
  db.close();
  const data = path.join(out, `data-${release}`);
  fs.rmSync(data, { recursive: true, force: true });
  fs.mkdirSync(data, { recursive: true });
  fs.copyFileSync(inDir("config.yaml"), path.join(out, `config-${release}.yaml`));
  for (const name of fs.readdirSync(dir)) {
    // The history it was given, the icons it fetched, and pictures.
    if (/^(config\.yaml.*|status-history\.(json|db-.+)|icons|uploads)$/.test(name)) continue;
    fs.cpSync(inDir(name), path.join(data, name), { recursive: true });
  }
  fs.writeFileSync(path.join(data, "about.json"), `${JSON.stringify(about, null, 2)}\n`);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log(`Kept in ${path.relative(ROOT, data)}: ${fs.readdirSync(data).join(", ")}.`);
}
