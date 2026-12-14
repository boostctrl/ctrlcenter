// A full persona audit's instances, started and stopped in one command
// (#813), where each was started by hand and its PID kept for later.
//
//   node .claude/skills/persona-audit/instances.mjs start <runDir> [name…]
//       starts one instance per persona run, each with start.mjs in its own
//       folder under <runDir>, in the background; waits until each has
//       written its instance.json; writes <runDir>/instances.json, the
//       manifest (each one's address, accounts and PID), and prints it.
//       Names pick some of them (e.g. `admin media`); with none, all seven.
//   node .claude/skills/persona-audit/instances.mjs stop <runDir>
//       stops every instance the manifest names.
//
// Needs a production build (`npm run build`), as start.mjs does.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const START = path.join(import.meta.dirname, "start.mjs");

// What a full run needs (SKILL.md, step 2): an instance per persona run,
// since a persona changes what the next would find. The installer's phone
// run has a fresh one of its own, as the desktop run finishes the setup.
export const RUNS = {
  "installer-desktop": "fresh",
  "installer-phone": "fresh",
  migrator: "fresh",
  member: "populated",
  keyboard: "populated",
  admin: "populated",
  media: "populated",
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function start(runDir, names) {
  const chosen = names.length > 0 ? names : Object.keys(RUNS);
  const unknown = chosen.filter((n) => !(n in RUNS));
  if (unknown.length > 0) throw new Error(`No persona run named ${unknown.join(", ")}: ${Object.keys(RUNS).join(", ")}`);
  fs.mkdirSync(runDir, { recursive: true });
  const started = chosen.map((name) => {
    const dir = path.join(runDir, name);
    fs.rmSync(path.join(dir, "instance.json"), { force: true });
    const log = fs.openSync(path.join(runDir, `${name}.log`), "w");
    // Detached, in a group of its own, so it outlives this command and a
    // stop reaches its server too.
    const child = spawn(process.execPath, [START, RUNS[name], dir], { detached: true, stdio: ["ignore", log, log] });
    child.unref();
    return { name, state: RUNS[name], dir, pid: child.pid };
  });
  const manifest = {};
  for (const s of started) {
    const file = path.join(s.dir, "instance.json");
    const t0 = Date.now();
    while (!fs.existsSync(file)) {
      if (Date.now() - t0 > 180_000) throw new Error(`${s.name} didn't start in 3 minutes: see ${path.join(runDir, `${s.name}.log`)}`);
      await sleep(500);
    }
    const instance = JSON.parse(fs.readFileSync(file, "utf8"));
    manifest[s.name] = { state: s.state, pid: s.pid, dir: s.dir, base: instance.base, accounts: instance.accounts };
  }
  fs.writeFileSync(path.join(runDir, "instances.json"), JSON.stringify(manifest, null, 2));
  for (const [name, m] of Object.entries(manifest)) console.log(`${name.padEnd(18)} ${m.state.padEnd(10)} ${m.base}  (pid ${m.pid})`);
  console.log(`manifest: ${path.join(runDir, "instances.json")}`);
}

function stop(runDir) {
  const file = path.join(runDir, "instances.json");
  if (!fs.existsSync(file)) throw new Error(`No manifest at ${file}: nothing started there`);
  const manifest = JSON.parse(fs.readFileSync(file, "utf8"));
  for (const [name, m] of Object.entries(manifest)) {
    try {
      // The whole group: start.mjs and the server it runs.
      process.kill(-m.pid, "SIGTERM");
      console.log(`stopped ${name} (pid ${m.pid})`);
    } catch {
      console.log(`${name} (pid ${m.pid}) wasn't running`);
    }
  }
  fs.rmSync(file);
}

async function main([command, runDir, ...names]) {
  if (!runDir || (command !== "start" && command !== "stop")) {
    console.error("Usage: instances.mjs start <runDir> [name…] | stop <runDir>");
    return 2;
  }
  try {
    if (command === "start") await start(path.resolve(runDir), names);
    else stop(path.resolve(runDir));
    return 0;
  } catch (e) {
    console.error(e instanceof Error ? e.message : e);
    return 1;
  }
}

if (import.meta.filename === process.argv[1]) process.exit(await main(process.argv.slice(2)));
