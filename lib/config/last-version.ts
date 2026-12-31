// Which version of CtrlCenter last ran on this config folder (#1458): a small
// file beside config.yaml, written at each start. A version that hasn't run
// here before keeps a dated copy of the config (#1413) before anything reads or
// rewrites it, and an older one than ran here last says so, in the log and on
// the Overview: it can do nothing with what the newer one added.
//
// Best effort throughout: a folder that can't be written, or a note that can't
// be read, never keeps CtrlCenter from starting.
import fs from "node:fs/promises";
import path from "node:path";
import { DOCS_PLACES } from "../docs-site";
import { errorReason, log } from "../log";
import { appVersion, buildOf, isNewer, isVersion, sameVersion, versionName, type AppVersion } from "../version";
import { COPIES_FOLDER } from "./copies";
import { writeFileAtomic } from "./files";
import { keepForVersion } from "./store";

const NAME = "last-version.json";
// How long after it was gone back from a newer version is spoken of: long
// enough for whoever didn't mean to go back to see it, and not for good for
// whoever did.
export const SAY_FOR_MS = 14 * 24 * 60 * 60 * 1000;

// The newest version that ran here before an older one did, and when the older
// one first started (epoch ms).
type Newer = AppVersion & { since: number };
type Note = { ran: AppVersion; newer: Newer | null };

// Resolved when asked, as tests point CONFIG_PATH at a scratch folder.
// turbopackIgnore: a runtime path, not a build input.
function noteFile(): string {
  const config = process.env.CONFIG_PATH || path.join(/* turbopackIgnore: true */ process.cwd(), "config", "config.yaml");
  return path.join(/* turbopackIgnore: true */ path.dirname(config), NAME);
}

// A version as the note has it: `build` is a nightly's tag and commit, as the
// image is given them. It ends up in the log and on a page, so it's nothing but
// what a version can be.
function versionIn(v: unknown): AppVersion | null {
  const { version, build } = (v ?? {}) as { version?: unknown; build?: unknown };
  if (typeof version !== "string" || version.length > 64 || !isVersion(version)) return null;
  const built = typeof build === "string" && /^[\w. -]{1,100}$/.test(build) ? buildOf(build) : null;
  return { version, build: built };
}
const written = ({ version, build }: AppVersion) => ({ version, ...(build ? { build: [build.tag, build.commit].filter(Boolean).join(" ") } : {}) });

// Null when there's none: a new install, or 3.9 or older ran here last. Throws
// when it can't be read.
async function readNote(): Promise<Note | null> {
  let text: string;
  try {
    text = await fs.readFile(noteFile(), "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw e;
  }
  const note = JSON.parse(text) as { newer?: { since?: unknown } } | null;
  const ran = versionIn(note);
  if (!ran) throw new Error("it doesn't say which version");
  const newer = versionIn(note?.newer);
  const since = Date.parse(String(note?.newer?.since));
  return { ran, newer: newer && !Number.isNaN(since) ? { ...newer, since } : null };
}

// The newer version than `me` that ran here, going by the note `me` found: the
// one that ran last, or one noted before that, till one as new as it runs.
function newerThan(me: AppVersion, note: Note | null, now: number): Newer | null {
  if (!note) return null;
  const known = note.newer && isNewer(note.newer, me) ? note.newer : null;
  if (!isNewer(note.ran, me)) return known;
  return { ...(known && isNewer(known, note.ran) ? known : note.ran), since: now };
}
const stillSaid = (newer: Newer | null, now: number): newer is Newer => newer !== null && now - newer.since < SAY_FOR_MS;

// At a start, before anything reads the config.
export async function noteVersion(me = appVersion(), now = Date.now()): Promise<void> {
  try {
    let unread: string | undefined;
    const note = await readNote().catch((e) => {
      unread = errorReason(e);
      return null;
    });
    const before = note ? versionName(note.ran) : unread ? `one that can't be told, as ${NAME} can't be read` : "3.9 or older, or a version whose note is gone";
    const newer = newerThan(me, note, now);
    const older = note !== null && isNewer(note.ran, me);
    let kept = "";
    if (!note || !sameVersion(note.ran, me)) {
      const { had, copy } = await keepForVersion(older ? "downgrade" : "upgrade");
      if (copy) kept = ` The config as it was is kept as ${COPIES_FOLDER}/${copy}.`;
      if (had && !older) log.info(`CtrlCenter ${versionName(me)} runs on this config folder for the first time, after ${before}.${kept}`, { reason: unread });
    }
    if (stillSaid(newer, now)) {
      log.warn(
        `${versionName(newer)}, a newer CtrlCenter than this one (${versionName(me)}), ran on this config folder before it. ` +
          `What the newer one added, if anything, does nothing here and stays in config.yaml.${older ? kept : ""} Going back: ${DOCS_PLACES.goingBack}`
      );
    }
    const since = newer && { newer: { ...written(newer), since: new Date(newer.since).toISOString() } };
    await writeFileAtomic(noteFile(), `${JSON.stringify({ ...written(me), started: new Date(now).toISOString(), ...since }, null, 2)}\n`);
  } catch (e) {
    log.warn(`couldn't note in ${NAME} which version of CtrlCenter ran here`, { reason: errorReason(e) });
  }
}

// For the Overview: the newer version that ran here before this one, by name.
export async function wentBackFrom(me = appVersion(), now = Date.now()): Promise<{ newer: string; here: string } | null> {
  const newer = newerThan(me, await readNote().catch(() => null), now);
  return stillSaid(newer, now) ? { newer: versionName(newer), here: versionName(me) } : null;
}
