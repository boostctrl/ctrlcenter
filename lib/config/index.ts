// The config.yaml store and everything that reads or edits it, split by role
// (#290): store.ts (file, cache, write queue), redact.ts (what may leave the
// server), and per-domain edits — settings.ts, items.ts, auth.ts, themes.ts.
// mutate() stays internal to the folder.
export {
  CONFIG_DIR,
  parseConfigYaml,
  readConfigInternal,
  readConfigSettled,
  readConfigOnDisk,
  rotateConfigKey,
  resaveConfig,
  replaceConfig,
  configMtime,
  InvalidItemError,
  NotFoundError,
  unreadConfigEntries,
  unknownConfigKeys,
  mismatchedConfig,
  configFromText,
  listConfigCopies,
  previewCopy,
  restoreCopy,
  UnreadableCopyError,
  ChangedMeanwhileError,
} from "./store";
export type { ListedCopy } from "./store";
export type { CopyChanges } from "./going-back";
export type { UnreadEntry } from "./unread";
export * from "./redact";
export * from "./settings";
export * from "./items";
export * from "./auth";
export * from "./themes";
export * from "./fonts";
export * from "./widgets";
export * from "./boards";
export * from "./groups";
export * from "./integrations";
export * from "./upgrade";
export * from "./import";
