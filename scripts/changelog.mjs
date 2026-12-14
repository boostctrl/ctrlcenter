// CHANGELOG.md as the release scripts read and write it: the entries under
// each heading, the note above them, and what isn't released yet. Shared by
// release-checks.mjs, release-fixes.mjs and commit-rules.mjs, so that what
// one writes the others read the same way.
//
//   node scripts/changelog.mjs fold X.Y.Z
//
// prints CHANGELOG.md with the final X.Y.Z's candidates folded back into
// Unreleased (#1010), as release.sh cuts it from. Unchanged without any.
import fs from "node:fs";
import { pathToFileURL } from "node:url";

const REPO_URL = "https://github.com/boostctrl/ctrlcenter";

// --- What's released next ----------------------------------------------------

// The entries under Added and Changed in what isn't released yet: Unreleased,
// and, with `candidates`, the release candidates under it, whose entries are
// folded back into it before the release.
export function features(changelog, { candidates = false } = {}) {
  const entries = [];
  let heading = "";
  let entry = null;
  for (const line of changelog.split("\n")) {
    if (line.startsWith("## ")) {
      const version = /^## \[([^\]]+)\]/.exec(line)?.[1] ?? "";
      if (version !== "Unreleased" && !(candidates && version.includes("-"))) {
        if (entries.length > 0 || version !== "") break;
      }
      heading = "";
      entry = null;
    } else if (line.startsWith("### ")) {
      heading = line.slice(4).trim();
      entry = null;
    } else if (heading === "Added" || heading === "Changed") {
      if (line.startsWith("- ")) entries.push((entry = { text: line.slice(2).trim() }));
      else if (entry && line.startsWith("  ")) entry.text += ` ${line.trim()}`;
      else entry = null;
    }
  }
  return entries.map(({ text }) => ({ name: nameOf(text), issues: [...text.matchAll(/#(\d+)\b/g)].map((m) => Number(m[1])) }));
}

// An entry's own words for itself: its bold opening, or its first sentence.
export function nameOf(text) {
  const bold = /^\*\*(.+?)\*\*/.exec(text)?.[1];
  return (bold ?? text.split(/(?<=[.:])\s/)[0]).replace(/[.,:]+$/, "");
}

// --- Unreleased, word for word -------------------------------------------------

const START = "## [Unreleased]\n";

// The changelog around what's in Unreleased.
function split(changelog) {
  const from = changelog.indexOf(START);
  if (from < 0) throw new Error("CHANGELOG.md has no [Unreleased] section.");
  const body = from + START.length;
  const to = changelog.indexOf("\n## ", body - 1) + 1;
  if (to === 0) throw new Error("CHANGELOG.md has nothing after [Unreleased].");
  return { head: changelog.slice(0, body), body: changelog.slice(body, to), rest: changelog.slice(to) };
}

// A section's entries, each under its heading, word for word.
function entriesOf(body) {
  const entries = [];
  let heading = "";
  let lines = null;
  for (const line of body.split("\n")) {
    if (line.startsWith("### ")) {
      heading = line.slice(4).trim();
      lines = null;
    } else if (line.startsWith("- ")) entries.push({ heading, lines: (lines = [line]) });
    else lines?.push(line);
  }
  return entries.map(({ heading, lines }) => {
    const text = lines.join("\n").trimEnd();
    const flat = text.slice(2).replace(/\s+/g, " ");
    return { heading, text, name: nameOf(flat), issues: [...flat.matchAll(/#(\d+)\b/g)].map((m) => Number(m[1])) };
  });
}

// Unreleased's entries, each under its heading, word for word.
export function unreleased(changelog) {
  return entriesOf(split(changelog).body);
}

// A note at the top of a section, before its first heading: a word for
// everyone upgrading ("going back to 3.6 needs …"), about the release to
// come. In Unreleased it stays there, and goes out with that release, never
// with a patch of fixes.
export function noteOf(body) {
  const at = body.search(/^### /m);
  return (at < 0 ? body : body.slice(0, at)).trim();
}

function render(entries, note = "") {
  const headings = [...new Set(entries.map((e) => e.heading))];
  return (
    (note ? `\n${note}\n` : "") +
    headings.map((h) => `\n### ${h}\n\n${entries.filter((e) => e.heading === h).map((e) => `${e.text}\n`).join("")}`).join("") +
    "\n"
  );
}

// The note at the top of Unreleased.
export const unreleasedNote = (changelog) => noteOf(split(changelog).body);

// The changelog with these entries in Unreleased, its note kept, and nothing
// else.
export function withUnreleased(changelog, entries) {
  const { head, body, rest } = split(changelog);
  return head + render(entries, noteOf(body)) + rest;
}

// The changelog with these entries moved from Unreleased to a version's section.
export function released(changelog, entries, { version, prev, today }) {
  const { head, body, rest } = split(changelog);
  const all = unreleased(changelog);
  const note = noteOf(body);
  // What's moved is re-rendered, so anything that isn't an entry, or the
  // note above them, would be lost.
  if (render(all, note) !== body) throw new Error("CHANGELOG.md's [Unreleased] has something in it besides a note, headings and entries.");
  const kept = all.filter((e) => !entries.some((r) => r.text === e.text));
  const links = `[Unreleased]: ${REPO_URL}/compare/v${version}...HEAD\n[${version}]: ${REPO_URL}/compare/v${prev}...v${version}`;
  return `${head}${render(kept, note)}## [${version}] - ${today}\n${render(entries)}${rest.replace(/^\[Unreleased\]: .*$/m, links)}`;
}

// --- A final and its candidates (#1010) ----------------------------------------

// Keep a Changelog's headings, in its order; any other after them.
const HEADINGS = ["Added", "Changed", "Deprecated", "Removed", "Fixed", "Security"];
const rank = (heading) => (HEADINGS.includes(heading) ? HEADINGS.indexOf(heading) : HEADINGS.length);
const literal = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// The changelog with a final's candidates folded back into Unreleased, as
// 7afc417c and ba33544e did by hand, so the final's notes are its whole
// section, for someone coming from the last final release: the candidates'
// notes, then under each heading their entries, oldest first, and
// Unreleased's after them. The compare link starts from the release before
// the first candidate. Without a candidate, the changelog as it is.
export function fold(changelog, version) {
  const { head, body, rest } = split(changelog);
  const parts = rest.split(/^(?=## )/m);
  const isCandidate = (part) => part.startsWith(`## [${version}-`);
  const candidates = parts.filter(isCandidate).reverse();
  if (candidates.length === 0) return changelog;
  const notes = [];
  const entries = [];
  // What's folded is re-rendered, so anything that isn't an entry, or the
  // note above them, would be lost. Blank lines and spaces may move.
  const words = (text) => text.replace(/\s+/g, " ").trim();
  const take = (name, text) => {
    const note = noteOf(text);
    const these = entriesOf(text);
    if (words(render(these, note)) !== words(text)) throw new Error(`CHANGELOG.md's ${name} has something in it besides a note, headings and entries: fold it by hand.`);
    if (note && !notes.includes(note)) notes.push(note);
    entries.push(...these);
  };
  for (const part of candidates) take(part.slice(3, part.indexOf("]") + 1), part.slice(part.indexOf("\n") + 1));
  take("[Unreleased]", body);
  const first = candidates[0].slice(4, candidates[0].indexOf("]"));
  const kept = parts.filter((part) => !isCandidate(part)).join("");
  const from = new RegExp(`^\\[${literal(first)}\\]: \\S*/compare/v(\\S+?)\\.\\.\\.v${literal(first)}$`, "m").exec(kept)?.[1];
  if (!from) throw new Error(`CHANGELOG.md has no compare link for ${first} to say which release came before it.`);
  const links = kept
    .replace(new RegExp(`^\\[${literal(version)}-[^\\]]+\\]: .*\\n`, "gm"), "")
    .replace(/^(\[Unreleased\]: \S*\/compare\/)v\S+?(\.\.\.HEAD)$/m, `$1v${from}$2`);
  const sorted = entries.map((e, i) => ({ e, i })).sort((a, b) => rank(a.e.heading) - rank(b.e.heading) || a.i - b.i).map(({ e }) => e);
  return head + render(sorted, notes.join("\n\n")) + links;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const [command, version] = process.argv.slice(2);
  if (command !== "fold" || !/^\d+\.\d+\.\d+$/.test(version ?? "")) {
    console.error("Usage: node scripts/changelog.mjs fold X.Y.Z");
    process.exitCode = 2;
  } else {
    try {
      process.stdout.write(fold(fs.readFileSync("CHANGELOG.md", "utf8"), version));
    } catch (e) {
      console.error(`✋ ${e.message}`);
      process.exitCode = 1;
    }
  }
}
