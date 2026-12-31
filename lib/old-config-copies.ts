// The old copies of the config beside it that still hold credentials in
// plaintext (#888). Encrypting the stored credentials (#370, #886, #889)
// covers config.yaml; the copies keep what they were written with:
//
// - config.yaml.bak, copied byte for byte before an import, a format change
//   or a save that couldn't keep all of the file (lib/config/store.ts). One
//   written by 3.6 or earlier holds two-factor secrets in plaintext until the
//   next import replaces it.
// - config.v2.bak.yaml (or a dated config.v2.bak.<day>.yaml), the 2.x file
//   kept for good after the upgrade to 3.0 (lib/config/upgrade.ts), from
//   before encryption existed.
// - the dated copies in config-copies/ (#1413, lib/config/copies.ts), byte for
//   byte too: one from before the first save after a hand edit that typed a
//   password in, or from the upgrade out of a version that didn't encrypt it.
//
// The Security checklist says so, file by file, and deletes one only when
// the admin presses its button: never on its own.
import fs from "node:fs/promises";
import path from "node:path";
import { configFromText } from "./config";
import { plaintextCredentials } from "./config-crypto";
import { configCopies, COPIES_FOLDER, copyFromName, type CopyReason } from "./config/copies";
import { keptBefore, keptNoteFile, type KeptBefore } from "./config/kept-before";

// `plaintext` is null for a copy that can't be read as a config: there's no
// telling what it holds, so it's said too (#888's try-out). `modified` is
// when it was written, which tells two 2.x copies apart. `from`, for
// config.yaml.bak, is what it was kept before (#960), as noted when it was
// written: an import, an upgrade that rewrote the file in a newer format, or
// a save that left out what couldn't be read. Absent when that isn't known,
// as for a copy an older version kept: what's in it can't tell, since a
// copy from before an import under 3.6 holds what this version's upgrade
// steps rewrite too. A dated copy's name says, and is under its folder's
// ("config-copies/…").
export type OldCopy = { name: string; plaintext: number | null; twoFactor: number; modified: number; from?: KeptBefore | CopyReason };

// Resolved when asked, as tests point CONFIG_PATH at a scratch folder.
// turbopackIgnore: a runtime path, not a build input.
function configPath(): string {
  return process.env.CONFIG_PATH || path.join(/* turbopackIgnore: true */ process.cwd(), "config", "config.yaml");
}

const V2_COPY = /^config\.v2\.bak(\.[0-9]{4}-[0-9]{2}-[0-9]{2}(\.[0-9]+)?)?\.yaml$/;
// A dated copy's name as it's given here, which can't be a path to elsewhere.
const isDatedCopy = (name: string) => name.startsWith(`${COPIES_FOLDER}/`) && copyFromName(name.slice(COPIES_FOLDER.length + 1)) !== null;
const isOldCopy = (name: string, base: string) => name === `${base}.bak` || V2_COPY.test(name);

// How many credentials the copy holding `text` has in plaintext, or null when
// it can't be read as a config.
function heldIn(text: string): { plaintext: number | null; twoFactor: number } {
  try {
    const { all, twoFactor } = plaintextCredentials(configFromText(text));
    return { plaintext: all, twoFactor };
  } catch {
    return { plaintext: null, twoFactor: 0 };
  }
}

// What each dated copy was found to hold, by its name and when it was written:
// there can be ten, one is only ever rewritten under a new encryption key, and
// this is asked at every look at the Overview.
const looked = new Map<string, ReturnType<typeof heldIn>>();

async function datedCopies(dir: string): Promise<OldCopy[]> {
  const out: OldCopy[] = [];
  const seen = new Set<string>();
  for (const { name, at, before } of await configCopies()) {
    const file = path.join(/* turbopackIgnore: true */ dir, COPIES_FOLDER, name);
    try {
      const { mtimeMs, size } = await fs.stat(file);
      const key = `${file}:${mtimeMs}:${size}`;
      const held = looked.get(key) ?? heldIn(await fs.readFile(file, "utf8"));
      looked.set(key, held);
      seen.add(key);
      if (held.plaintext !== 0) out.push({ name: `${COPIES_FOLDER}/${name}`, ...held, modified: at, from: before });
    } catch {
      continue; // Gone meanwhile.
    }
  }
  for (const key of looked.keys()) if (!seen.has(key)) looked.delete(key);
  return out;
}

// The copies that hold a credential in plaintext, by name, with how many,
// and those that can't be read as a config.
export async function oldConfigCopies(): Promise<OldCopy[]> {
  const file = configPath();
  const dir = path.dirname(file);
  let names: string[];
  try {
    names = await fs.readdir(dir);
  } catch {
    return [];
  }
  const out: OldCopy[] = [];
  for (const name of names.filter((n) => isOldCopy(n, path.basename(file))).sort()) {
    let text: string;
    let modified: number;
    try {
      const at = path.join(dir, name);
      [text, modified] = await Promise.all([fs.readFile(at, "utf8"), fs.stat(at).then((s) => s.mtimeMs)]);
    } catch {
      continue; // Gone meanwhile.
    }
    const before = V2_COPY.test(name) ? undefined : await keptBefore(path.join(dir, name), text);
    const held = heldIn(text);
    if (held.plaintext !== 0) out.push({ name, ...held, modified, ...(before ? { from: before } : {}) });
  }
  return [...out, ...(await datedCopies(dir))];
}

// Delete one, by its name as oldConfigCopies gives it: only a copy that's
// there and holds a plaintext credential, or can't be read, never another
// file or a path.
// Whether it was deleted.
export async function deleteOldConfigCopy(name: string): Promise<boolean> {
  if (!(await oldConfigCopies()).some((c) => c.name === name)) return false;
  const at = path.join(path.dirname(configPath()), name);
  await fs.unlink(at);
  // config.yaml.bak's note on why it was kept goes with it.
  if (!V2_COPY.test(name) && !isDatedCopy(name)) await fs.rm(keptNoteFile(at), { force: true }).catch(() => undefined);
  return true;
}
