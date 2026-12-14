// A full persona audit's instances, started and stopped in one command
// (#813), where each was started by hand and its PID kept for later.
//
//   node .claude/skills/persona-audit/instances.mjs start <runDir> [name…]
//       starts an instance per persona run, each with start.mjs in its own
//       folder under <runDir>, in the background, and waits until all are
//       ready. Names (RUNS, below: the persona cards') pick some; with none,
//       all seven. The manifest, <runDir>/instances.json, has each one's
//       process group from the moment it starts, and its address and
//       accounts once it's ready. Another start in the same <runDir> adds to
//       it, and refuses a name that's still running. If one exits or isn't
//       ready in 3 minutes, or the command is interrupted, it stops every
//       instance it started.
//   node .claude/skills/persona-audit/instances.mjs stop <runDir> [name…]
//       stops the instances in the manifest (or those named), each server
//       included, once it has checked each is still the one started: a
//       stale manifest's PID can be anyone's by now.
//
// Needs a production build (`npm run build`), as start.mjs does.
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const START = path.join(import.meta.dirname, "start.mjs");
const SELF = path.relative(process.cwd(), import.meta.filename);
const READY_WITHIN = 180_000;

// What a full run needs (SKILL.md, step 2): an instance per persona run,
// named for its card in personas/, since a persona changes what the next
// would find. The installer's phone run has a fresh one of its own, as the
// desktop run finishes the setup.
export const RUNS = {
  installer: "fresh",
  "installer-phone": "fresh",
  migrator: "fresh",
  "phone-member": "populated",
  keyboard: "populated",
  admin: "populated",
  "media-stack": "populated",
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Every process: its group, whether it has exited (a zombie nobody has
// reaped yet), when it started, and its command line. From ps, which Linux
// and macOS share; its start times are to the second, and a clock
// adjustment can move them by one.
function processes() {
  const columns = ["pid", "pgid", "stat", "lstart", "args"].flatMap((c) => ["-o", `${c}=`]);
  const out = execFileSync("ps", ["-A", "-ww", ...columns], {
    encoding: "utf8",
    env: { ...process.env, LC_ALL: "C", TZ: "UTC" },
  });
  const all = out.split("\n").flatMap((line) => {
    const m = /^\s*(\d+)\s+(\d+)\s+(\S+)\s+(\w+\s+\w+\s+\d+\s+[\d:]+\s+\d+)\s+(.*)$/.exec(line);
    if (!m) return [];
    return [{ pid: Number(m[1]), pgid: Number(m[2]), zombie: m[3].startsWith("Z"), started: Date.parse(`${m[4]} UTC`), args: m[5] }];
  });
  // Read wrong, every instance would look gone, and stop would drop it.
  if (!all.some((p) => p.pid === process.pid && Number.isFinite(p.started))) {
    throw new Error("Can't read ps's list of processes, so can't tell which instances are running");
  }
  return all;
}

const live = (procs, pgid) => procs.filter((p) => p.pgid === pgid && !p.zombie);

// Whether an instance's process group is still running, and still the
// instance's: one of its processes is one that start recorded (the same PID,
// started at the same time). A PID isn't reused while its group has a
// process, so once the instance's are all gone, its number can be anyone's.
function groupOf(m, procs) {
  const members = live(procs, m.pid);
  if (members.length === 0) return { state: "gone" };
  const recorded = (p) =>
    (m.processes ?? []).some((r) => r.pid === p.pid && Math.abs(Date.parse(r.started) - p.started) <= 2000);
  return { state: members.some(recorded) ? "running" : "another", members };
}

const manifestFile = (runDir) => path.join(runDir, "instances.json");

function readManifest(runDir) {
  try {
    return JSON.parse(fs.readFileSync(manifestFile(runDir), "utf8"));
  } catch (e) {
    if (e.code === "ENOENT") return null;
    throw new Error(`Can't read ${manifestFile(runDir)}: ${e.message}`);
  }
}

// Writes some instances' entries (null removes one) into the manifest as it
// is on disk now, keeping the others': another start may share the run.
// Whole or not at all; with nothing left, no manifest.
function saveEntries(runDir, entries) {
  if (Object.keys(entries).length === 0) return;
  const manifest = { ...readManifest(runDir), ...entries };
  for (const [name, m] of Object.entries(manifest)) if (m === null) delete manifest[name];
  const file = manifestFile(runDir);
  if (Object.keys(manifest).length === 0) {
    fs.rmSync(file, { force: true });
    return;
  }
  const temp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temp, `${JSON.stringify(manifest, null, 2)}\n`);
  fs.renameSync(temp, file);
}

// An instance's instance.json once start.mjs has written it whole; null
// before then.
function readInstance(dir) {
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, "instance.json"), "utf8"));
  } catch (e) {
    if (e.code === "ENOENT" || e instanceof SyntaxError) return null;
    throw e;
  }
}

