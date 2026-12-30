#!/usr/bin/env node
// Third-party notices (#838): everything of other people's the image ships,
// with its licence's own text, written to public/third-party-notices.txt
// after each build (the "postbuild" script), so the image carries it and
// Help links to it. No versions, so the public file says nothing about which
// release of a package is running.
//
// The maintainer's rule (CLAUDE.md, "Third-party licences"): everything that
// ships is disclosed, and its licence's terms are met. There are no
// exceptions. So this fails the build when what ships includes:
//   - a licence that isn't one the notices file alone complies with (one
//     asking only that its notice and text go with every copy), naming the
//     package: it has to be taken out, or its terms met another way first;
//   - a package with no licence text to disclose.
//
// What ships:
//   - the packages the standalone build copies whole (.next/standalone/
//     node_modules);
//   - the packages Next carries compiled inside itself (next/dist/compiled),
//     as many as the build copied;
//   - the code bundled into the server and browser chunks, taken as every
//     package the app's own dependencies need, through their dependencies
//     (optional ones only where the build copied them);
//   - the fonts app/fonts.ts bundles;
//   - the code kept in this repository that came from someone else (KEPT_HERE).
//
//   node scripts/notices.mjs           write the file; fail on a licence off the list
//   node scripts/notices.mjs --check   only check
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { ICON_SETS } from "../lib/icon-sets.ts";

const ROOT = path.resolve(import.meta.dirname, "..");
const OUT = path.join(ROOT, "public", "third-party-notices.txt");
const STANDALONE_MODULES = path.join(ROOT, ".next", "standalone", "node_modules");
const CHECK_ONLY = process.argv.includes("--check");

// The licences a copy complies with by carrying the notice and the
// licence's text, which the notices file does. CLAUDE.md lists them.
const MET_BY_NOTICE = new Set([
  "MIT",
  "MIT-0",
  "ISC",
  "BSD-2-Clause",
  "BSD-3-Clause",
  "0BSD",
  "Apache-2.0",
  "PSF-2.0",
  "OFL-1.1",
  "CC0-1.0",
  "CC-BY-4.0",
]);

// A licence expression (SPDX): "A AND B" needs both met, "A OR B" either,
// AND binding tighter than OR, and parentheses grouping. Anything it can't
// read, a `WITH` exception included, isn't met.
export function licenceMet(expr) {
  const tokens = String(expr ?? "").match(/\(|\)|[^\s()]+/g) ?? [];
  let i = 0;
  const fail = Symbol("unreadable");
  const atom = () => {
    const t = tokens[i++];
    if (t === "(") {
      const v = or();
      if (tokens[i++] !== ")") throw fail;
      return v;
    }
    if (t === undefined || t === ")" || /^(AND|OR|WITH)$/.test(t)) throw fail;
    return MET_BY_NOTICE.has(t);
  };
  const and = () => {
    let v = atom();
    while (tokens[i] === "AND") {
      i++;
      v = atom() && v;
    }
    return v;
  };
  const or = () => {
    let v = and();
    while (tokens[i] === "OR") {
      i++;
      v = and() || v;
    }
    return v;
  };
  try {
    const v = or();
    return i === tokens.length && v;
  } catch (e) {
    if (e === fail) return false;
    throw e;
  }
}

const LICENCE_FILES = /^(licen[sc]e|copying|notice|ofl)([.-].*)?$/i;
function licenceTexts(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => LICENCE_FILES.test(f) && fs.statSync(path.join(dir, f)).isFile())
    .sort()
    .map((f) => fs.readFileSync(path.join(dir, f), "utf8").trim());
}

// A package that ships no licence file of its own, the licence text it's
// published under, and where that text comes from: disclosed in the notices
// like any other. Never a licence the notices file can't comply with.
const TEXT_FROM = {
  // React's marker package: its package.json names React's site and issue
  // tracker, and MIT, React's licence.
  "client-only": { package: "react", says: "Published by the React team under React's MIT licence, whose text follows." },
  // Inside Next, without its licence file: it comes from Vercel's
  // edge-runtime project, whose MIT licence Next carries beside it.
  "@edge-runtime/cookies": {
    package: "next/dist/compiled/edge-runtime",
    says: "Published by Vercel in its edge-runtime project, under that project's MIT licence, whose text follows.",
  },
};

// Other people's code kept in this repository rather than installed, each
// folder with its own licence file.
const KEPT_HERE = [
  { name: "holiday-rules", licence: "MIT", dir: path.join("lib", "holiday-rules") },
  { name: "Material Design Icons (the icons' names)", licence: "Apache-2.0", dir: path.join("lib", "material-icons") },
];

function readPackage(dir) {
  const file = path.join(dir, "package.json");
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : null;
}

// The packages the standalone build copied, by name.
function copiedPackages() {
  if (!fs.existsSync(STANDALONE_MODULES)) {
    console.error("notices: no standalone build: run it after `next build` (npm run build does)");
    process.exit(2);
  }
  const names = new Set();
  for (const entry of fs.readdirSync(STANDALONE_MODULES)) {
    if (entry.startsWith(".")) continue;
    if (entry.startsWith("@")) {
      for (const sub of fs.readdirSync(path.join(STANDALONE_MODULES, entry))) names.add(`${entry}/${sub}`);
    } else names.add(entry);
  }
  return names;
}

