// The old copies of the config beside it that still hold credentials in
// plaintext (#888). Encrypting the stored credentials (#370, #886, #889)
// covers config.yaml; two older copies keep what they were written with:
//
// - config.yaml.bak, copied byte for byte before an import or a format
//   change (lib/config/store.ts). One written by 3.6 or earlier holds
//   two-factor secrets in plaintext until the next import replaces it.
// - config.v2.bak.yaml (or a dated config.v2.bak.<day>.yaml), the 2.x file
//   kept for good after the upgrade to 3.0 (lib/config/upgrade.ts), from
//   before encryption existed.
//
// The Security checklist says so, file by file, and deletes one only when
// the admin presses its button: never on its own.
import fs from "node:fs/promises";
import path from "node:path";
import { configFromText, parseConfigYaml } from "./config";
import { plaintextCredentials } from "./config-crypto";
import { migrateConfig } from "./config-migrate";

// `plaintext` is null for a copy that can't be read as a config: there's no
// telling what it holds, so it's said too (#888's try-out). `modified` is
// when it was written, which tells two 2.x copies apart. `from`, for
// config.yaml.bak, is which of the two it was kept before (#960): an
// upgrade that rewrote the file in a newer format, or an import.
export type OldCopy = { name: string; plaintext: number | null; twoFactor: number; modified: number; from?: "import" | "upgrade" };

// Which config.yaml.bak is: the file an upgrade rewrote is one the upgrade
// would change again, as it was kept unchanged; an import's is the config
// as this version had already written it.
const keptBefore = (text: string): "import" | "upgrade" => (migrateConfig(parseConfigYaml(text)).changed ? "upgrade" : "import");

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
    try {
      const { all, twoFactor } = plaintextCredentials(configFromText(text));
      if (all > 0) out.push({ name, plaintext: all, twoFactor, modified, ...(V2_COPY.test(name) ? {} : { from: keptBefore(text) }) });
    } catch {
      out.push({ name, plaintext: null, twoFactor: 0, modified });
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
  await fs.unlink(path.join(path.dirname(configPath()), name));
  return true;
}
