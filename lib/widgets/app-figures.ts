// The figures on an app's card (#1231), from the integration its editor
// names: finished words, built on the server as a tile's are, so a board
// never receives a service's snapshot, nor learns that there is one from an
// app whose figures aren't for whoever is looking.
//
// Who that is goes by the tile's own rules (#1178, #1183): the app's
// `figuresFor` as a tile's `visibility` (admins alone unless it's set), then
// their permission set for which of the figures. The app's own audience is
// decided before any of this: only apps they can see come here.
import type { Access } from "../permissions";
import { RESPONSE_FIGURE, type AppItem, type Integration } from "../schema";
import { serviceState } from "../monitor-state";
import { COULDNT_CONNECT, troubleTitle } from "../service-errors";
import { SERVICE_META, integrationLabels } from "../services/ids";
import { tileShownTo } from "../visibility";
import { within } from "../within";
import { blankFigures, readFigures, shownKeys, type ShownFigure } from "@/components/monitor/figures";
import { tileContent, type TileView } from "@/components/monitor/glances";
import { amberCounts, integrationTrouble, worthALook } from "@/components/monitor/trouble";
import type { MonitorEntry } from "../monitor";
import { INTEGRATIONS_PATH, PROBLEMS_HREF, integrationPath } from "../admin-nav";
import { readEntries, viewOf } from "./integration-tiles";

export type AppFigures = {
  // The row, in its order; empty for an ordinary card.
  figures: ShownFigure[];
  // That its integration needs a look, for the card's own mark: the word a
  // tile has for it, and which integration it is and what's wrong, as far as
  // they may know.
  mark?: { word: string; title: string };
  // For the admin, in the row's place: why there's nothing to show.
  note?: string;
  // And with either, the page that says it: a phone and a keyboard have no
  // pointer to rest on the card.
  details?: string;
};
// What a card is drawn with. `late`: the service hadn't answered when the
// board was drawn, so the row holds its room, and is filled in from this.
export type AppFiguresRead = AppFigures & { late?: Promise<AppFigures> };

type App = Pick<AppItem, "id" | "monitor" | "checkType" | "integration" | "figures" | "figuresFor">;

// One app's, once its integration has been read.
export function figuresFrom(entry: MonitorEntry, name: string, blank: ShownFigure[], view: TileView, health: boolean, now: number, timeZone?: string): AppFigures {
  const state = serviceState(entry);
  const admin = view === "admin";
  // Nothing to read: an ordinary card with the app's own time, if that's one
  // of them, and the reason for whoever can see to it.
  if (state !== "live" && state !== "stale") {
    if (!admin) return { figures: blank.filter((f) => f.key === RESPONSE_FIGURE) };
    if (state === "disabled") return { figures: [], note: `${name}'s integration is off` };
    if (state === "unconfigured") return { figures: [], note: `${name}'s integration isn't set up yet` };
    const note = troubleTitle(name, entry.error ?? COULDNT_CONNECT);
    return { figures: [], note, mark: { word: "Needs fixing", title: `${name}: ${integrationTrouble(entry, now)[0]?.message ?? note}` } };
  }
  const figures = readFigures(entry, blank, now, timeZone);
  // As its tile's dot, for the same viewer. Which thing it is, is an
  // admin's to read; anyone else gets how many, or only that there's one.
  const said = (tone: "down" | "warn", count: string | null, words: string) => {
    const list = admin ? integrationTrouble(entry, now).filter((t) => t.tone === tone) : [];
    if (list.length === 0) return `${name}: ${count ?? words}`;
    return `${name}: ${list[0].message}${list.length > 1 ? ` (and ${list.length - 1} more)` : ""}`;
  };
  if (state === "stale") return { figures, mark: { word: "Stale", title: `${name}: its last reading, as it isn't answering` } };
  if (tileContent(entry, now, view, timeZone).alert) return { figures, mark: { word: "Needs fixing", title: said("down", null, "needs fixing") } };
  if (health && worthALook(entry, now)) return { figures, mark: { word: "Worth a look", title: said("warn", amberCounts(entry, now), "worth a look") } };
  return { figures };
}

// A lighter one has no page (#916): what's wrong with it is on the
// Integrations page's list, where the Overview leads too.
const detailsOf = (i: Integration, wrong: boolean): string => (!SERVICE_META[i.type].lite ? integrationPath(i.id) : wrong ? PROBLEMS_HREF : INTEGRATIONS_PATH);

// Every app's on a board, by app id. An app whose figures aren't for this
// viewer has no entry, and its integration isn't read for them. Each
// integration is read once, and holds the board up to `wait` as its tile
// does (#1171).
export async function loadAppFigures(
  apps: readonly App[],
  integrations: Integration[],
  { access, now, timeZone, checksOn, wait }: { access: Access; now: number; timeZone?: string; checksOn: boolean; wait: number }
): Promise<Record<string, AppFiguresRead>> {
  const view = viewOf(access);
  const health = access.who === "admin" || access.can.has("health");
  const names = integrationLabels(integrations);
  const byId = new Map(integrations.map((i) => [i.id, i]));
  const reads = new Map<string, Promise<MonitorEntry | null>>();
  const read = (id: string) => {
    const going = reads.get(id) ?? readEntries([id], integrations, access.who === "admin").then((all) => all.find((e) => e.id === id) ?? null, () => null);
    reads.set(id, going);
    return going;
  };
  const out: Record<string, AppFiguresRead> = {};
  await Promise.all(
    apps.map(async (app) => {
      if (!tileShownTo({ visibility: app.figuresFor ?? "admin" }, access)) return;
      const of = app.integration === undefined ? undefined : byId.get(app.integration);
      // A visitor isn't told how long a check took (#1191), and a push check
      // times nothing.
      const timed = checksOn && app.monitor !== false && app.checkType !== "push" && access.who !== "visitor";
      const figures = blankFigures(of?.type ?? null, shownKeys(of?.type ?? null, app.figures), view, timed);
      // With none for them to see, its integration's mark goes too, but for an
      // admin, whose cards are where they'd look for it.
      if (figures.length === 0 && !(of && access.who === "admin")) return;
      if (!of) {
        out[app.id] = { figures };
        return;
      }
      const made = read(of.id).then((entry): AppFigures => (entry ? figuresFrom(entry, names[of.id], figures, view, health, now, timeZone) : { figures: [] }))
        .then((f): AppFigures => (access.who === "admin" && (f.mark || f.note !== undefined) ? { ...f, details: detailsOf(of, f.mark !== undefined) } : f))
        .catch((): AppFigures => ({ figures: [] }));
      const answer = await within(made, wait);
      out[app.id] = answer.late ? { figures, late: made } : answer.value;
    })
  );
  return out;
}
