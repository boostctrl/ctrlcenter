// Your dashboard changed on two devices (#1056): a change that waited to
// reach the account (made offline, or on a page closed before it went)
// meets a newer one from another device. Favorites and the rest of the
// dashboard are each one value, so the newer list would win whole, and
// what was pinned here would go. Instead the two are merged three ways,
// from what the account held when the change was made here (`base`), what
// it was changed to here (`mine`) and what the account holds now
// (`theirs`), each the value as stored: JSON, or null for none.
//
// - Favorites: the account's list without what was unpinned here, then
//   what was pinned here that it doesn't have yet, in this device's order.
//   An unpin removes the app even where the other device still has it
//   pinned, as that device didn't touch it; a pin made on both appears
//   once; the account's order wins, so a reorder made here is lost. None
//   that `dashboard` hides: hiding an app unpins it.
// - The dashboard: hidden apps and hidden groups the same way, as sets.
//   The start board and My board are single choices: the account's stays
//   if both changed it, otherwise whichever side changed.
//
// When the account already holds all of it, its own value comes back as it
// is. The server's PATCH runs this for a page left open, and the page-load
// script for a change from a closed tab, with this function's source
// spliced in as an argument: so it's plain, self-contained script, with no
// name from outside it, written for an old tablet's browser as that script
// is.
export function mergeDashboardPref(
  favorites: boolean,
  base: string | null,
  mine: string | null,
  theirs: string | null,
  dashboard: string | null
): string | null {
  const parse = (s: string | null): unknown => {
    try {
      return s ? JSON.parse(s) : null;
    } catch {
      return null;
    }
  };
  const fields = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
  // A list of ids, each once.
  const ids = (v: unknown): string[] => {
    const out: string[] = [];
    if (Array.isArray(v)) for (const x of v) if (typeof x === "string" && x && out.indexOf(x) < 0) out.push(x);
    return out;
  };
  const merge = (was: string[], here: string[], now: string[]): string[] => {
    const out = now.filter((x) => !(was.indexOf(x) >= 0 && here.indexOf(x) < 0));
    for (const x of here) if (was.indexOf(x) < 0 && out.indexOf(x) < 0) out.push(x);
    return out;
  };
  if (favorites) {
    const hidden = ids(fields(parse(dashboard)).hiddenApps);
    const now = ids(parse(theirs));
    const out = merge(ids(parse(base)), ids(parse(mine)), now).filter((x) => hidden.indexOf(x) < 0);
    return JSON.stringify(out) === JSON.stringify(now) ? theirs : JSON.stringify(out);
  }
  const was = fields(parse(base));
  const here = fields(parse(mine));
  const now = fields(parse(theirs));
  // The dashboard as the app keeps it: the hidden lists, then a start
  // board and My board where there are.
  const shape = (hiddenApps: string[], hiddenGroups: string[], start: unknown, board: unknown): Record<string, unknown> => {
    const out: Record<string, unknown> = { hiddenApps, hiddenGroups };
    if (typeof start === "string" && start) out.start = start;
    if (Array.isArray(board)) out.mine = ids(board);
    return out;
  };
  // A single choice: the account's where it changed it, else this device's.
  const same = (a: unknown, b: unknown) => JSON.stringify(a === undefined ? null : a) === JSON.stringify(b === undefined ? null : b);
  const choice = (k: string): unknown => (same(now[k], was[k]) ? here[k] : now[k]);
  const out = shape(
    merge(ids(was.hiddenApps), ids(here.hiddenApps), ids(now.hiddenApps)),
    merge(ids(was.hiddenGroups), ids(here.hiddenGroups), ids(now.hiddenGroups)),
    choice("start"),
    choice("mine")
  );
  if (JSON.stringify(out) === JSON.stringify(shape(ids(now.hiddenApps), ids(now.hiddenGroups), now.start, now.mine))) return theirs;
  // Nothing hidden, no start board and no My board: none kept, as the app
  // keeps it.
  const hidden = out.hiddenApps as string[];
  const groups = out.hiddenGroups as string[];
  return hidden.length === 0 && groups.length === 0 && !("start" in out) && !("mine" in out) ? null : JSON.stringify(out);
}

// Whether a single choice of the dashboard's changed here, the start board
// or My board, isn't what the merge kept: both changed it, and the
// account's stayed. The page says a change made here wasn't kept, as for a
// conflict (#1024): it said only "Saved to your account". From what the
// account held when it was changed here (`base`), what it was changed to
// here (`mine`) and the merge, each as stored. Plain, self-contained
// script, as mergeDashboardPref is, for the page-load script too.
export function droppedChoice(base: string | null, mine: string | null, merged: string | null): boolean {
  const fields = (s: string | null): Record<string, unknown> => {
    try {
      const v: unknown = s ? JSON.parse(s) : null;
      return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  };
  // Each choice as the merge keeps it: a start board's id, My board's ids
  // each once, or none.
  const chosen = (o: Record<string, unknown>): string[] => {
    const board: string[] = [];
    if (Array.isArray(o.mine)) for (const x of o.mine) if (typeof x === "string" && x && board.indexOf(x) < 0) board.push(x);
    return [typeof o.start === "string" && o.start ? o.start : "", Array.isArray(o.mine) ? JSON.stringify(board) : ""];
  };
  const was = chosen(fields(base));
  const here = chosen(fields(mine));
  const kept = chosen(fields(merged));
  for (let i = 0; i < here.length; i++) if (here[i] !== was[i] && here[i] !== kept[i]) return true;
  return false;
}
