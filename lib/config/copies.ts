// Dated copies of config.yaml (#1413): the file as it was before a save, an
// import, an upgrade, an older version of CtrlCenter (a downgrade, #1458) or
// going back to a copy, in config-copies/ beside it, for Admin → Backup to list
// and go back to.
//
// - Each is the file byte for byte, and as private as it (0600, in a folder
//   of its owner's alone): what's encrypted in it stays encrypted.
// - The name says when and before what, so there's nothing beside a copy that
//   could be out of step with it.
// - Best effort: one that can't be written is said in the log, and never
//   stops the save it's for. config.yaml.bak (lib/config/store.ts) is apart
//   from these and works as it did.
//
// Everything that writes here runs in the store's write queue, one at a time.
import fs from "node:fs/promises";
import path from "node:path";
import { dayKeyAt } from "../calendar";
import { errorReason, log } from "../log";
import { globalSingleton } from "../singleton";
import { writeFileAtomic, writeFileOnce } from "./files";

export const COPIES_FOLDER = "config-copies";
export const MAX_COPIES = 10;
// While someone edits, no more than one in this long: what they'd go back to
// is how it was before they started, not each step on the way.
export const SAVE_COPY_EVERY_MS = 5 * 60 * 1000;
// The newest ones, which stay whatever they are (see copiesToDrop).
const RECENT = 3;

export const COPY_REASONS = ["save", "import", "upgrade", "downgrade", "restore"] as const;
export type CopyReason = (typeof COPY_REASONS)[number];
// What one was kept before, in a sentence.
export const BEFORE: Record<CopyReason, string> = {
  save: "a save",
  import: "an import",
  upgrade: "an upgrade",
  downgrade: "an older CtrlCenter started",
  restore: "going back to an earlier version",
};
// `at` is when it was made (epoch ms), and `before` what it was made before.
export type ConfigCopy = { name: string; at: number; before: CopyReason };

