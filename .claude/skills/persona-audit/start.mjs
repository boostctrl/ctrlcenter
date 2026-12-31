// Start a CtrlCenter instance for a persona audit (#692) and keep it running
// until killed. Run it as a background task:
//
//   node .claude/skills/persona-audit/start.mjs <fresh|populated> [outDir]
//
// fresh      A new install: no config yet, only ADMIN_PASSWORD. The setup
//            wizard is waiting.
// populated  A home lab in use (populated.mjs): the README screenshots'
//            configuration, every kind of widget, every integration connected
//            to the sample services (scripts/fake-services.mjs) with a day
//            of readings (sample-history.mjs), and a member account.
//
// Needs a production build (`npm run build`). Third-party weather comes from
// a local stub, so nothing leaves the machine but icon lookups. Once healthy
// it writes <outDir>/instance.json (base URL, accounts, fixture paths) and
// prints the same.
import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import * as YAML from "js-yaml";
import { request } from "playwright-core";
import { startFakeServices, fakeSources } from "../../../scripts/fake-services.mjs";
import { startWeatherStub } from "../../../scripts/third-party-stubs.mjs";
import { POPULATED_LISTS, populatedConfig, populatedCopies } from "./populated.mjs";
import { sampleHistory } from "./sample-history.mjs";

const ROOT = path.resolve(import.meta.dirname, "..", "..", "..");
const STANDALONE = path.join(ROOT, ".next", "standalone");
const STATES = ["fresh", "populated"];
const state = process.argv[2];
if (!STATES.includes(state)) {
  console.error(`Usage: start.mjs <${STATES.join("|")}> [outDir]`);
  process.exit(2);
}
const outDir = path.resolve(process.argv[3] ?? fs.mkdtempSync(path.join(os.tmpdir(), `persona-${state}-`)));
fs.mkdirSync(outDir, { recursive: true });

if (!fs.existsSync(path.join(STANDALONE, "server.js"))) {
  console.error("No standalone build: run `npm run build` first.");
  process.exit(2);
}
// The build as the Dockerfile ships it, in a copy of this instance's own: a
// build made while it runs replaced the files it served, and every script and
// stylesheet answered 500 (#1155). Taken away again when it stops.
const app = path.join(outDir, "app");
fs.rmSync(app, { recursive: true, force: true });
for (const [from, to] of [
  [STANDALONE, app],
  [path.join(ROOT, ".next", "static"), path.join(app, ".next", "static")],
  [path.join(ROOT, "public"), path.join(app, "public")],
]) {
  fs.cpSync(from, to, { recursive: true, verbatimSymlinks: true });
}

const ADMIN = { username: "admin", password: "persona-admin-password" };
const MEMBER = { id: "sam", name: "Sam", password: "persona-member-password" };
const freePort = () =>
  new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });

const dataDir = path.join(outDir, "data");
fs.rmSync(dataDir, { recursive: true, force: true });
fs.mkdirSync(dataDir, { recursive: true });
const configPath = path.join(dataDir, "config.yaml");

// The site's time zone: a fresh install's people are in Chicago, like the
// populated site's.
const timeZoneOf = () =>
  state === "populated" ? YAML.load(fs.readFileSync(configPath, "utf8")).settings?.timezone ?? "UTC" : "America/Chicago";

let fake = null;
if (state === "populated") {
  fake = await startFakeServices(0);
  const config = populatedConfig(fake.base);
  fs.writeFileSync(configPath, YAML.dump(config));
  fs.writeFileSync(path.join(dataDir, "monitor-history.json"), JSON.stringify(sampleHistory(config.integrations)));
  // This version has run on it already: nothing about it is new here.
  const { version } = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
  fs.writeFileSync(path.join(dataDir, "last-version.json"), JSON.stringify({ version, started: new Date().toISOString() }));
  // What's on its to-do list, which is kept beside the config.
  fs.mkdirSync(path.join(dataDir, "todo"));
  for (const [card, items] of Object.entries(POPULATED_LISTS)) fs.writeFileSync(path.join(dataDir, "todo", `${card}.json`), JSON.stringify({ version: 1, at: 1, items }));
}
// The weather in the instance's own zone, as Open-Meteo gives a place's
// (#959): the populated site's, or Chicago, where a fresh install's people
// are taken to be (timeZoneOf).
const weather = await startWeatherStub(timeZoneOf());

