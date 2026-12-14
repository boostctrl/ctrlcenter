// Start a CtrlCenter instance for a persona audit (#692) and keep it running
// until killed. Run it as a background task:
//
//   node .claude/skills/persona-audit/start.mjs <fresh|populated> [outDir]
//
// fresh      A new install: no config yet, only ADMIN_PASSWORD. The setup
//            wizard is waiting.
// populated  A home lab in use (populated.mjs): the README screenshots'
//            configuration, every kind of widget, every integration connected
//            to the sample services (scripts/fake-services.mjs), and a member
//            account.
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
import { populatedConfig } from "./populated.mjs";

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
// Assemble the standalone output as the Dockerfile ships it, once per build.
// An audit starts several instances at once from the same build: one copies
// while the rest wait, then find it done (a copy each raced, and deleted
// files from under each other).
const buildId = fs.readFileSync(path.join(ROOT, ".next", "BUILD_ID"), "utf8").trim();
// The marker and lock sit beside the standalone output, not in it: smoke
// refuses a build that holds anything but the server (#404).
const assembled = path.join(ROOT, ".next", ".persona-assembled");
const lock = path.join(ROOT, ".next", ".persona-assembling");
const isAssembled = () => fs.existsSync(assembled) && fs.readFileSync(assembled, "utf8") === buildId;
const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const lockAge = () => {
  try {
    return Date.now() - fs.statSync(lock).mtimeMs;
  } catch {
    return 0;
  }
};
while (!isAssembled()) {
  try {
    fs.mkdirSync(lock);
  } catch {
    // Another start is copying; a lock a minute old was left by a crash.
    if (lockAge() > 60_000) fs.rmSync(lock, { recursive: true, force: true });
    sleep(200);
    continue;
  }
  try {
    if (!isAssembled()) {
      for (const [from, to] of [
        [path.join(ROOT, ".next", "static"), path.join(STANDALONE, ".next", "static")],
        [path.join(ROOT, "public"), path.join(STANDALONE, "public")],
      ]) {
        fs.rmSync(to, { recursive: true, force: true });
        fs.cpSync(from, to, { recursive: true });
      }
      fs.writeFileSync(assembled, buildId);
    }
  } finally {
    fs.rmSync(lock, { recursive: true, force: true });
  }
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
  fs.writeFileSync(configPath, YAML.dump(populatedConfig(fake.base)));
}
// The weather in the instance's own zone, as Open-Meteo gives a place's
// (#959): the populated site's, or Chicago, where a fresh install's people
// are taken to be (timeZoneOf).
const weather = await startWeatherStub(timeZoneOf());

const port = await freePort();
const base = `http://127.0.0.1:${port}`;
const serverLog = fs.openSync(path.join(outDir, "server.log"), "w");
const server = spawn(process.execPath, [path.join(STANDALONE, "server.js")], {
  env: {
    ...process.env,
    NODE_ENV: "production",
    PORT: String(port),
    HOSTNAME: "127.0.0.1",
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
