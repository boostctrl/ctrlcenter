// A backup's config, checked before anything is made of it: what an import
// takes (app/api/config/restore), and what it's asked about first
// (./preview beside it). An `error` is for the admin who picked the file.
import { isBackup, NOT_A_BACKUP } from "../backup-file";
import { migrateConfig, NewerConfigError } from "../config-migrate";
import { configSchema, importListError, importShapeError, type Config } from "../schema";

export function readBackup(body: unknown): { config: Config } | { error: string } {
  if (!isBackup(body)) return { error: NOT_A_BACKUP };
  // Upgrade a pre-2.0 backup BEFORE validating: zod strips keys it doesn't
  // know, so parsing the raw body first would silently launder the legacy
  // fields (single feed url, width/spaceBelow rows, 12-column spans) out of
  // the file instead of migrating them.
  let migrated: unknown;
  try {
    migrated = migrateConfig(body).value;
  } catch (error) {
    // A backup from a newer release (#288): say so rather than "invalid".
    if (error instanceof NewerConfigError) return { error: "A newer CtrlCenter than this one made that file. Upgrade CtrlCenter here, then import it again." };
    throw error;
  }
  const parsed = configSchema.safeParse(migrated);
  if (!parsed.success) return { error: importShapeError(migrated, parsed.error.issues[0]) };
  // The lists the schema reads leniently (#403): a row this file would lose,
  // or a list past a cap, is refused with the reason rather than imported
  // without it.
  const error = importListError(migrated);
  return error ? { error } : { config: parsed.data };
}
