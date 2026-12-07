#!/usr/bin/env node
// Third-party notices (#838): every production dependency the app ships and
// every font it bundles, with its licence and the licence's own text, written
// to public/third-party-notices.txt before each build (the "prebuild"
// script), so the image carries them and Help links to them. No versions, so
// the public file says nothing about which release of a package is running.
//
// It also enforces CLAUDE.md's "Third-party licences": a package whose
// licence isn't on the list fails the build, naming it, unless
// scripts/licence-exceptions.json names it with a reason. Exceptions are
// added by hand, never by this script.
//
//   node scripts/notices.mjs           write the file, fail on a licence off the list
//   node scripts/notices.mjs --check   only check
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const OUT = path.join(ROOT, "public", "third-party-notices.txt");
const CHECK_ONLY = process.argv.includes("--check");

// CLAUDE.md's list: code under MIT, ISC, BSD or Apache 2.0; fonts under the
// OFL 1.1 or Apache 2.0; data under CC0 or CC BY.
const ALLOWED = new Set([
  "MIT",
  "ISC",
  "BSD-2-Clause",
  "BSD-3-Clause",
  "Apache-2.0",
  "OFL-1.1",
  "CC0-1.0",
  "CC-BY-4.0",
]);

const exceptions = JSON.parse(fs.readFileSync(path.join(ROOT, "scripts", "licence-exceptions.json"), "utf8")).packages;

// A licence expression's parts: "Apache-2.0 AND LGPL-3.0-or-later" is both,
// "(MIT OR Apache-2.0)" is either, and passes when one of them does.
function licenceOk(expr) {
  const e = String(expr ?? "").replace(/[()]/g, "").trim();
  if (!e) return false;
  if (/ OR /.test(e)) return e.split(/ OR /).some((p) => licenceOk(p));
  return e.split(/ AND /).every((p) => ALLOWED.has(p.trim()));
}

const LICENCE_FILES = /^(licen[sc]e|copying|notice)(\.(md|txt|markdown))?$/i;
function licenceTexts(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => LICENCE_FILES.test(f) || /^ofl\.txt$/i.test(f))
    .sort()
    .map((f) => fs.readFileSync(path.join(dir, f), "utf8").trim());
}

// The production packages that are installed: what `npm ci` put in the
// image, so a platform package for another machine isn't listed.
function productionPackages() {
  const lock = JSON.parse(fs.readFileSync(path.join(ROOT, "package-lock.json"), "utf8"));
  const out = new Map();
  for (const [key, meta] of Object.entries(lock.packages)) {
    if (!key || meta.dev) continue;
    const dir = path.join(ROOT, key);
    if (!fs.existsSync(path.join(dir, "package.json"))) continue;
    const pkg = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8"));
    const name = pkg.name ?? key.replace(/^.*node_modules\//, "");
    if (out.has(name)) continue;
    out.set(name, { name, licence: pkg.license ?? meta.license ?? "", dir, kind: "package" });
  }
  return [...out.values()];
}

// The fonts app/layout.tsx bundles, by their packages.
function fontPackages() {
  const layout = fs.readFileSync(path.join(ROOT, "app", "layout.tsx"), "utf8");
  const names = new Set([...layout.matchAll(/node_modules\/(@fontsource[^/]*\/[^/]+)\//g)].map((m) => m[1]));
  return [...names].sort().map((name) => {
    const dir = path.join(ROOT, "node_modules", name);
    const pkg = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8"));
    return { name, licence: pkg.license ?? "", dir, kind: "font" };
  });
}

const all = [...productionPackages(), ...fontPackages()].sort((a, b) => a.name.localeCompare(b.name));
const refused = all.filter((p) => !licenceOk(p.licence) && !exceptions[p.name]);
const stale = Object.keys(exceptions).filter((name) => !all.some((p) => p.name === name) && !exceptions[name].platform);
if (refused.length || stale.length) {
  for (const p of refused) console.error(`licence: ${p.name} is ${p.licence || "unlicensed"}, which isn't on CLAUDE.md's list (add it to scripts/licence-exceptions.json with a reason, or leave it out)`);
  for (const name of stale) console.error(`licence: scripts/licence-exceptions.json names ${name}, which isn't shipped any more`);
  process.exit(1);
}
if (CHECK_ONLY) {
  console.log(`licences: ${all.length} packages and fonts, all on the list or excepted`);
  process.exit(0);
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
  const texts = licenceTexts(p.dir);
  const why = exceptions[p.name]?.notice;
  parts.push(rule, `${p.name}${p.kind === "font" ? " (font)" : ""}`, `Licence: ${p.licence}`, "");
  if (texts.length) parts.push(texts.join("\n\n"), "");
  else parts.push(why ?? `The package carries no licence file; its licence is ${p.licence}.`, "");
}
fs.writeFileSync(OUT, parts.join("\n"));
console.log(`notices: ${all.length} packages and fonts → ${path.relative(ROOT, OUT)}`);