// The app's own dependencies and theirs, from the lockfile, resolving each
// the way node does (nearest node_modules first). Optional dependencies only
// where the build copied them.
function dependencyClosure(copied) {
  const lock = JSON.parse(fs.readFileSync(path.join(ROOT, "package-lock.json"), "utf8"));
  const root = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
  const found = new Map();
  const resolve = (from, name) => {
    let base = from;
    for (;;) {
      const key = `${base ? `${base}/` : ""}node_modules/${name}`;
      if (lock.packages[key]) return key;
      if (!base) return null;
      const i = base.lastIndexOf("/node_modules/");
      base = i < 0 ? "" : base.slice(0, i);
    }
  };
  const queue = Object.keys(root.dependencies ?? {}).map((name) => resolve("", name));
  while (queue.length) {
    const key = queue.pop();
    if (!key || found.has(key)) continue;
    const meta = lock.packages[key];
    found.set(key, meta);
    for (const name of Object.keys(meta.dependencies ?? {})) queue.push(resolve(key, name));
    for (const name of Object.keys(meta.optionalDependencies ?? {})) if (copied.has(name)) queue.push(resolve(key, name));
  }
  return [...found.keys()];
}

// The packages compiled into Next that the build copied, by their folder
// under next/dist/compiled ("semver", "@hapi/accept").
const COMPILED = path.join("next", "dist", "compiled");
function compiledPackages() {
  const base = path.join(STANDALONE_MODULES, COMPILED);
  const found = [];
  const walk = (rel, depth) => {
    const dir = path.join(base, rel);
    if (rel && fs.existsSync(path.join(dir, "package.json"))) return void found.push(rel);
    if (depth === 0 || !fs.existsSync(dir)) return;
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) if (e.isDirectory()) walk(path.join(rel, e.name), depth - 1);
  };
  walk("", 3);
  return found;
}

function shipped() {
  const copied = copiedPackages();
  const out = new Map();
  const add = (dir, kind) => {
    const pkg = readPackage(dir);
    const key = `${kind}\0${pkg?.name}`;
    if (!pkg?.name || out.has(key)) return;
    out.set(key, { name: pkg.name, licence: pkg.license ?? "", dir, kind });
  };
  // The build copies a package without its licence file: its text comes from
  // the package as installed.
  for (const name of copied) add(fs.existsSync(path.join(ROOT, "node_modules", name)) ? path.join(ROOT, "node_modules", name) : path.join(STANDALONE_MODULES, name), "package");
  for (const key of dependencyClosure(copied)) add(path.join(ROOT, key), "package");
  // Next's copies leave their licence files out too: read from the install.
  for (const rel of compiledPackages()) add(path.join(ROOT, "node_modules", COMPILED, rel), "inside Next");
  const fonts = fs.readFileSync(path.join(ROOT, "app", "fonts.ts"), "utf8");
  for (const m of fonts.matchAll(/node_modules\/(@fontsource[^/]*\/[^/]+)\//g)) add(path.join(ROOT, "node_modules", m[1]), "font");
  for (const { name, licence, dir } of KEPT_HERE) out.set(`package\0${name}`, { name, licence, dir: path.join(ROOT, dir), kind: "package" });
  return [...out.values()].sort((a, b) => a.name.localeCompare(b.name));
}

// A package's licence texts: its own, or those TEXT_FROM names, said so.
function textsOf(p) {
  const own = licenceTexts(p.dir);
  const from = TEXT_FROM[p.name];
  if (own.length || !from) return own;
  const texts = licenceTexts(path.join(ROOT, "node_modules", from.package));
  return texts.length ? [from.says, ...texts] : [];
}

function main() {
  const all = shipped();
  const problems = [];
  for (const p of all) {
    if (!licenceMet(p.licence)) problems.push(`${p.name} is under ${p.licence || "no stated licence"}, which the notices file alone doesn't comply with: take it out, or meet its terms and add it to CLAUDE.md's list with the maintainer`);
    else if (textsOf(p).length === 0) problems.push(`${p.name} (${p.licence}) ships no licence text to disclose`);
  }
  if (problems.length) {
    for (const p of problems) console.error(`licence: ${p}`);
    return 1;
  }
  if (CHECK_ONLY) {
    console.log(`licences: ${all.length} packages and fonts, each disclosed with its licence's text`);
    return 0;
  }

  const rule = "-".repeat(72);
  const parts = [
    "CtrlCenter: third-party notices",
    "",
    "CtrlCenter itself is under the MIT licence. It ships the packages and fonts",
    "below, each under its own licence, whose text follows its name.",
    "",
  ];
  for (const p of all) {
    parts.push(rule, `${p.name}${p.kind === "package" ? "" : ` (${p.kind})`}`, `Licence: ${p.licence}`, "", textsOf(p).join("\n\n"), "");
  }
  // The icons themselves don't ship, but the app has them from these.
  parts.push(rule, "The icon sets", "", "CtrlCenter ships none of their icons. It fetches the ones that are used while it", "runs, and draws Material Design Icons' in the color of the text around them.", "");
  for (const set of ICON_SETS) parts.push(`${set.name}, by ${set.by}: ${set.home}`, `Licence: ${set.licence}, ${set.licenceUrl}`, "");
  fs.writeFileSync(OUT, parts.join("\n"));
  console.log(`notices: ${all.length} packages and fonts → ${path.relative(ROOT, OUT)}`);
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) process.exitCode = main();