const tail = (file, lines = 15) => {
  try {
    return fs.readFileSync(file, "utf8").trimEnd().split("\n").slice(-lines).join("\n");
  } catch {
    return "";
  }
};

// Stops instances' process groups (start.mjs and the server it runs):
// SIGTERM, then SIGKILL for any still there after 10 s. Each is first
// checked to be the instance's still (groupOf), unless `ours`: this command
// started them. Says what happened to each, and returns the names that are
// gone, or whose number another program has now.
async function stopGroups(manifest, names, { ours = false } = {}) {
  let procs = processes();
  const gone = [];
  const running = new Set();
  for (const name of names) {
    const m = manifest[name];
    const group = ours ? { state: live(procs, m.pid).length > 0 ? "running" : "gone" } : groupOf(m, procs);
    if (group.state === "running") {
      running.add(name);
      continue;
    }
    gone.push(name);
    if (group.state === "gone") console.log(`${name} wasn't running`);
    else console.log(`${name} wasn't running: pid ${m.pid} is now another program's (${group.members[0].args.slice(0, 60)}), left alone`);
  }
  const signal = (sig) => {
    for (const name of running) {
      try {
        process.kill(-manifest[name].pid, sig);
      } catch (e) {
        if (e.code === "ESRCH") continue; // gone since
        console.log(`${name} (pid ${manifest[name].pid}) couldn't be stopped: ${sig} was refused (${e.code ?? e.message})`);
        running.delete(name);
      }
    }
  };
  // Once checked, a group is the instance's until it's empty: its number
  // isn't reused before then.
  const settle = async (ms, how) => {
    const t0 = Date.now();
    while (running.size > 0 && Date.now() - t0 < ms) {
      await sleep(200);
      procs = processes();
      for (const name of running) {
        if (live(procs, manifest[name].pid).length > 0) continue;
        console.log(`stopped ${name} (pid ${manifest[name].pid})${how}`);
        running.delete(name);
        gone.push(name);
      }
    }
  };
  signal("SIGTERM");
  await settle(10_000, "");
  if (running.size > 0) {
    signal("SIGKILL");
    await settle(5_000, " with SIGKILL, after 10 s");
  }
  for (const name of running) console.log(`${name} (pid ${manifest[name].pid}) is still running after SIGKILL`);
  return gone;
}

