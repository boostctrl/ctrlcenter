// The old copies of the config beside it that still hold credentials in
// plaintext (#888). Encrypting the stored credentials (#370, #886, #889)
// covers config.yaml; two older copies keep what they were written with:
//
// - config.yaml.bak, copied byte for byte before an import, a format change
//   or a save that couldn't keep all of the file (lib/config/store.ts). One
//   written by 3.6 or earlier holds two-factor secrets in plaintext until the
//   next import replaces it.
// - config.v2.bak.yaml (or a dated config.v2.bak.<day>.yaml), the 2.x file
//   kept for good after the upgrade to 3.0 (lib/config/upgrade.ts), from
//   before encryption existed.
//
// The Security checklist says so, file by file, and deletes one only when
// the admin presses its button: never on its own.
import fs from "node:fs/promises";
import path from "node:path";
import { configFromText } from "./config";
import { plaintextCredentials } from "./config-crypto";
import { keptBefore, keptNoteFile, type KeptBefore } from "./config/kept-before";

// `plaintext` is null for a copy that can't be read as a config: there's no
// telling what it holds, so it's said too (#888's try-out). `modified` is
// when it was written, which tells two 2.x copies apart. `from`, for
// config.yaml.bak, is what it was kept before (#960), as noted when it was
// written: an import, an upgrade that rewrote the file in a newer format, or
// a save that left out what couldn't be read. Absent when that isn't known,
// as for a copy an older version kept: what's in it can't tell, since a
// copy from before an import under 3.6 holds what this version's upgrade
// steps rewrite too.
export type OldCopy = { name: string; plaintext: number | null; twoFactor: number; modified: number; from?: KeptBefore };

// Resolved when asked, as tests point CONFIG_PATH at a scratch folder.
// turbopackIgnore: a runtime path, not a build input.
function configPath(): string {
  return process.env.CONFIG_PATH || path.join(/* turbopackIgnore: true */ process.cwd(), "config", "config.yaml");
}

const V2_COPY = /^config\.v2\.bak(\.[0-9]{4}-[0-9]{2}-[0-9]{2}(\.[0-9]+)?)?\.yaml$/;
const isOldCopy = (name: string, base: string) => name === `${base}.bak` || V2_COPY.test(name);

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
    const from = before ? { from: before } : {};
    try {
      const { all, twoFactor } = plaintextCredentials(configFromText(text));
      if (all > 0) out.push({ name, plaintext: all, twoFactor, modified, ...from });
    } catch {
      out.push({ name, plaintext: null, twoFactor: 0, modified, ...from });
    }
  }
  return out;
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
  if (!V2_COPY.test(name)) await fs.rm(keptNoteFile(at), { force: true }).catch(() => undefined);
  return true;
}
