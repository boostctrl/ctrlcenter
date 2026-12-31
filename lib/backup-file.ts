// A backup is a JSON file with the config's sections in it. Any other JSON was
// taken for one with nothing in it, and importing it emptied the site.
const SECTIONS = ["settings", "boards", "widgets", "integrations", "groups", "apps", "bookmarks", "themes"];

export const isBackup = (file: unknown): boolean => typeof file === "object" && file !== null && !Array.isArray(file) && SECTIONS.some((s) => Object.hasOwn(file, s));

export const NOT_A_BACKUP = "That file isn't one of CtrlCenter's backups: it has no apps, boards or settings in it. Nothing was changed.";
