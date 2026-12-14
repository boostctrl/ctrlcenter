// Why config.yaml.bak was kept (#960): before an import, before an upgrade
// rewrote the file in a newer format, or before a save that had to leave
// out what CtrlCenter couldn't read in it (lib/config/store.ts). The copy
// itself stays the replaced file byte for byte, the one way back, so the
// reason is a note beside it: config.yaml.bak.json, with a fingerprint of
// the copy it's about. A copy the note doesn't match, such as one an older
// version kept, has no known reason, rather than the wrong one.
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { errorReason, log } from "../log";
import { writeFileAtomic } from "./files";

export type KeptBefore = "import" | "upgrade" | "save";
const REASONS: readonly KeptBefore[] = ["import", "upgrade", "save"];

// The note's name, beside the copy. turbopackIgnore: a runtime path, not a
// build input; written as a bare `${bak}.json`, Next's file tracing took it
// for any .json in the project and copied the project into the build.
export const keptNoteFile = (bak: string) =>
  path.join(/* turbopackIgnore: true */ path.dirname(bak), `${path.basename(bak)}.json`);

const fingerprint = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");

// Note why `bak`, just written with `text`, was kept. Best effort, inside the
// store's write queue: the copy is what matters, and without its note it's
// only said less exactly.
export async function noteKeptBefore(bak: string, text: string, before: KeptBefore): Promise<void> {
  try {
    await writeFileAtomic(keptNoteFile(bak), `${JSON.stringify({ before, sha256: fingerprint(text) })}\n`);
  } catch (e) {
    log.warn("couldn't note why the config's copy was kept", { reason: errorReason(e) });
  }
}

// Why the copy holding `text` was kept, when its note is about that copy.
export async function keptBefore(bak: string, text: string): Promise<KeptBefore | undefined> {
  try {
    const note = JSON.parse(await fs.readFile(keptNoteFile(bak), "utf8")) as { before?: unknown; sha256?: unknown };
    const before = REASONS.find((r) => r === note.before);
    return before && note.sha256 === fingerprint(text) ? before : undefined;
  } catch {
    return undefined; // No note, or not one this can read.
  }
}
