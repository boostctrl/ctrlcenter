#!/usr/bin/env node
// The image's own third-party notices (#912): what the base image brings
// beside CtrlCenter's packages and fonts, which scripts/notices.mjs already
// discloses. The Dockerfile runs this in the image's last stage, where it
// can read what is really there, and it appends to the notices file:
//
//   - Node.js, with the licences of what it bundles (its own LICENSE, from
//     the image when the image has it, else the copy in licenses/);
//   - each package the image's Alpine has installed, by name, with its
//     licence as Alpine records it, and where its source for that Alpine
//     release is: aports, which holds every package's build and its
//     upstream source's address;
//   - the full text of each GPL, LGPL and MPL licence among them, once.
//
// Settled with the maintainer on 2026-12-11: they're included, a GPL
// package such as busybox with a pointer to its source. Like the rest of
// the file it names no package versions; the Alpine release is named, as
// its source is found by it.
//
//   node scripts/image-notices.mjs <notices file> <licenses dir>
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const RULE = "-".repeat(72);

// Alpine's installed-package database (/lib/apk/db/installed): one block a
// package, blank-line separated, each line a letter, a colon and a value.
// P is the name, L the licence, o the origin (the aports directory it's
// built from).
export function parseInstalled(text) {
  const out = [];
  for (const block of String(text).split(/\n\s*\n/)) {
    const field = (key) => block.match(new RegExp(`^${key}:(.*)$`, "m"))?.[1].trim() ?? "";
    const name = field("P");
    if (!name) continue;
    out.push({ name, licence: field("L") || "unknown", origin: field("o") || name });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

// "3.22.2" → "v3.22", the aports branch its packages are built from.
export function branchOf(release) {
  const m = /^(\d+)\.(\d+)/.exec(String(release).trim());
  return m ? `v${m[1]}.${m[2]}` : "master";
}

// The licence texts to carry, by the families named in the packages'
// licences: a GPL-2.0-only and a GPL-2.0-or-later both want GPL-2.0's.
const FAMILIES = [
  { re: /\bLGPL-2\.1/, file: "LGPL-2.1.txt", name: "GNU Lesser General Public License, version 2.1" },
  { re: /\bLGPL-3\.0/, file: "LGPL-3.0.txt", name: "GNU Lesser General Public License, version 3" },
  { re: /(?<!L)GPL-2\.0/, file: "GPL-2.0.txt", name: "GNU General Public License, version 2" },
  // The LGPL 3 is a set of permissions on top of the GPL 3, so it needs both.
  { re: /(?<!L)GPL-3\.0|\bLGPL-3\.0/, file: "GPL-3.0.txt", name: "GNU General Public License, version 3" },
  { re: /\bMPL-2\.0/, file: "MPL-2.0.txt", name: "Mozilla Public License, version 2.0" },
];

export function textsFor(packages) {
  return FAMILIES.filter((f) => packages.some((p) => f.re.test(p.licence)));
}

export function imageNotices({ packages, release, nodeLicense, texts }) {
  const branch = branchOf(release);
  const lines = [
    RULE,
    "Node.js (the runtime)",
    "Licence: MIT, with the licences of what it bundles, as its own LICENSE gives them",
    "",
    nodeLicense.trim(),
    "",
    RULE,
    `The base image's own packages (Alpine Linux ${branch.slice(1)})`,
    "",
    "The image is built on Alpine Linux, and carries these of its packages,",
    "each under the licence Alpine records for it. Each one's source, and",
    "where its upstream source is, are in Alpine's aports for that release:",
    `https://gitlab.alpinelinux.org/alpine/aports/-/tree/${branch}/<repository>/<origin>`,
    `and the packages themselves on https://dl-cdn.alpinelinux.org/alpine/${branch}/.`,
    "",
    ...packages.map((p) => `${p.name} (from ${p.origin}): ${p.licence}`),
  ];
  for (const t of texts) lines.push("", RULE, `${t.name}, the text of which the packages above refer to`, "", t.text.trim());
  return `${lines.join("\n")}\n`;
}

function main([notices, dir]) {
  if (!notices || !dir) throw new Error("Usage: image-notices.mjs <notices file> <licenses dir>");
  const packages = parseInstalled(fs.readFileSync("/lib/apk/db/installed", "utf8"));
  if (packages.length === 0) throw new Error("No packages in /lib/apk/db/installed: nothing to disclose them by.");
  const release = fs.readFileSync("/etc/alpine-release", "utf8");
  // The official image keeps Node's LICENSE beside its binary where it was
  // unpacked from Node's own build; one built from source doesn't.
  const own = ["/usr/local/LICENSE", "/usr/local/share/doc/node/LICENSE"].find((f) => fs.existsSync(f));
  const nodeLicense = fs.readFileSync(own ?? path.join(dir, "node-LICENSE"), "utf8");
  const texts = textsFor(packages).map((f) => ({ ...f, text: fs.readFileSync(path.join(dir, f.file), "utf8") }));
  const unknown = packages.filter((p) => p.licence === "unknown");
  if (unknown.length) throw new Error(`No licence recorded for: ${unknown.map((p) => p.name).join(", ")}`);
  fs.appendFileSync(notices, `\n${imageNotices({ packages, release, nodeLicense, texts })}`);
  console.log(`image notices: Node.js and ${packages.length} Alpine packages → ${notices}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main(process.argv.slice(2));