const port = await freePort();
const base = `http://127.0.0.1:${port}`;
const serverLog = fs.openSync(path.join(outDir, "server.log"), "w");
const server = spawn(process.execPath, [path.join(app, "server.js")], {
  cwd: app,
  env: {
    ...process.env,
    NODE_ENV: "production",
    PORT: String(port),
    HOSTNAME: "127.0.0.1",
    // As the image has it (Dockerfile): with Node's own four, every sample app
    // could time out at the first check and read as down.
    UV_THREADPOOL_SIZE: "16",
    CONFIG_PATH: configPath,
    ADMIN_PASSWORD: ADMIN.password,
    TRUSTED_PROXY_HOPS: "0",
    CTRLCENTER_WEATHER_API: weather.base,
  },
  stdio: ["ignore", serverLog, serverLog],
});

const stop = async (code = 0) => {
  server.kill();
  await weather.close();
  await fake?.close();
  fs.rmSync(app, { recursive: true, force: true });
  process.exit(code);
};
process.on("SIGINT", () => stop());
process.on("SIGTERM", () => stop());
server.on("exit", (code) => {
  console.error(`The server exited (${code}); see ${path.join(outDir, "server.log")}.`);
  stop(1);
});

let up = false;
for (let i = 0; i < 150 && !up; i++) {
  try {
    up = (await fetch(`${base}/api/health`)).ok;
  } catch {
    await new Promise((r) => setTimeout(r, 200));
  }
}
if (!up) {
  console.error("The server didn't become healthy.");
  await stop(1);
}

const accounts = { admin: ADMIN };
if (state === "populated") {
  const api = await request.newContext({ baseURL: base, extraHTTPHeaders: { Origin: base } });
  const login = await api.post("/api/login", { data: { username: ADMIN.username, password: ADMIN.password } });
  if (!login.ok()) {
    console.error(`Signing in as admin failed: HTTP ${login.status()}`);
    await stop(1);
  }
  const made = await api.post("/api/accounts", { data: { ...MEMBER, mustChangePassword: false } });
  if (!made.ok()) {
    console.error(`Adding the member failed: HTTP ${made.status()} ${await made.text()}`);
    await stop(1);
  }
  await api.dispose();
  // The earlier versions, from the file as that saved it: with its keys
  // encrypted, as they are in anyone's.
  fs.mkdirSync(path.join(dataDir, "config-copies"), { mode: 0o700 });
  for (const [name, text] of Object.entries(populatedCopies(YAML.load(fs.readFileSync(configPath, "utf8"))))) fs.writeFileSync(path.join(dataDir, "config-copies", name), text, { mode: 0o600 });
  accounts.member = { username: MEMBER.id, password: MEMBER.password };
}

const fixtures = path.join(import.meta.dirname, "fixtures");
// The site's time zone, for the persona's browser clock (browse.mjs).
const instance = {
  state,
  base,
  timeZone: timeZoneOf(),
  accounts,
  fixtures: {
    homepageServices: path.join(fixtures, "homepage-services.yaml"),
    uptimeKumaBackup: path.join(fixtures, "uptime-kuma-backup.json"),
  },
  // Addresses for a calendar or a feed widget: an ordinary one, an empty one,
  // an overfull one, a broken one and a slow one.
  ...(fake ? { sources: fakeSources(fake.base) } : {}),
  configPath,
  serverLog: path.join(outDir, "server.log"),
};
// Whole or not at all: instances.mjs reads it the moment it's there.
const instanceFile = path.join(outDir, "instance.json");
fs.writeFileSync(`${instanceFile}.tmp`, JSON.stringify(instance, null, 2));
fs.renameSync(`${instanceFile}.tmp`, instanceFile);
console.log(JSON.stringify(instance, null, 2));
console.log(`Ready. Stop with: kill ${process.pid}`);
