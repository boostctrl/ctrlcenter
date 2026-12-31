#!/usr/bin/env node
// An upgrade, as someone's home goes through it (#1462):
//
//   node scripts/upgrade-check.mjs --to <image> [--from <image>] [--back]
//
// starts the last release's image on a home that release wrote
// (lib/__fixtures__), signs in, and notes what it has; stops it, starts the
// new image on the same folder, and says what differs: whether it answers,
// the sign-ins and API tokens from before still work, everything in the
// config is there and read, no history is gone, nobody's own choices have
// changed, and the config from before is kept when a step rewrote it.
//
// With --back it goes the other way (#1467): the last release on a home the new
// one wrote. What it drops is wrong only when the site's Going back notes don't
// tell people of it (going-back.mjs).
//
// The image workflow runs it on each image before anything is tagged
// (.github/workflows/image.yml), with nothing installed: it asks for Docker
// and Node. It exits 1 when the new image lost something, naming it, and 2
// when it couldn't tell: the last release's image didn't download, start or
// answer, which is no fault of the new one's.
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";
import { goingBack, told } from "./going-back.mjs";
import { IMAGE, PEOPLE, docker, pastChecks, person, signIn, start, totpCode } from "./running-release.mjs";

const FIXTURES = path.resolve(import.meta.dirname, "../lib/__fixtures__");

// --- What differs ----------------------------------------------------------------

const isRecord = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
const isEmpty = (v) => v === undefined || v === null || v === "" || (typeof v === "object" && Object.keys(v).length === 0);
const short = (v) => {
  const s = JSON.stringify(v) ?? "nothing";
  return s.length > 120 ? `${s.slice(0, 117)}...` : s;
};

// What `was` held that `now` hasn't (lost), and what holds something else
// (changed), each by its path. A list's rows are matched by id, and a board's
// by their card, where they have one. A new version may read a setting nobody chose as a new default,
// so a change is only told; what's gone, or empty now, is a loss.
export function compare(was, now, at = "") {
  if (isEmpty(was)) return { lost: [], changed: [] };
  if (isEmpty(now)) return { lost: [`${at}: it was ${short(was)}`], changed: [] };
  const each = Array.isArray(was)
    ? was.map((w, n) => {
        const id = w?.id ?? w?.widget;
        return id === undefined ? [`[${n}]`, w, now[n]] : [`[${id}]`, w, Array.isArray(now) ? now.find((r) => (r?.id ?? r?.widget) === id) : undefined];
      })
    : isRecord(was)
      ? Object.entries(was).map(([k, w]) => [at ? `.${k}` : k, w, now[k]])
      : null;
  if (!each) return { lost: [], changed: Object.is(was, now) ? [] : [`${at}: it was ${short(was)}, and is ${short(now)}`] };
  const all = each.map(([k, w, n]) => compare(w, n, at + k));
  return { lost: all.flatMap((r) => r.lost), changed: all.flatMap((r) => r.changed) };
}

// The rows a table had that it hasn't now, by table. A service that's back
// up leaves down_since: that one is no history.
export function fewerRows(was, now) {
  return Object.entries(was).flatMap(([table, n]) => (table !== "down_since" && (now[table] ?? 0) < n ? [`${table}: ${n} rows before, ${now[table] ?? 0} now`] : []));
}

// The release whose home to start `version` on: its own, or the last before
// it. A candidate's may have been made since it went out, so not that.
export function homeFor(version, releases) {
  const [, minor, candidate] = /^v?(\d+\.\d+)[^-]*(-.+)?$/.exec(version) ?? [];
  const order = (a, b) => a.localeCompare(b, "en", { numeric: true });
  const all = [...releases].sort(order);
  return (minor && all.filter((r) => (candidate ? order(r, minor) < 0 : order(r, minor) <= 0)).at(-1)) || all.at(-1);
}

// What a release takes out of a config or moves in it on purpose, by its path:
// added here with the step that does it (lib/config-migrate.ts).
const MEANT = [
  // This check signs in.
  /^auth\.users\[\w+\]\.lastSignInAt:/,
  // 3.5: search is in the site bar, and no card.
  /^(widgets|boards\[\w+\]\.layout\.sections)\[search\]:/,
  // 3.7: each integration has its own webhook.
  /^settings\.webhooks\.(sonarr|radarr|seerr)\./,
  // 3.8: Readarr's project has ended.
  /^integrations\[readarr\]:/,
];
const notMeant = (lines) => lines.filter((l) => !MEANT.some((m) => m.test(l)));

// --- A home, before and after ----------------------------------------------------

// The files under a folder, by their path in it, as what each holds.
function files(dir, sub) {
  const all = fs.existsSync(path.join(dir, sub)) ? fs.readdirSync(path.join(dir, sub), { recursive: true, withFileTypes: true }) : [];
  return Object.fromEntries(all.filter((f) => f.isFile()).map((f) => [path.relative(dir, path.join(f.parentPath, f.name)), crypto.createHash("sha256").update(fs.readFileSync(path.join(f.parentPath, f.name))).digest("hex")]));
}

