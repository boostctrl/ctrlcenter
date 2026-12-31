// What a key of config.yaml does, for its JSON schema (#1525), so an editor
// says it as you type: the words of the reference's own tables
// (site/src/content/docs/reference/config.md), which are the only copy.
//
// Which part of the file a table is about is said here, by the heading it's
// under and its first column's. A table of what settings do that isn't here,
// and a name in one that the schema doesn't have, is a problem, and the
// schema isn't made.
import type { JsonSchema } from "./schema/shared";

const TABLES: Record<string, string> = {
  "Apps|Setting": "apps[]",
  "Figures on its card|Setting": "apps[]",
  "How it's checked|Setting": "apps[]",
  "Boards|On a board": "boards[]",
  "Boards|On a card": "boards[].layout.sections[]",
  "Integrations|Setting": "integrations[]",
  "A card's look|Part of look": "widgets[].look",
  "The basics|Setting": "settings",
  "Theme|In theme": "settings.theme",
  "Type settings|In typography": "settings.theme.typography",
};
// Those that go by what `type` says: a card's kind, and an alert channel's.
const BY_TYPE: Record<string, string> = { "Widgets|type": "widgets[]", "Alerts|type": "settings.alerts.channels[]" };
const SAYS = "What it does";

type Said = { at: string; words: string; type?: string };

// Markdown as plain words. A link is its own words, and one that only leads on
// down the page is nothing here.
const plain = (md: string): string =>
  md
    .replace(/,?\s*\[(?:See )?below\.?\]\([^)]*\)\.?/gi, "")
    .replace(/(\]\([^)]*\)) below\b/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/(\*\*?)(\S(?:.*?\S)?)\1/g, "$2")
    .replace(/\\\|/g, "|")
    .trim();
const cells = (row: string): string[] => row.split(/(?<!\\)\|/).slice(1, -1).map((c) => c.trim());
const names = (cell: string): string[] => [...cell.matchAll(/`([^`]+)`/g)].map((m) => m[1]);

export function wordsOf(reference: string): { said: Said[]; problems: string[] } {
  const said: Said[] = [];
  const problems: string[] = [];
  let heading = "";
  const lines = reference.split("\n");
  // The whole file, with what each section is beside it.
  const whole = lines.slice(lines.indexOf("## The whole file"));
  for (const line of whole.slice(0, whole.indexOf("```"))) {
    const [, key, words] = /^(\w+):.*?#\s*(.+)$/.exec(line) ?? [];
    if (key) said.push({ at: key, words: words[0].toUpperCase() + words.slice(1) });
  }
  for (const [i, line] of lines.entries()) {
    if (/^#+ /.test(line)) heading = line.replace(/^#+ /, "");
    if (!line.startsWith("|") || lines[i - 1]?.startsWith("|")) continue;
    const head = cells(line);
    const table = `${heading}|${head[0].replaceAll("`", "")}`;
    const at = TABLES[table];
    const byType = BY_TYPE[table];
    const column = byType ? 1 : head.indexOf(SAYS);
    if (!at && !byType) {
      if (column !== -1) problems.push(`the reference's table "${head[0]}" under "${heading}" is of settings, and lib/config-words.ts doesn't say where they are`);
      continue;
    }
    for (let r = i + 2; lines[r]?.startsWith("|"); r++) {
      const row = cells(lines[r]);
      const words = plain(row[column]);
      if (!words) continue;
      if (byType) {
        const all = words === "None" ? "It has no settings of its own" : `${plain(head[1])}: ${words}`;
        for (const type of names(row[0])) said.push({ at: `${byType}.type`, type, words: all });
      } else for (const name of names(row[0])) said.push({ at: `${at}.${name}`, words });
    }
  }
  return { said, problems };
}

type Section = JsonSchema & { properties?: Record<string, JsonSchema>; items?: JsonSchema; anyOf?: JsonSchema[] };
// Each part of the schema a path is, a card's being one for each kind.
function parts(json: JsonSchema, path: string): JsonSchema[] {
  let at = [json as Section];
  const kinds = (s: Section): Section[] => [s, ...((s.anyOf as Section[] | undefined)?.flatMap(kinds) ?? [])];
  for (const step of path.replaceAll("[]", ".[]").split(".")) {
    at = at.flatMap(kinds).flatMap((s) => {
      const next = step === "[]" ? s.items : s.properties?.[step];
      return next ? [next as Section] : [];
    });
  }
  return at;
}

// Say it in the schema, beside each key.
export function describe(json: JsonSchema, reference: string): string[] {
  const { said, problems } = wordsOf(reference);
  for (const { at, words, type } of said) {
    const all = parts(json, at);
    const found = all.filter((p) => type === undefined || p.const === type);
    // An alert channel's kinds are the words of one key.
    const listed = type === undefined ? [] : all.filter((p) => (p.enum as unknown[] | undefined)?.includes(type));
    if (found.length + listed.length === 0) problems.push(`the reference says what ${at}${type ? ` ${type}` : ""} does, and there's none`);
    for (const part of found) part.description = words;
    // A theme's own for light mode, which the reference says once for them all.
    if (at.startsWith("settings.theme.")) for (const part of parts(json, `${at}Light`)) part.description = `In light mode. ${words}`;
    for (const part of listed) part.description = [part.description, `${type}. ${words}`].filter(Boolean).join("\n");
  }
  return problems;
}