async function start(runDir, names) {
  const chosen = [...new Set(names.length > 0 ? names : Object.keys(RUNS))];
  const unknown = chosen.filter((n) => !(n in RUNS));
  if (unknown.length > 0) throw new Error(`No persona run named ${unknown.join(", ")}. The runs: ${Object.keys(RUNS).join(", ")}`);
  fs.mkdirSync(runDir, { recursive: true });
  // One still running is refused, not started again: its new start.mjs
  // would delete the data from under the running server.
  const before = readManifest(runDir) ?? {};
  let procs = processes();
  const running = chosen.filter((n) => before[n] && groupOf(before[n], procs).state === "running");
  if (running.length > 0) {
    const which = running.map((n) => `${n} (pid ${before[n].pid})`).join(", ");
    throw new Error(`Still running in ${runDir}: ${which}. Stop it first: node ${SELF} stop ${runDir} ${running.join(" ")}`);
  }

  let failure = null;
  const fail = (message, log) => (failure ??= { message, log });
  const onSignal = (sig) => fail(`Interrupted (${sig})`);
  const SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP"];
  for (const sig of SIGNALS) process.on(sig, onSignal);
  const ours = {};
  const ready = new Set();
  // Each process in an instance's group as soon as it's seen (start.mjs,
  // then its server), so stop can tell it's still the instance's.
  const record = () => {
    procs = processes();
    let changed = false;
    for (const m of Object.values(ours)) {
      for (const p of live(procs, m.pid)) {
        if (m.processes.some((r) => r.pid === p.pid)) continue;
        m.processes.push({ pid: p.pid, started: new Date(p.started).toISOString() });
        changed = true;
      }
    }
    return changed;
  };
  try {
    try {
      for (const name of chosen) {
        const dir = path.join(runDir, name);
        fs.rmSync(path.join(dir, "instance.json"), { force: true });
        const log = path.join(runDir, `${name}.log`);
        const out = fs.openSync(log, "w");
        // Detached, in a group of its own, so it outlives this command and a
        // stop reaches its server too.
        const child = spawn(process.execPath, [START, RUNS[name], dir], { detached: true, stdio: ["ignore", out, out] });
        fs.closeSync(out);
        child.on("error", (e) => fail(`${name} didn't start: ${e.message}`, log));
        child.on("exit", (code, sig) =>
          fail(`${name} exited (${sig ?? `code ${code}`})${ready.has(name) ? "" : " before it was ready"}`, log),
        );
        ours[name] = { state: RUNS[name], dir, log, pid: child.pid, processes: [] };
      }
      record();
      saveEntries(runDir, ours);
      const t0 = Date.now();
      for (;;) {
        let changed = record();
        for (const name of chosen) {
          const instance = !ready.has(name) && readInstance(ours[name].dir);
          if (!instance) continue;
          Object.assign(ours[name], { base: instance.base, accounts: instance.accounts });
          ready.add(name);
          changed = true;
          console.log(`${name.padEnd(16)} ${ours[name].state.padEnd(10)} ${instance.base}  (pid ${ours[name].pid})`);
        }
        if (changed) saveEntries(runDir, ours);
        if (failure || ready.size === chosen.length) break;
        if (Date.now() - t0 > READY_WITHIN) {
          const late = chosen.filter((n) => !ready.has(n));
          fail(`Not ready in 3 minutes: ${late.join(", ")}`, ours[late[0]].log);
          break;
        }
        await sleep(500);
      }
    } catch (e) {
      fail(e instanceof Error ? e.message : String(e));
    }
    if (!failure) {
      console.log(`manifest: ${manifestFile(runDir)}`);
      console.log(`stop with: node ${SELF} stop ${runDir}`);
      return 0;
    }
    const end = failure.log && tail(failure.log);
    console.error(end ? `${failure.message}. The end of ${failure.log}:\n${end}\n` : `${failure.message}.`);
    const started = Object.keys(ours);
    console.error(`Stopping the ${started.length} this command started:`);
    const gone = await stopGroups(ours, started, { ours: true });
    // Any still running stay in the manifest, for stop to try again.
    saveEntries(runDir, Object.fromEntries(gone.map((n) => [n, null])));
    return 1;
  } finally {
    for (const sig of SIGNALS) process.off(sig, onSignal);
  }
}

async function stop(runDir, names) {
  const manifest = readManifest(runDir);
  if (!manifest) throw new Error(`No manifest at ${manifestFile(runDir)}: nothing started there`);
  const chosen = names.length > 0 ? [...new Set(names)] : Object.keys(manifest);
  const unknown = chosen.filter((n) => !(n in manifest));
  if (unknown.length > 0) throw new Error(`Not in ${manifestFile(runDir)}: ${unknown.join(", ")}. It has ${Object.keys(manifest).join(", ")}`);
  const gone = await stopGroups(manifest, chosen);
  saveEntries(runDir, Object.fromEntries(gone.map((n) => [n, null])));
  const left = chosen.filter((n) => !gone.includes(n));
  if (left.length === 0) return 0;
  console.error(`Not stopped: ${left.join(", ")}. The manifest keeps them.`);
  return 1;
}

async function main([command, runDir, ...names]) {
  if (!runDir || (command !== "start" && command !== "stop")) {
    console.error("Usage: instances.mjs start <runDir> [name…] | stop <runDir> [name…]");
    console.error(`Names: ${Object.keys(RUNS).join(", ")}`);
    return 2;
  }
  try {
    return command === "start" ? await start(path.resolve(runDir), names) : await stop(path.resolve(runDir), names);
  } catch (e) {
    console.error(e instanceof Error ? e.message : e);
    return 1;
  }
}

if (import.meta.filename === process.argv[1]) process.exit(await main(process.argv.slice(2)));