// The rows of each table of the status history, read by the image's own Node.
const ROWS = `const { DatabaseSync } = require("node:sqlite");
const db = new DatabaseSync("/config/status-history.db", { readOnly: true, timeout: 5000 });
const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all();
console.log(JSON.stringify(Object.fromEntries(tables.map(({ name }) => [name, db.prepare('SELECT count(*) AS n FROM "' + name + '"').get().n]))));`;
const rows = (app) => JSON.parse(docker("exec", app.name, "node", "--no-warnings", "-e", ROWS));

// What a home has, as its admin sees it: everything in its backup, with the
// accounts, notes on outages and each person's choices; what it couldn't
// read; and each app's outages that are over.
async function holds(app, admin) {
  const config = await admin.must("GET", "/api/config?secrets=1");
  const overview = await admin.must("GET", "/api/overview");
  const unread = overview.attention.find((a) => a.id === "config:unread")?.detail ?? "";
  const outages = {};
  for (const { id } of config.apps) outages[id] = (await admin.ask("GET", `/api/status/history/${id}?tz=UTC`)).json?.app?.outages?.filter((o) => o.recorded && o.endMs).map((o) => ({ id: o.startMs, endMs: o.endMs, note: o.note })) ?? [];
  return { config, unread, outages, rows: rows(app) };
}

function counts({ config, rows }) {
  const n = (list) => list?.length ?? 0;
  return `${n(config.apps)} apps, ${n(config.boards)} boards, ${n(config.widgets)} cards, ${n(config.integrations)} integrations, ${n(config.auth?.users)} people, ${rows.buckets ?? 0} hours of checks`;
}

// --- Run -------------------------------------------------------------------------

class CantTell extends Error {}

function versionOf(image) {
  return docker("inspect", "-f", '{{index .Config.Labels "org.opencontainers.image.version"}}', image);
}

function pull(image) {
  for (let left = 3; ; left--) {
    try {
      docker("image", "inspect", "-f", "{{.Id}}", image);
      return;
    } catch {
      // Not here yet.
    }
    try {
      docker("pull", "--quiet", image);
    } catch (e) {
      if (left <= 1) throw e;
    }
  }
}

// Start `image` on a home its own release wrote, sign in, note what it has,
// and stop it: the folder is as someone leaves it who's about to change.
async function leave(image, dir) {
  const inDir = (...p) => path.join(dir, ...p);
  try {
    pull(image);
    const release = homeFor(versionOf(image), fs.readdirSync(FIXTURES).flatMap((f) => /^data-(\d+\.\d+)$/.exec(f)?.[1] ?? []));
    fs.cpSync(path.join(FIXTURES, `data-${release}`), dir, { recursive: true });
    fs.copyFileSync(path.join(FIXTURES, `config-${release}.yaml`), inDir("config.yaml"));
    const { totp, outages } = JSON.parse(fs.readFileSync(inDir("about.json"), "utf8"));
    // Its history, from days before today: a fixture's would be too old one
    // day, and be let go of.
    fs.rmSync(inDir("about.json"));
    fs.rmSync(inDir("status-history.db"));
    fs.writeFileSync(inDir("status-history.json"), JSON.stringify(pastChecks(Object.keys(outages).slice(0, 3), 3)));

    const app = await start(image, dir, { name: "ctrlcenter-upgrade-check" });
    try {
      const at = Date.now();
      const admin = await signIn(app.base, PEOPLE.admin, totpCode(totp.secret, at));
      const sam = await signIn(app.base, PEOPLE.sam);
      const { token } = await admin.must("POST", "/api/tokens", { name: "Upgrade", scope: "read", expiresInDays: null });
      const had = await holds(app, admin);
      console.log(`Before: ${image}, on a home of ${release}'s: ${counts(had)}.`);
      app.stop();
      return {
        had,
        token,
        cookies: { admin: admin.cookies, sam: sam.cookies },
        config: fs.readFileSync(inDir("config.yaml")),
        prefs: files(dir, "prefs"),
        // The code after the one that was used: each works once.
        nextCode: () => totpCode(totp.secret, Math.max(at + 30_000, Date.now())),
      };
    } finally {
      app.remove();
    }
  } catch (e) {
    throw new CantTell(`${image} as it was before: ${e.message}`);
  }
}

// Start `image` on what's in `dir`, for as long as `run` takes.
async function open(image, dir, run) {
  const at = Date.now();
  const app = await start(image, dir, { name: "ctrlcenter-upgrade-check" });
  console.log(`✓ ${image} started on it and answered, in ${Math.round((Date.now() - at) / 1000)} seconds`);
  try {
    const wrong = await run(app);
    // None of the home's services are there, which it says of each.
    if (wrong.length) console.log(`\nWhat ${image} said:\n${app.logs().split("\n").filter((l) => !l.includes("service fetch error")).slice(-40).join("\n")}`);
    return wrong;
  } finally {
    app.remove();
  }
}