const NAME = /^(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z\.before-(save|import|upgrade|downgrade|restore)\.yaml$/;

// No colons in it, which some of the systems a volume is shared to refuse.
const nameOf = (at: number, before: CopyReason) => `${new Date(at).toISOString().replace(/[:.]/g, "-")}.before-${before}.yaml`;

export function copyFromName(name: string): ConfigCopy | null {
  const m = NAME.exec(name);
  if (!m) return null;
  const at = Date.parse(`${m[1]}T${m[2]}:${m[3]}:${m[4]}.${m[5]}Z`);
  return Number.isNaN(at) ? null : { name, at, before: m[6] as CopyReason };
}

// Resolved when asked, as tests point CONFIG_PATH at a scratch folder.
// turbopackIgnore: a runtime path, not a build input.
function copiesDir(): string {
  const config = process.env.CONFIG_PATH || path.join(/* turbopackIgnore: true */ process.cwd(), "config", "config.yaml");
  return path.join(/* turbopackIgnore: true */ path.dirname(config), COPIES_FOLDER);
}
const fileOf = (name: string) => path.join(/* turbopackIgnore: true */ copiesDir(), name);

// Dated ahead of now: made while the clock was wrong, so when isn't known.
const isAhead = (c: ConfigCopy, now: number) => c.at > now + 60_000;

// The copies here, the newest first, and after them any dated ahead of now.
// Whatever else is in the folder isn't one.
export async function configCopies(now = Date.now()): Promise<ConfigCopy[]> {
  let names: string[];
  try {
    names = (await fs.readdir(copiesDir(), { withFileTypes: true })).filter((f) => f.isFile()).map((f) => f.name);
  } catch {
    return []; // No folder yet, or one that can't be read.
  }
  return names.flatMap((n) => copyFromName(n) ?? []).sort((a, b) => Number(isAhead(a, now)) - Number(isAhead(b, now)) || b.at - a.at || b.name.localeCompare(a.name));
}

// What a copy holds, by its name as configCopies gives it: never a path, nor
// another file. Null when there's no such copy.
export async function readCopy(name: string): Promise<string | null> {
  if (!copyFromName(name)) return null;
  try {
    const file = fileOf(name);
    return (await fs.lstat(file)).isFile() ? await fs.readFile(file, "utf8") : null;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw e;
  }
}

// Which of the copies, newest first, go to leave MAX_COPIES. What stays, as far
// as that goes: `made`, just written; the newest few; the newest from before an
// import, an upgrade and going back; how each day began, the latest days first,
// which an evening of changes would push out; then the newest of the rest. Ones
// dated ahead of now are the first to go, however new they look. A day is the
// home's, in `timeZone`.
export function copiesToDrop(copies: readonly ConfigCopy[], made?: string, now = Date.now(), timeZone = "UTC"): ConfigCopy[] {
  const dated = copies.filter((c) => !isAhead(c, now));
  const day = (c: ConfigCopy) => dayKeyAt(c.at, timeZone);
  const stay = new Set([
    ...copies.filter((c) => c.name === made),
    ...dated.slice(0, RECENT),
    ...COPY_REASONS.flatMap((r) => (r === "save" ? [] : (dated.find((c) => c.before === r) ?? []))),
    ...dated.filter((c, i) => !dated.slice(i + 1).some((o) => day(o) === day(c))),
    ...dated,
    ...copies,
  ]);
  return [...stay].slice(MAX_COPIES);
}

// Whether the last one couldn't be kept, so a folder that can't be written is
// said once, not at every save.
const state = globalSingleton<{ failing: boolean }>("__ctrlcenterConfigCopies", () => ({ failing: false }));

// Keep `raw`, the file as it stands, before it's replaced. The name it's under,
// or null: too soon after the last save's, the same as the newest copy, or it
// couldn't be written. The older ones go once the save has landed (pruneCopies).
export async function keepCopy(raw: string, before: CopyReason, now = Date.now()): Promise<string | null> {
  try {
    const copies = await configCopies(now);
    // A copy dated ahead of the clock, which was wrong then, holds nothing up.
    const recent = (c: ConfigCopy) => c.before === "save" && c.at <= now && now - c.at < SAVE_COPY_EVERY_MS;
    if (before === "save" && copies.some(recent)) return null;
    // The same file twice says nothing more; but the one kept for an import, an
    // upgrade or going back is said to be that, and stays longer.
    const newest = copies[0];
    if (newest && (before === "save" || newest.before === before) && (await readCopy(newest.name)) === raw) return null;
    await fs.mkdir(copiesDir(), { recursive: true, mode: 0o700 });
    // A moment of its own, so which is the newer is never in doubt.
    let at = now;
    while (copies.some((c) => c.at === at) || !(await writeFileOnce(fileOf(nameOf(at, before)), raw))) at++;
    state.failing = false;
    return nameOf(at, before);
  } catch (e) {
    if (!state.failing) log.warn(`couldn't keep a dated copy of config.yaml in ${COPIES_FOLDER}/, so there's none to go back to: ${errorReason(e)}`);
    state.failing = true;
    return null;
  }
}

// Take one back that was made for a save that didn't land.
export async function dropCopy(name: string): Promise<void> {
  await fs.rm(fileOf(name), { force: true }).catch(() => undefined);
}

// Leave MAX_COPIES, going by the days of `timeZone`, and nothing a crash cut
// short.
export async function pruneCopies(made: string, timeZone: string): Promise<void> {
  try {
    for (const c of copiesToDrop(await configCopies(), made, Date.now(), timeZone)) await fs.rm(fileOf(c.name), { force: true });
    for (const n of await fs.readdir(copiesDir())) if (n.endsWith(".tmp") && copyFromName(n.slice(0, -4))) await fs.rm(fileOf(n), { force: true });
  } catch (e) {
    log.warn("couldn't remove an old dated copy of config.yaml", { reason: errorReason(e) });
  }
}

// Each copy's text through `fn`: a new encryption key's save (#370) writes
// what's encrypted in them again under it, as the old key is gone after.
export async function rewriteCopies(fn: (raw: string) => string): Promise<void> {
  for (const { name } of await configCopies()) {
    try {
      const raw = await readCopy(name);
      if (raw === null) continue;
      const next = fn(raw);
      if (next !== raw) await writeFileAtomic(fileOf(name), next);
    } catch (e) {
      log.warn("couldn't save a dated copy of config.yaml under the new encryption key", { copy: name, reason: errorReason(e) });
    }
  }
}
