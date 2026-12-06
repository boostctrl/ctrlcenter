// Start a CtrlCenter instance for a persona audit (#692) and keep it running
// until killed. Run it as a background task:
//
//   node .claude/skills/persona-audit/start.mjs <fresh|populated> [outDir]
//
// fresh      A new install: no config yet, only ADMIN_PASSWORD. The setup
//            wizard is waiting.
// populated  A home lab in use: the README screenshots' configuration
//            (scripts/screenshots.yaml), every integration connected to the
//            sample services (scripts/fake-services.mjs), and a member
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
import { startFakeServices, fakeIntegrations } from "../../../scripts/fake-services.mjs";
import { startWeatherStub } from "../../../scripts/third-party-stubs.mjs";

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
const assembled = path.join(STANDALONE, ".persona-assembled");
const lock = path.join(STANDALONE, ".persona-assembling");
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

const dataDir = path.join(outDir, "data");
fs.rmSync(dataDir, { recursive: true, force: true });
fs.mkdirSync(dataDir, { recursive: true });
const configPath = path.join(dataDir, "config.yaml");

const weather = await startWeatherStub();
let fake = null;
if (state === "populated") {
  fake = await startFakeServices(0);
  const config = YAML.load(fs.readFileSync(path.join(ROOT, "scripts", "screenshots.yaml"), "utf8"));
  const countdown = config.widgets.find((w) => w.id === "countdown");
  if (countdown)
    countdown.items = [
      { label: "Domain renewal", date: day(7) },
      { label: "Server maintenance", date: day(14) },
    ];
  // Two of a kind, as a heavy *arr user runs them: a 4K Sonarr beside the HD
  // one, answered by the same sample service.
  const integrations = fakeIntegrations(fake.base);
  const sonarr = integrations.find((i) => i.type === "sonarr");
  config.integrations = [...integrations, { ...sonarr, id: "sonarr-4k", name: "Sonarr 4K" }];
  // Something that is always down, wherever this runs: the sample apps
  // point at public sites, which are up from a networked machine.
  config.apps.push({
    id: "old-nas",
    name: "Old NAS",
    subtitle: "Backups",
    url: "http://127.0.0.1:9",
    icon: "synology",
    group: "infrastructure",
  });
  fs.writeFileSync(configPath, YAML.dump(config));
}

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
// The site's time zone, for the persona's browser clock (browse.mjs): a
// fresh install's people are in Chicago, like the populated site.
const instance = {
  state,
  base,
  timeZone: state === "populated" ? YAML.load(fs.readFileSync(configPath, "utf8")).settings?.timezone ?? "UTC" : "America/Chicago",
  accounts,
  fixtures: {
    homepageServices: path.join(fixtures, "homepage-services.yaml"),
    uptimeKumaBackup: path.join(fixtures, "uptime-kuma-backup.json"),
  },
  configPath,
  serverLog: path.join(outDir, "server.log"),
};
fs.writeFileSync(path.join(outDir, "instance.json"), JSON.stringify(instance, null, 2));
console.log(JSON.stringify(instance, null, 2));
console.log(`Ready. Stop with: kill ${process.pid}`);