const list = (lines) => {
  for (const l of lines.slice(0, 20)) console.log(`      ${l}`);
  if (lines.length > 20) console.log(`      and ${lines.length - 20} more`);
};

async function upgrade(from, to, dir) {
  const { had, token, cookies, config, prefs, nextCode } = await leave(from, dir);
  const inDir = (...p) => path.join(dir, ...p);
  const wrong = [];
  const check = (what, differs) => {
    console.log(`${differs.length ? "✋ Not so:" : "✓"} ${what}`);
    list(differs);
    wrong.push(...differs);
  };
  return open(to, dir, async (app) => {
    const works = [];
    for (const who of ["admin", "sam"]) {
      const as = person(app.base, { cookies: cookies[who] });
      for (const page of ["/api/account", "/"]) {
        const { status } = await as.ask("GET", page);
        if (status !== 200) works.push(`${who}'s sign-in from before: ${page} answered ${status}`);
      }
    }
    const { status } = await person(app.base, { headers: { Authorization: `Bearer ${token}` } }).ask("GET", "/api/status");
    if (status !== 200) works.push(`An API token from before: /api/status answered ${status}`);
    check("Sign-ins and API tokens from before work", works);

    // Before anyone saves something here: a sign-in is written to it too.
    const rewritten = !fs.readFileSync(inDir("config.yaml")).equals(config);
    const bak = fs.existsSync(inDir("config.yaml.bak")) && fs.readFileSync(inDir("config.yaml.bak")).equals(config);
    check(rewritten ? "A step rewrote config.yaml, and config.yaml.bak is the one from before" : "config.yaml is as it was", rewritten && !bak ? ["config.yaml was rewritten, and config.yaml.bak isn't what it held"] : []);

    // Signed in afresh, as the backup holds the secrets.
    const has = await holds(app, await signIn(app.base, PEOPLE.admin, nextCode()));
    console.log(`After: ${counts(has)}.`);
    const { lost, changed } = compare(had.config, has.config);
    check("Everything in the config is there", notMeant(lost));
    if (notMeant(changed).length) {
      console.log("  Read differently, which may be meant:");
      list(notMeant(changed));
    }
    check("Nothing in it is left unread", has.unread && has.unread !== had.unread ? [has.unread] : []);
    check("No history is gone", [...fewerRows(had.rows, has.rows), ...compare(had.outages, has.outages, "outages").lost]);
    const kept = files(dir, "prefs");
    check("Nobody's own choices changed", Object.entries(prefs).flatMap(([f, was]) => (kept[f] === was ? [] : [`${f} ${kept[f] ? "changed" : "is gone"}`])));
    return wrong;
  });
}

// The other way: the last release on what the new one wrote. What it drops is
// something the site's Going back notes tell people before they do it.
async function goBack(from, to, dir) {
  const { had, config, nextCode } = await leave(to, dir);
  // A setting nobody has chosen is its default, and not in the file.
  const chosen = (line) => config.includes(`${/(\w+)(\[[^\]]*\])*:/.exec(line)[1]}:`);
  return open(from, dir, async (app) => {
    const has = await holds(app, await signIn(app.base, PEOPLE.admin, nextCode()));
    console.log(`After: ${counts(has)}.`);
    const { lost, changed } = compare(had.config, has.config);
    const dropped = [...notMeant([...lost, ...changed]).filter(chosen), ...fewerRows(had.rows, has.rows), ...compare(had.outages, has.outages, "outages").lost];
    const { said, unsaid } = told(dropped, goingBack());
    if (said.length) console.log("  Dropped, as the Going back notes say:");
    list(said);
    console.log(`${unsaid.length ? "✋ Not so:" : "✓"} Nothing is dropped that the Going back notes don't tell of`);
    list(unsaid);
    return unsaid;
  });
}

async function main() {
  const { values } = parseArgs({ options: { from: { type: "string", default: `${IMAGE}:latest` }, to: { type: "string" }, back: { type: "boolean", default: false } } });
  const { from, to, back } = values;
  if (!to) {
    console.error("Usage: node scripts/upgrade-check.mjs --to <image> [--from <image>] [--back]");
    return 2;
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ctrlcenter-upgrade-"));
  const say = (level, text) => console.log(process.env.GITHUB_ACTIONS ? `::${level}::${text.replaceAll("\n", "%0A")}` : text);
  const what = back ? `Going back to ${from}` : `Upgrading from ${from}`;
  try {
    const wrong = await (back ? goBack : upgrade)(from, to, dir);
    if (wrong.length === 0) return 0;
    say("error", `${what} ${back ? "drops what the Going back notes don't tell of" : "didn't keep everything"}:\n${wrong.slice(0, 10).join("\n")}`);
    return 1;
  } catch (e) {
    if (!(e instanceof CantTell)) {
      say("error", `${what} failed: ${e.message}`);
      return 1;
    }
    say("warning", `${what} wasn't checked. ${e.message}`);
    return 2;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = await main();
