// 3.5: search is a fixture of the site bar (#640), not a widget. A search
// widget an admin placed on a board, and the one 3.0's migration gave every
// board, is retired: the instance and every layout row naming it go, and
// the bar carries search on every page instead. The search settings
// (engine, custom URL, bangs) were the site's already, and stay.
//
// Pure and idempotent, on the raw object before zod parses it, like the
// other steps. It leaves the file at schema 3, so rolling back to 3.4 still
// reads it (without a search card) rather than refusing a newer file.

type MigrationResult = { value: unknown; changed: boolean };

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

export function retireSearchWidget(raw: unknown): MigrationResult {
  if (!isRecord(raw) || !Array.isArray(raw.widgets)) return { value: raw, changed: false };
  const isSearch = (w: unknown) => isRecord(w) && w.type === "search";
  const ids = new Set(raw.widgets.filter(isSearch).flatMap((w) => (isRecord(w) && typeof w.id === "string" ? [w.id] : [])));
  if (ids.size === 0) return { value: raw, changed: false };
  const boards = Array.isArray(raw.boards)
    ? raw.boards.map((b) => {
        if (!isRecord(b) || !isRecord(b.layout) || !Array.isArray(b.layout.sections)) return b;
        const sections = b.layout.sections.filter((row) => !(isRecord(row) && typeof row.widget === "string" && ids.has(row.widget)));
        return sections.length === b.layout.sections.length ? b : { ...b, layout: { ...b.layout, sections } };
      })
    : raw.boards;
  return { value: { ...raw, widgets: raw.widgets.filter((w) => !isSearch(w)), boards }, changed: true };
}
